/**
 * What the flights and the fights that are there for the eye alone must never do, looked at in the mission itself, minute by minute:
 * nothing
 * here comes from the code that draws them. The limits are written out again, as they were asked for.
 */
import { distance, headingTo, offset } from '../../../src/core/geo.js';
import { get, list } from '../../../src/core/lua.js';
import { indexOf } from '../../../src/core/walk.js';
import { airbaseSides, groups, tasksAt } from '../../../src/core/views.js';

const MINUTE_S = 60;
export const LIMITS = { enemyM: 80000, besideM: 5000, aboveM: 1500, terminalM: 12500, apartS: 120, beforePlayersS: 600, objectiveM: 30000,
  waysM: 25000, beyondReachM: 15000 };
const UP = { light: 2, normal: 4, rich: 7 }, LANDINGS = { light: 2, normal: 4, rich: 6 };
/** How far each of these fires, in metres, from public books. */
const REACH_M = { 'M-109': 18000, L118_Unit: 17200, 'SAU Gvozdika': 15300, 'SAU Akatsia': 17300, 'Grad-URAL': 20400 };
/** What DCS was seen to have aboard, for each of them, on 1 January 2027; nobody has more. */
const SHELLS = { 'T-72B': 12, 'M-1 Abrams': 42, 'M-109': 39 }, MOST_SHELLS = 42;
const flies = ({ category }) => category === 'plane' || category === 'helicopter';
const OTHER = { blue: 'red', red: 'blue' };

export const skyOfMission = (state) => groups(state).filter(({ meta }) => meta?.source === 'life'
  && ['traffic', 'battles'].includes(meta.role));

/** Every kilometre of a way, with the height above the sea that it has there, as its points are written. */
function flown(route, groundAt, stepM = 1000) {
  const seaM = ({ altM, altRef, x, y }) => altM + (altRef === 'AGL' ? groundAt({ x, y }) : 0);
  return route.slice(1).flatMap((to, i) => {
    const from = route[i], count = Math.max(1, Math.ceil(distance(from, to) / stepM));
    return Array.from({ length: count + 1 }, (_, k) => ({ x: from.x + (to.x - from.x) * k / count, y: from.y + (to.y - from.y) * k / count,
      altM: seaM(from) + (seaM(to) - seaM(from)) * k / count }));
  });
}

const toLegM = (p, a, b) => {
  const [dx, dy] = [b.x - a.x, b.y - a.y], k = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + dx * k - p.x, a.y + dy * k - p.y);
};
const toWayM = (p, way) => (way.length < 2 ? distance(p, way[0]) : Math.min(...way.slice(1).map((to, i) => toLegM(p, way[i], to))));
/** When the wheels leave the ground: the hours that are written at the points do not count the engines, nor the taxi. */
const upS = ({ route: [start], category }) => (start.type === 'turningPoint' ? 0 : start.type === 'runway' || category === 'helicopter'
  ? 60 : 180);
const downS = (group) => group.route.at(-1).etaS + upS(group) + (group.category === 'plane' ? 180 : 90);
const landsOn = ({ route }) => (['land', 'landRefuelRearm'].includes(route.at(-1).type) ? route.at(-1).airbaseId : null);

/**
 * @param {{ plain: object, lived: object, terrain: object, asked: { level: string }, tables: object, endS: number, upS: object,
 *   players: { id: number, leavesS: number, backS: number|null }[] }} what  `players`: when those of the mission leave and come back
 * @returns {string[]} what is wrong, in words
 */
export function judgeSky({ plain, lived, terrain, asked, endS, players }) {
  const wrong = [], say = (one, text) => wrong.push(`${one.name} (${one.units[0].type}) ${text}`),
    groundAt = (p) => terrain.altitudeM?.(p) ?? 0;
  const all = groups(plain), sky = skyOfMission(lived), traffic = sky.filter(({ meta }) => meta.role === 'traffic');
  const seats = all.filter((group) => group.players > 0), side = seats[0]?.side ?? traffic[0]?.side ?? sky[0]?.side;
  const enemies = all.filter((group) => group.side === OTHER[side] && group.category !== 'static' && !group.dead);
  const ways = seats.map(({ route }) => ({ route, points: flown(route.length > 1 ? route : [route[0], route[0]], groundAt) }));
  const fieldOf = (id) => terrain.airfields.find((field) => field.id === id);
  if (JSON.stringify(airbaseSides(lived)) !== JSON.stringify(airbaseSides(plain))) wrong.push('an airfield changed sides');
  for (const one of sky) {
    if (!one.hidden) say(one, 'is on the F10 map');
    if (one.players) say(one, 'has a player');
  }
  wrong.push(...quiet(sky.filter(flies)), ...upAtOnce(sky.filter(flies)), ...onRunways(traffic), ...onStands(traffic));
  for (const flight of traffic) judgeWay(flight);
  const mine = new Set(all.map(({ frequencyMhz }) => frequencyMhz).filter(Boolean));
  for (const flight of traffic) if (mine.has(flight.frequencyMhz)) say(flight, `talks on ${flight.frequencyMhz}, that somebody has`);
  for (const one of sky.filter(({ meta }) => meta.role === 'battles')) judgeFight(one);
  return wrong;

  /** No weapon, no radar, nobody to fire at. */
  function quiet(flights) {
    return flights.flatMap((flight) => {
      const { table } = indexOf(lived.docs.mission.root).groups.get(flight.id), told = tasksAt(lived, flight.id, 0);
      const armed = list(get(table, 'units')).some((unit) => list(get(unit, 'payload', 'pylons')).length
        || get(unit, 'payload', 'gun') > 0);
      const has = (option, value) => told.some((entry) => entry.option === option && entry.value === value);
      const bad = [armed && 'is armed', get(table, 'task') !== 'Nothing' && `is there for ${get(table, 'task')}`,
        !has('roe', 'hold') && 'may fire', !has('reactionToThreat', 'none') && 'swerves', !has('radar', 'never') && 'has its radar on'];
      return bad.filter(Boolean).map((text) => `${flight.name} ${text}`);
    });
  }

  /** From the hour when it is there until it is on the ground again; one that lands nowhere is there until the end. */
  function upAtOnce(flights) {
    const most = UP[asked.level], bad = [];
    for (let s = 0; s <= endS; s += MINUTE_S) {
      const up = flights.filter(({ route, meta, category }) => route[0].etaS <= s
        && (meta.role === 'battles' || landsOn({ route }) === null || route.at(-1).etaS + upS({ route, category }) > s));
      const count = up.reduce((sum, { units }) => sum + units.length, 0);
      if (count > most) bad.push(`${count} aircraft in the air at minute ${s / MINUTE_S}`);
    }
    return bad;
  }

  function onRunways(flights) {
    const bad = [], movesOf = (group) => [
      ...(group.route[0].airbaseId === null || group.route[0].type === 'turningPoint' ? []
        : [{ id: group.route[0].airbaseId, s: group.route[0].etaS + upS(group), group }]), ...(landsOn(group) === null ? []
        : [{ id: landsOn(group), s: downS(group), group }])];
    const moves = flights.flatMap(movesOf), theirs = all.filter(flies).filter(({ players: n }) => !n).flatMap(movesOf);
    const of = (id) => players.filter((one) => one.airbaseId === id);
    moves.forEach((move, i) => {
      const { name, runways } = fieldOf(move.id), strips = runways.filter(({ lengthM }) => lengthM >= 900).length, here = of(move.id);
      for (const other of [...moves.slice(i + 1), ...theirs]) {
        if (other.id === move.id && Math.abs(other.s - move.s) < LIMITS.apartS) bad.push(`${move.group.name} and ${other.group.name}: ${
          Math.round(Math.abs(other.s - move.s))} s apart at ${name}`);
      }
      if (!here.length) return;
      const first = Math.min(...here.map(({ leavesS }) => leavesS)), back = Math.max(...here.map(({ backS }) => backS ?? endS));
      if (move.s > first - LIMITS.beforePlayersS && move.s < first) bad.push(`${move.group.name} moves at ${name} just before the players`);
      if (strips < 2 && move.s >= first && move.s <= back) bad.push(`${move.group.name} is on the runway of the players, ${name}`);
      if (move.s > endS + 300) bad.push(`${move.group.name} comes after the end`);
    });
    return bad;
  }

  /** A stand of its own where it leaves; and where it lands, enough of them that nobody has, for DCS alone chooses which. */
  function onStands(flights) {
    const bad = [], life = groups(lived).filter(({ meta }) => meta?.source === 'life');
    const parked = [...all, ...life].filter((group) => (flies(group) ? group.route[0].type.startsWith('parking')
      : group.category === 'static' && ['Planes', 'Helicopters'].includes(group.units[0].kind)))
      .flatMap((group) => group.units.map((unit) => ({ ...unit, group })));
    for (const flight of flights) for (const unit of flight.route[0].type.startsWith('parking') ? flight.units : []) {
      const near = parked.find((one) => one.group.id !== flight.id && distance(one, unit) < (one.group.players ? 25 : 10));
      if (near) bad.push(`${unit.name} starts beside ${near.name}`);
    }
    for (const id of new Set(flights.map(landsOn).filter((one) => one !== null))) {
      const { name, stands } = fieldOf(id), takes = ({ category }) => (stand) => !stand.sheltered && stand[category]
        && !parked.some((one) => distance(one, stand) < 10);
      const landing = [...all.filter(flies), ...flights].filter((flight) => landsOn(flight) === id);
      const seats = all.some((group) => group.players > 0 && group.route[0].airbaseId === id) ? 4 : 0;
      for (const category of ['plane', 'helicopter']) {
        const some = landing.filter((one) => one.category === category), n = some.reduce((sum, { units }) => sum + units.length, 0);
        // one that comes back leaves a stand first: it is counted with those that are held
        const own = some.filter((one) => one.route[0].airbaseId === id && one.route[0].type.startsWith('parking'))
          .reduce((sum, { units }) => sum + units.length, 0), free = stands.filter(takes({ category })).length + own;
        if (flights.some((one) => landsOn(one) === id && one.category === category) && free < n + seats) {
          bad.push(`${n} ${category}s land at ${name}, for ${free} stands`);
        }
      }
    }
    const perBase = Map.groupBy(flights.filter((flight) => landsOn(flight) !== null), landsOn);
    for (const [id, some] of perBase) if (some.length > LANDINGS[asked.level]) bad.push(`${some.length} land at ${fieldOf(id).name}`);
    return bad;
  }

  function judgeWay(flight) {
    const points = flown(flight.route, groundAt), ends = [flight.route[0], flight.route.at(-1)].filter((p) => p.airbaseId !== null);
    if (points.some((p) => terrain.ground(p) === 'outside')) say(flight, 'leaves the map');
    for (const enemy of enemies) {
      const way = [{ x: enemy.x, y: enemy.y }, ...enemy.route.slice(1)];
      const metres = Math.min(...points.map((p) => toWayM(p, way)));
      if (metres < LIMITS.enemyM) say(flight, `comes at ${Math.round(metres / 1000)} km from ${enemy.name}`);
    }
    const away = points.filter((p) => ends.every((end) => distance(end, p) > LIMITS.terminalM));
    for (const { route, points: theirs } of ways) {
      const close = away.find((p) => theirs.some((q) => distance(p, q) < LIMITS.besideM && p.altM < q.altM + LIMITS.aboveM));
      if (close) say(flight, `crosses the way of players who leave from ${route[0].airbaseId}`);
    }
  }

  function judgeFight(one) {
    const points = one.units.map(({ x, y }) => ({ x, y })), reachM = REACH_M[one.units[0].type], { objective, targets } = plain.meta;
    const objectiveAt = objective && (all.find(({ id }) => id === objective.group) ?? targets.find(({ id }) => id === objective.target));
    const toPlayersM = Math.min(Infinity, ...ways.flatMap(({ route }) => points.map((p) => toWayM(p, route))));
    if (toPlayersM < Math.max(LIMITS.waysM, (reachM ?? 0) + LIMITS.beyondReachM)) say(one,
      `is ${Math.round(toPlayersM / 1000)} km from the players`);
    if (objectiveAt && distance(one, objectiveAt) < LIMITS.objectiveM) say(one, 'is near the objective');
    if (flies(one)) return void (one.orders.invisible || say(one, 'can be seen by others'));
    if (terrain.airfields.some((field) => distance(field, one) < 4000)) say(one, 'would take an airfield');
    if (one.category === 'static') return void (['water', 'outside'].includes(terrain.ground(one)) && say(one, 'burns on the sea'));
    if (!one.orders.immortal || !one.orders.invisible) say(one, 'can be seen, or die');
    for (const p of points) if (terrain.ground(p) !== 'free') say(one, `stands on ${terrain.ground(p)}`);
    const told = tasksAt(lived, one.id, 0), fires = told.filter(({ task }) => task === 'fireAtPoint'),
      waits = told.filter(({ task }) => task === 'hold');
    if (!fires.length || waits.length !== fires.length) say(one, 'does not fire by the hour');
    const hours = waits.map(({ until }) => until?.atS), lastS = hours.at(-1), everyS = (hours[1] ?? endS) - hours[0];
    const shells = fires.reduce((sum, { params: { rounds } }) => sum + rounds, 0), has = SHELLS[one.units[0].type] ?? MOST_SHELLS;
    if (shells > has) say(one, `is told to fire ${shells} times, and has ${has}`);
    if (hours.some((s, i) => !(s > (hours[i - 1] ?? 0)))) say(one, 'has no hour of its own for each salvo');
    if (!(lastS > endS - Math.max(12 * MINUTE_S, everyS))) say(one, `is silent from minute ${Math.round(lastS / MINUTE_S)} on`);
    for (const { params: { pos } } of fires) {
      const shotM = distance(one, pos), hit = [...all, ...sky.filter(flies)].flatMap(({ units }) => units).find((unit) => distance(unit,
        pos) < 3000);
      if (hit) say(one, `fires at ${hit.name}`);
      if (shotM > (reachM ?? 3000)) say(one, `fires at ${Math.round(shotM)} m, further than it reaches`);
    }
  }
}

/** For the tests of the judge itself: a place that far from a flight, across its way. */
export const beside = ({ route: [from, to] }, metres) => offset({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
  headingTo(from, to) + 90, metres);
