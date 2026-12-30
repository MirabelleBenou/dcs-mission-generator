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
import { SESSION } from './limits.js';
import { LANDS, pointsOf, putRoute } from './route.js';
import { HOT_START_MIN, fromMiddle } from './session.js';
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

const isSame = (a, b) => Math.abs(a - b) <= SAME_S;
const generatorOf = ({ meta }) => meta.generator ?? {};
const noteOf = (state, id) => {
  const routes = generatorOf(state).summary?.routes;
  return Array.isArray(routes) ? routes.find((route) => route?.groupId === id && Array.isArray(route.points)) : undefined;
};

/** From the hour of its start to the wheels up. @param {import('./views.js').GroupView} flight */
function enginesS({ category, route: [{ type }] }) {
  return (COLD.includes(type) ? SESSION[category].startUpMin : (HOT_START_MIN[type] ?? 0)) * 60;
}

/** The hours that we wrote at the points of a flight. */
function hoursWritten(state, id, flight) {
  const heldS = Array.isArray(flight?.heldS) ? flight.heldS : [];
  return [...(noteOf(state, id)?.points ?? []).map((point) => point?.etaS), ...heldS].filter(Number.isFinite);
}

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
 * @param {{ before: object, after: object, id: number, member: import('./team.js').Member | null, byS: number }} change  `member`: what it
 *   was in its team; `byS`: by how much our hours were put back to let the operation through
 */
function held(ctx, { before, after, id, member, byS }) {
  const [was, is] = [before, after].map((state) => groupById(state, id)),
    noted = member && generatorOf(after).summary.package.flights[member.noted];
  const hours = hoursWritten(before, id, noted),
    isOurs = ({ timeLocked, etaS }) => timeLocked && hours.some((s) => isSame(s + byS, etaS));
  const isTheirs = Boolean(member) && member.key !== null,
    key = isTheirs ? keyAfter(was.route, is.route, member.key) : null,
    departureS = was.route[1].timeLocked && hours.some((s) => isSame(s, was.route[1].etaS)) ? was.route[1].etaS : null;
  if (!isTheirs && departureS === null) return after;
  if (isTheirs && key === null) return withNotes(after, { id, member, flight: { ...noted, key: null } });

  const { route } = is,
    speeds = speedsOf(was.route, route),
    flies = flyingOf(route, speeds),
    engines = enginesS(is),
    startNoted = noteOf(before, id)?.start?.startS,
    startedS = was.route[0].etaS,
    movedS = route[0].etaS - startedS,
    // one that somebody gives is his, even when it is what made room for it
    isStartOurs = !is.players && isSame(startedS, startNoted) && (movedS === 0 || (byS < 0 && isSame(movedS, byS)));
  const lastS = isTheirs ? member.takeOffS : leavesS(was.route, flyingOf(was.route, speedsAsWritten(was.route))),
    soonS = (isStartOurs ? 0 : route[0].etaS) + engines,
    // one that left before its engines were counted needs no more time than it had
    readyS = !isStartOurs && is.route[0].type === was.route[0].type ? Math.min(soonS, lastS + movedS) : soonS;
  const his = route.findIndex((point, i) => i > 0 && point.timeLocked && !isOurs(point)),
    fromHis = his > 0 && (key === null || his <= key);
  const wishedS = () => {
    if (fromHis) return route[his].etaS - flies(1, his);
    return isTheirs ? member.wantedS - flies(1, key) : lastS + movedS + flies(0, 1);
  };
  const firstS = his === 1 ? route[1].etaS : Math.max(Math.round(wishedS()), Math.ceil(readyS + flies(0, 1)));
  const startS = isStartOurs ? Math.max(0, Math.floor(firstS - flies(0, 1) - engines)) : route[0].etaS;

  const until = key === null ? undefined : untilOf(after, id, key),
    placement = findGroup(after, id),
    written = [];
  let hourS = firstS;
  const points = pointsOf(placement.table).map((point, i) => {
    if (i === 0) return isStartOurs ? assign(point, { ETA: startS }) : point;
    const { timeLocked, etaS } = route[i];
    if (i > 1) hourS += flies(i - 1, i);
    if (his > 0 && timeLocked && !isOurs(route[i])) {
      hourS = etaS;
      return point;
    }
    const atSpeed = { speed: speeds[i] / KMH, speed_locked: true };
    // the hour of the departure is that of the first point, whichever it is now
    const isLater = i > 1 && timeLocked && !(departureS !== null && isSame(etaS, departureS + byS));
    if (i > 1 && !isLater) return timeLocked ? assign(point, { ...atSpeed, ETA_locked: false }) : point;
    if (isLater) hourS = Math.ceil(Math.max(until !== undefined && i > key ? until + flies(key, i) : etaS - byS, hourS));
    written.push({ i, wasS: i === 1 ? departureS : etaS - byS, isS: hourS });
    return assign(point, { ...atSpeed, ETA: hourS, ETA_locked: true });
  });
  const state = routed(ctx, after, placement, points),
    isDone = state !== null,
    now = groupById(state ?? after, id).route;
  const flight = isTheirs ? toldOf(noted, { route: now, member, key, readyS, engines, until, isAi: !is.players }) : null,
    changes = isDone ? { written, startS: isStartOurs ? startS : undefined } : {};
  return withNotes(state ?? after, { id, member, flight, ...changes });
}

/** The state with these points in a group that was changed already, or null when an hour that somebody fixed does not allow it. */
function routed(ctx, state, placement, points) {
  try {
    return asUntouched(state, saveGroup(state, placement, putRoute({ ...ctx, state }, placement, points).table));
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return null;
  }
}

/** What is noted of a flight of a team, at the hours of its route. */
function toldOf(noted, { route, member, key, readyS, engines, until, isAi }) {
  const leaves = leavesS(route, flyingOf(route, speedsAsWritten(route))),
    lack = isAi ? 0 : readyS - leaves, // the players alone have their engines counted when their route leaves them out
    lateS = lack > SAME_S ? Math.round(lack) : 0,
    takeOffS = Math.round(leaves + lateS);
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

/** The notes of the draw with these hours: what we wrote is still known as ours, and the next draw may write it again. */
function withNotes(state, { id, member, flight, written = [], startS }) {
  const { generator } = state.meta,
    { summary } = generator,
    note = noteOf(state, id);
  const nowOf = (etaS) => written.find(({ wasS }) => wasS !== null && isSame(wasS, etaS))?.isS ?? etaS,
    points = note?.points.map((point) => (Number.isFinite(point?.etaS) ? { ...point, etaS: nowOf(point.etaS) } : point));
  const heldS = written.map(({ isS }) => isS).filter((s) => !points?.some((point) => point?.etaS === s));
  const routes = note && {
    routes: summary.routes.map((route) =>
      route === note ? { ...note, points, ...(startS !== undefined && { start: { ...note.start, startS } }) } : route,
    ),
  };
  const said = flight && written.length ? { ...flight, heldS } : flight;
  if (said?.heldS && !said.heldS.length) delete said.heldS;
  const team = said && { package: { ...summary.package, flights: summary.package.flights.with(member.noted, said) } };
  return withMeta(state, { generator: { ...generator, summary: { ...summary, ...routes, ...team } } });
}

/**
 * The state where the flights whose way changed have the hours that go with it.
 * @param {object} ctx
 * @param {object} before  the state before the operation
 * @param {object} after  the state that it gives
 * @param {{ kind: string, id: number }[]} changed
 * @param {number} [byS]  see `withRoom`
 */
export function holdHours(ctx, before, after, changed, byS = 0) {
  if (before === after || !before.meta.generator) return after;
  const [old, now] = [before, after].map(({ docs }) => indexOf(docs.mission.root).groups),
    ids = [...new Set(changed.filter(({ kind }) => kind === 'group').map(({ id }) => id))];
  let state = after,
    team;
  for (const id of ids) {
    const [was, is] = [old, now].map((all) => all.get(id));
    if (!was || !is || was.table === is.table || !isAircraft(is.category)) continue;
    const [flight, next] = [before, state].map((some) => groupById(some, id));
    if (Math.min(flight.route.length, next.route.length) < 2 || next.lateActivation || wayOf(flight) === wayOf(next)) continue;
    team ??= teamOf(before, groups(before)) ?? { members: [] };
    const member = team.members.find(({ group, isOld }) => group.id === id && !isOld) ?? null;
    state = held(ctx, { before, after: state, id, member, byS });
  }
  return state;
}

/** By how much our hours may move for this operation to be possible: a later start, or an hour that somebody wants sooner; 0 for none. */
function roomFor(flight, name, { index, etaS, startS }, hours) {
  const { route } = flight,
    [start, first] = route;
  if (name === 'set_start' && startS !== undefined) return Math.max(0, startS - start.etaS);
  if (name !== 'set_waypoint' || etaS === undefined || !route[index] || !hours.some((s) => isSame(s, first.etaS))) return 0;
  // the players are there from the beginning, and the AI comes when it is told to
  const sparedS = flight.players ? first.etaS - start.etaS - enginesS(flight) - flyingOf(route, speedsAsWritten(route))(0, 1) : start.etaS;
  return -Math.max(0, Math.min(route[index].etaS - etaS, sparedS));
}

/**
 * The hours that we wrote are no reason to refuse an operation that they alone make impossible: the state with them put back, or forward,
 * by as much as it needs, or null when they are not in its way.
 * @returns {{ state: object, byS: number } | null}
 */
export function withRoom(state, name, input) {
  const { groupId } = input;
  if (!state.meta.generator || !indexOf(state.docs.mission.root).groups.has(groupId)) return null;
  const placement = findGroup(state, groupId),
    flight = groupById(state, groupId),
    member = teamOf(state, groups(state))?.members.find(({ group }) => group.id === groupId),
    hours = hoursWritten(state, groupId, member && generatorOf(state).summary.package.flights[member.noted]);
  if (flight.route.length < 2 || !hours.length) return null;
  const byS = roomFor(flight, name, input, hours);
  if (!byS) return null;
  const isLocked = (point) => get(point, 'ETA_locked') === true,
    isOurs = (point) => isLocked(point) && hours.some((s) => isSame(s, get(point, 'ETA')));
  let isMoved = byS < 0 && !flight.players; // the AI starts so much sooner
  const points = pointsOf(placement.table).map((point, i) => {
    const wasMoved = isMoved;
    if (i) isMoved = isOurs(point) || (isMoved && !isLocked(point));
    if (isMoved) return assign(point, { ETA: get(point, 'ETA') + byS });
    // the leg to an hour of his takes less, or more
    const tookS = get(point, 'ETA') - (flight.route[i - 1]?.etaS ?? 0);
    return wasMoved ? assign(point, { speed: (get(point, 'speed') * tookS) / (tookS - byS) }) : point;
  });
  // another hour of his comes too soon after ours
  if (points.some((point) => !(get(point, 'speed') >= 0) || get(point, 'speed') === Infinity)) return null;
  const ways = ['route', 'points'],
    table = setIn(placement.table, ways, relist(get(placement.table, ...ways), points));
  return { state: asUntouched(state, saveGroup(state, placement, table)), byS };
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
 * much later, or sooner. H stays on a full minute.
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
  const byS = Math.ceil((late.gapS - SAME_S) / 60) * 60;
  if (!late.gapS || !byS) return { state: before, byS: 0, changed: [] };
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
    state = held(ctx, { before: state, after: state, id, member: { ...member, wantedS: member.wantedS + byS }, byS: 0 });
  }
  return { state: asUntouched(before, state), byS, changed: members.map(({ group: { id } }) => ({ kind: 'group', id })) };
}
