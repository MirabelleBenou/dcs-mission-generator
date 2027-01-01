/**
 * The hours of a flight follow its way. A flight of a team is over its place at the hour that the others count on: when its way, its speed,
 * its base or its start changes, it is its departure that moves. One that cannot leave soon enough leaves as soon as it can, and is late:
 * its true hours are noted, beside the one that was wanted of it. Alone, a flight keeps its departure, and it is its arrival that moves.
 * `runOperation` asks it of every operation, so one step of undo puts everything back. An hour that somebody fixed at a point is his: only
 * those that the generator wrote, or that were written here, are moved. They are known by the notes of the draw, never by their place.
 */
import { assign, get, relist, setIn } from './lua.js';
import { asUntouched, findGroup, saveGroup } from './edit.js';
import { ENTRIES, deedOf, entriesOf, withConditions } from './entries.js';
import { distance } from './geo.js';
import { KMH, isAircraft } from './kinds.js';
import { LANDS, pointsOf, putRoute } from './route.js';
import { moveFight } from './fight-hour.js';
import { moveLimit } from './lift-hour.js';
import { SHIP_POINT, fromMiddle, hotStartMinOf, startUpMinOf } from './session.js';
import { shipThen } from './ship-return.js';
import { leftFrom } from './starts.js';
import { withMeta } from './state.js';
import { teamOf } from './team.js';
import { groupById, groups, tasksAt } from './views.js';
import { indexOf } from './walk.js';
import { Refusal } from './refusal.js';

const SAME_S = 1;
const SAME_PLACE_M = 1;
/** A place that a flight no longer passes this close to is one that it no longer goes to. */
const GOES_THERE_M = 3000;
/** Faster than its hour asks by so much, a flight has a speed of its own, and waits. */
const OWN_SPEED = 1.01;
const COLD = ['parkingCold', 'groundCold'];
/** On a point of a flight whose hours were set free, the hour that we had written there: it never leaves this file. */
const FREED = 'hourSetFree';

const isSame = (a, b) => Math.abs(a - b) <= SAME_S;
const isAmong = (hours, etaS) => hours.some((s) => isSame(s, etaS));
const generatorOf = ({ meta }) => meta.generator ?? {};
const noteOf = (state, id) => {
  const routes = generatorOf(state).summary?.routes;
  return Array.isArray(routes) ? routes.find((route) => route?.groupId === id && Array.isArray(route.points)) : undefined;
};

/** From the hour of its start to the wheels up. @param {object} ctx @param {import('./views.js').GroupView} flight */
function enginesS(ctx, { category, units, route: [start] }) {
  const coldMin = () => startUpMinOf({ category, type: units[0].type, count: units.length }, leftFrom(ctx, start));
  return (COLD.includes(start.type) ? coldMin() : (hotStartMinOf({ category }, start.type) ?? 0)) * 60;
}

/** The hours that we wrote at the points of a flight. */
function hoursWritten(state, id, flight) {
  const heldS = Array.isArray(flight?.heldS) ? flight.heldS : [];
  return [...(noteOf(state, id)?.points ?? []).map((point) => point?.etaS), ...heldS].filter(Number.isFinite);
}

/** The hours that an operation asks for at the points of a flight: they are his who asks, even where ours were the same. */
const askedIn = ({ etaS, point, points }) => [etaS, point?.etaS, ...(points ?? []).map((one) => one.etaS)].filter(Number.isFinite);

/** The hour that is ours at each point of a route, or null: where nobody fixed one, and where it is somebody's. */
const oursIn = (route, hours, asked = []) =>
  route.map(({ timeLocked, etaS }, i) => (i > 0 && timeLocked && isAmong(hours, etaS) && !isAmong(asked, etaS) ? etaS : null));

/** What the way of a flight is: nothing else changes its hours. */
const wayOf = ({ route }) =>
  JSON.stringify(route.map((p) => [p.x, p.y, p.type, p.speedKmh, p.etaS, p.timeLocked, p.airbaseId, p.padUnitId]));

/** Where a flight does its part, once its route is another one: the same place, else the same point, else one that is close to it. */
function keyAfter(was, is, key) {
  const place = was[key],
    isThere = (point) => distance(point, place) < SAME_PLACE_M;
  if (is[key] && isThere(is[key])) return key;
  const same = is.findIndex((point, i) => i > 0 && isThere(point));
  if (same > 0) return same;
  if (is.length === was.length) return key;
  const far = is.map((point, i) => (i && !LANDS.includes(point.type) ? distance(point, place) : Infinity)),
    nearestM = Math.min(...far);
  return nearestM <= GOES_THERE_M ? far.indexOf(nearestM) : null;
}

/** The speed that each leg is flown at. That of a leg with a fixed hour is only what the hour made of it: what it was before counts. */
function speedsOf(was, is) {
  return is.map((point, i) => {
    if (!i || !point.timeLocked) return Math.max(1, point.speedKmh);
    const needed = (distance(is[i - 1], point) / (point.etaS - is[i - 1].etaS)) * KMH;
    if (point.speedKmh > needed * OWN_SPEED) return point.speedKmh;
    const old = was.find((other, k) => k > 0 && distance(other, point) < SAME_PLACE_M) ?? (was.length === is.length ? was[i] : null);
    return Math.max(1, old?.speedKmh || point.speedKmh);
  });
}

/** Seconds of flight between two points of a route, from the middle of the airfield when it comes back there. */
const flyingOf = (route, speeds) => {
  const points = fromMiddle(route);
  return (from, to) =>
    points.slice(from + 1, to + 1).reduce((sum, p, i) => sum + (distance(points[from + i], p) / speeds[from + i + 1]) * KMH, 0);
};
const speedsAsWritten = (route) => route.map(({ speedKmh }) => Math.max(1, speedKmh));
/** When it leaves the ground, as its route says: whoever has an hour at his first point waits for it there. */
function leavesS(route, flies) {
  const [start, first] = route;
  return first.timeLocked ? Math.max(start.etaS, first.etaS - flies(0, 1)) : start.etaS;
}

/** When it leaves its place because it was told so, or undefined. */
const untilOf = (state, id, key) => tasksAt(state, id, key).find(({ task }) => task === 'orbit')?.until?.atS;

/**
 * The state where a flight has the hours of its new way.
 * @param {object} ctx
 * @param {{ before: object, after: object, id: number, member: import('./team.js').Member | null, asked?: object, isFree?: boolean,
 *   isStaying?: boolean }} change  `member`: what it was in its team; `asked`: the input of the operation; `isFree`: its hours were set
 *   free to let the operation through, see `withRoom`; `isStaying`: it goes at the hours that it has, whenever it is wanted
 * @returns {object | null}  null when its hours were set free, and nothing says when it goes. Refused, for such a flight alone:
 *   UNREACHABLE_TIME, when an hour that somebody fixed cannot be kept
 */
function held(ctx, { before, after, id, member, asked = {}, isFree = false, isStaying = false }) {
  const [was, is] = [before, after].map((state) => groupById(state, id)),
    noted = member && generatorOf(after).summary.package.flights[member.noted];
  const hours = hoursWritten(before, id, noted),
    given = askedIn(asked),
    placement = findGroup(after, id),
    ours = isFree ? freedOf(placement.table) : oursIn(is.route, hours, given);
  const isTheirs = Boolean(member) && member.key !== null,
    key = isTheirs ? keyAfter(was.route, is.route, member.key) : null,
    [, departureS] = oursIn(was.route, hours),
    notes = { id, member, given };
  if (isTheirs ? key === null : departureS === null) {
    if (isFree) return null;
    return withNotes(after, { ...notes, flight: isTheirs ? { ...noted, key: null } : null });
  }

  const { route } = is,
    speeds = speedsOf(was.route, route),
    flies = flyingOf(route, speeds),
    engines = enginesS({ ...ctx, state: after }, is),
    startedS = was.route[0].etaS,
    // one that somebody gives is his, even when it is what made us set the hours free
    isStartOurs = isStartFree(before, was) && (isFree ? isSame(asked.startS ?? startedS, startedS) : route[0].etaS === startedS),
    movedS = isStartOurs ? 0 : route[0].etaS - startedS;
  const lastS = isTheirs ? member.takeOffS : leavesS(was.route, flyingOf(was.route, speedsAsWritten(was.route))),
    soonS = (isStartOurs ? 0 : route[0].etaS) + engines,
    // one that left before its engines were counted needs no more time than it had
    readyS = !isStartOurs && is.route[0].type === was.route[0].type ? Math.min(soonS, lastS + movedS) : soonS;
  const his = route.findIndex((point, i) => i > 0 && point.timeLocked && ours[i] === null),
    fromHis = his > 0 && (key === null || his <= key);
  const wishedS = () => {
    if (fromHis) return route[his].etaS - flies(1, his);
    return isTheirs ? member.wantedS - flies(1, key) : lastS + movedS + flies(0, 1);
  };
  const soonestS = () => (isStaying ? route[1].etaS + member.lateS : Math.max(Math.round(wishedS()), Math.ceil(readyS + flies(0, 1))));
  const firstS = his === 1 ? route[1].etaS : soonestS(),
    startS = isStartOurs && !isStaying ? Math.max(0, Math.floor(firstS - flies(0, 1) - engines)) : route[0].etaS;

  const until = key === null ? undefined : untilOf(after, id, key),
    written = [];
  let hourS = firstS;
  const points = pointsOf(placement.table).map((marked, i) => {
    const point = isFree ? assign(marked, { [FREED]: undefined }) : marked;
    if (i === 0) return isStartOurs ? assign(point, { ETA: startS }) : point;
    const { timeLocked, etaS } = route[i],
      wasS = ours[i],
      ship = i > 1 && wasS !== null ? backToShip(after, was.route, route, { i, fromS: hourS, speedKmh: speeds[i] }) : null;
    if (ship) {
      hourS = ship.atS;
      const place = { x: ship.x, y: ship.y };
      written.push({ i, wasS, isS: hourS, place });
      return assign(point, { ...place, speed: speeds[i] / KMH, speed_locked: true, ETA: hourS, ETA_locked: true });
    }
    if (i > 1) hourS += flies(i - 1, i);
    if (timeLocked && wasS === null) {
      hourS = etaS;
      return point;
    }
    const atSpeed = { speed: speeds[i] / KMH, speed_locked: true };
    // the hour of the departure is that of the first point, whichever it is now
    const isLater = i > 1 && wasS !== null && !(departureS !== null && isSame(wasS, departureS));
    if (i > 1 && !isLater) return wasS === null ? point : assign(point, { ...atSpeed, ETA_locked: false });
    if (isLater) hourS = Math.ceil(Math.max(until !== undefined && i > key ? until + flies(key, i) : wasS, hourS));
    written.push({ i, wasS: i === 1 ? departureS : wasS, isS: hourS });
    return assign(point, { ...atSpeed, ETA: hourS, ETA_locked: true });
  });
  const state = routed(ctx, after, placement, points, isFree),
    isDone = state !== null,
    now = groupById(state ?? after, id).route;
  const flight = isTheirs ? toldOf(noted, { route: now, member, key, readyS, engines, until, isAi: !is.players }) : null,
    changes = isDone ? { written, startS: isStartOurs ? startS : undefined, count: now.length - 1 } : {};
  return withNotes(state ?? after, { ...notes, flight, ...changes });
}

/**
 * Where the ship of a flight is when it comes back later or sooner than it was to, when this point is the one that says so: it does as much
 * over the objective as before, and the ship has gone on meanwhile. Null for any other point, and when nothing of it changed.
 */
function backToShip(state, was, is, { i, fromS, speedKmh }) {
  const before = was.findIndex(({ name }) => name === SHIP_POINT);
  if (is[i].name !== SHIP_POINT || i !== is.length - 2 || before < 1) return null;
  const isAsBefore = isSame(fromS, was[before - 1].etaS) && distance(was[before - 1], is[i - 1]) < SAME_PLACE_M;
  if (isAsBefore && Math.abs(speedKmh - was[before].speedKmh) < 1) return null;
  const waitS = was[before].etaS - was[before - 1].etaS - flyingOf(was, speedsAsWritten(was))(before - 1, before);
  const { x, y } = is[i - 1];
  return shipThen(state, is.at(-1).padUnitId, { x, y, etaS: fromS, speedKmh, waitS: Math.max(0, waitS) });
}

/** The state with these points in a group that was changed already, or null when an hour that somebody fixed does not allow it. */
function routed(ctx, state, placement, points, isRefused) {
  try {
    return asUntouched(state, saveGroup(state, placement, putRoute({ ...ctx, state }, placement, points).table));
  } catch (error) {
    if (isRefused || !(error instanceof Refusal)) throw error;
    return null;
  }
}

/** What is noted of a flight of a team, at the hours of its route. */
function toldOf(noted, { route, member, key, readyS, engines, until, isAi }) {
  const leaves = leavesS(route, flyingOf(route, speedsAsWritten(route))),
    lack = isAi ? 0 : readyS - leaves, // the players alone have their engines counted when their route leaves them out
    lateS = lack > SAME_S ? Math.round(lack) : 0,
    // the hour of the first point is a whole second: one that leaves as soon as its engines are ready may seem to wait for less than one
    isAsSoon = lack <= 0 && lack > -1,
    takeOffS = Math.round(isAsSoon && !isAi ? readyS : leaves + lateS);
  const at = Math.round(route[key].etaS + lateS),
    onStationS = Math.max(takeOffS, isSame(at, member.wantedS) ? member.wantedS : at),
    last = route[key + 1] && !LANDS.includes(route[key + 1].type) ? key + 1 : key,
    untilS = Math.max(onStationS, Math.round(until ?? onStationS + route[last].etaS - route[key].etaS));
  const startS = isAi ? Math.min(takeOffS, route[0].etaS) : Math.max(route[0].etaS, Math.floor(takeOffS - engines));
  const { lateS: _, wantedS: __, atS, ...rest } = noted;
  return {
    ...{ ...rest, startS: Math.min(startS, takeOffS), takeOffS, onStationS, untilS, key },
    ...(Number.isFinite(atS) && { atS: onStationS }),
    ...(onStationS !== member.wantedS && { wantedS: member.wantedS }),
    ...(lateS && { lateS }),
  };
}

/**
 * The notes of the draw with these hours: what we wrote is still known as ours, and the next draw may write it again. An hour that somebody
 * asks for is struck from them, and so his. `count`: how many points the route has after its start.
 */
function withNotes(state, { id, member, flight, written = [], startS, given, count }) {
  const { generator } = state.meta,
    { summary } = generator,
    note = noteOf(state, id),
    isGiven = (etaS) => isAmong(given, etaS);
  if (!flight && !written.length && !given.length) return state;
  const isKnown = note?.points.length === count,
    pointNow = (point, i) => {
      const { etaS, ...rest } = point ?? {},
        at = written.find(({ i: k, wasS }) => (wasS === null ? isKnown && k === i + 1 : Number.isFinite(etaS) && isSame(wasS, etaS)));
      if (at) return { ...rest, ...at.place, etaS: at.isS };
      return Number.isFinite(etaS) && isGiven(etaS) ? rest : point;
    },
    points = note?.points.map(pointNow);
  const start = startS !== undefined && { start: { ...note?.start, startS } },
    routes = note && { routes: summary.routes.map((route) => (route === note ? { ...note, points, ...start } : route)) };
  const team = member && { package: { ...summary.package, flights: summary.package.flights.with(member.noted, flightNow()) } };
  return withMeta(state, { generator: { ...generator, summary: { ...summary, ...routes, ...team } } });

  function flightNow() {
    const { heldS: before, ...rest } = flight ?? summary.package.flights[member.noted],
      isElsewhere = (s) => !points?.some((point) => point?.etaS === s),
      kept = Array.isArray(before) ? before.filter((s) => !isGiven(s)) : [],
      heldS = written.length ? written.map(({ isS }) => isS).filter(isElsewhere) : kept;
    return heldS.length ? { ...rest, heldS } : rest;
  }
}

/** Did the draw choose when this flight starts? The players are there from the beginning, and the AI comes when it is told to. */
const isStartFree = (state, { id, players, route: [{ etaS }] }) => !players && isSame(etaS, noteOf(state, id)?.start?.startS);

/**
 * The state where the flights whose way changed have the hours that go with it.
 * @param {object} ctx
 * @param {object} before  the state before the operation
 * @param {object} after  the state that it gives
 * @param {{ kind: string, id: number }[]} changed
 * @param {{ asked?: object, freed?: number | null }} [how]  `asked`: the input of the operation; `freed`: the flight that `withRoom` freed
 * @returns {object | null}  null when nothing says at what hours this one goes
 */
export function holdHours(ctx, before, after, changed, { asked = {}, freed = null } = {}) {
  if (before === after || !before.meta.generator) return after;
  const [old, now] = [before, after].map(({ docs }) => indexOf(docs.mission.root).groups),
    ids = [...new Set(changed.filter(({ kind }) => kind === 'group').map(({ id }) => id))];
  let state = after,
    team;
  for (const id of ids) {
    const [was, is] = [old, now].map((all) => all.get(id)),
      isFree = id === freed;
    if (!was || !is || was.table === is.table || !isAircraft(is.category)) continue;
    const [flight, next] = [before, state].map((some) => groupById(some, id));
    if (Math.min(flight.route.length, next.route.length) < 2 || next.lateActivation || (!isFree && wayOf(flight) === wayOf(next))) {
      if (isFree) return null;
      continue;
    }
    team ??= teamOf(before, groups(before)) ?? { members: [] };
    const member = team.members.find(({ group, isOld }) => group.id === id && !isOld) ?? null;
    state = held(ctx, { before, after: state, id, member, asked: id === asked.groupId ? asked : {}, isFree });
    if (!state) return null;
  }
  return state;
}

/** The hours that were ours at the points of a flight that was set free, but where somebody has fixed another since. */
const freedOf = (table) => pointsOf(table).map((point) => (get(point, 'ETA_locked') === true ? null : (get(point, FREED) ?? null)));

/**
 * The hours that we wrote are no reason to refuse an operation: the state where none of them holds the flight any more, or null when there
 * is none. The flight leaves at once, and goes at its speeds; `holdHours` gives it its hours back once the operation has gone through.
 * @param {object} ctx
 * @param {{ groupId: number }} input
 */
export function withRoom(ctx, { groupId }) {
  const { state } = ctx;
  if (!state.meta.generator || !indexOf(state.docs.mission.root).groups.has(groupId)) return null;
  const placement = findGroup(state, groupId),
    flight = groupById(state, groupId),
    member = teamOf(state, groups(state))?.members.find(({ group }) => group.id === groupId),
    hours = hoursWritten(state, groupId, member && generatorOf(state).summary.package.flights[member.noted]),
    ours = oursIn(flight.route, hours);
  if (flight.route.length < 2 || flight.lateActivation || ours.every((s) => s === null)) return null;
  const isSoon = isStartFree(state, flight);
  const points = pointsOf(placement.table).map((point, i) => {
    if (i === 0) return isSoon ? assign(point, { ETA: 0 }) : point;
    return ours[i] === null ? point : assign(point, { ETA_locked: false, speed_locked: true, [FREED]: ours[i] });
  });
  return routed(ctx, state, placement, points, false);
}

/** The point with what goes on until an hour going on for so much longer. */
function withLater(point, byS) {
  const entries = entriesOf(point),
    next = entries.map((entry) => {
      const atS = get(entry, 'params', 'stopCondition', 'time');
      if (deedOf(entry).id !== 'Orbit' || !Number.isFinite(atS)) return entry;
      return withConditions(entry, { until: { atS: Math.max(0, atS + byS) } });
    });
  return next.some((entry, i) => entry !== entries[i]) ? setIn(point, ENTRIES, relist(get(point, ...ENTRIES), next)) : point;
}

/**
 * The state where H is the hour of one flight: what was wanted of all the others is put back, or forward, by as much, and they leave so
 * much later, or sooner. H stays on a full minute, and this flight where it is: it is at H to the half minute, as every hour is told.
 * @param {object} ctx
 * @param {number} groupId
 * @returns {{ state: object, byS: number, changed: { kind: 'group', id: number }[] }}  Refused: NOT_FOUND, for a flight of no team, or
 *   whose hours are not known
 */
export function moveTeamHour(ctx, groupId) {
  const before = ctx.state,
    team = teamOf(before, groups(before)),
    late = team?.members.find(({ group, isOld }) => group.id === groupId && !isOld);
  if (!late) throw new Refusal('NOT_FOUND', { kind: 'group', id: groupId });
  const byS = Math.round(late.gapS / 60) * 60;
  if (!byS) return { state: before, byS: 0, changed: [] };
  const { generator } = before.meta,
    { summary } = generator,
    planned = { ...summary.package, atS: summary.package.atS + byS };
  // the hours that the briefing tells of the mission are those of its flights
  const told = (flight) => (Number.isFinite(flight?.overS) ? { ...flight, overS: flight.overS + byS } : flight),
    over = Array.isArray(summary.flights) ? { flights: summary.flights.map(told) } : {};
  let state = withMeta(before, { generator: { ...generator, summary: { ...summary, ...over, package: planned } } });
  const members = team.members.filter(({ key }) => key !== null);
  for (const member of members) {
    const { id } = member.group,
      placement = findGroup(state, id),
      points = pointsOf(placement.table),
      later = withLater(points[member.key], byS),
      ways = ['route', 'points'];
    if (later !== points[member.key]) {
      const list = relist(get(placement.table, ...ways), points.with(member.key, later));
      state = saveGroup(state, placement, setIn(placement.table, ways, list));
    }
    const wanted = { ...member, wantedS: member.wantedS + byS };
    state = held(ctx, { before: state, after: state, id, member: wanted, isStaying: member === late });
  }
  const moved = moveLimit(ctx, state, byS), fight = moveFight(ctx, moved.state, byS);
  const changed = [...members.map(({ group: { id } }) => ({ kind: 'group', id })), ...moved.changed, ...fight.changed];
  return { state: asUntouched(before, fight.state), byS, changed };
}
