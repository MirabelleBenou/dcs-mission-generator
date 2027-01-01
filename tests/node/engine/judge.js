/**
 * Reads a mission after a draw and says which rules it breaks. It knows the terrain, the tables and the mission, and nothing of how the
 * generator works: it borrows no function from it, so that a mistake there is not made twice here.
 */
import { sentencesOf } from '../../../src/core/triggers/ours.js';
import { airbaseSides, clock, groups } from '../../../src/core/views.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const heading = (a, b) => (Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + 360) % 360;
const between = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const LONG_RANGE_SAM = /^(S_75M_Volhov|S-300PS|S-200|Patriot)/;
const MEDIUM_SAM = /^(Kub 1S91|snr s-125|SA-11 Buk LN|Hawk pcp)/;
const SHORT_SAM = /^(Osa 9A33|Tor 9A331|Roland ADS|rapier_fsa_launcher)/;
const WARNING_RADAR = /^(1L13|55G6|P14_SR|FPS-117$)/;
const SKILL_FACTOR = { Average: 1, Good: 1.2, High: 1.4 };
const FIGHTER_POINTS = 2;
/**
 * Minutes on the ground, of a group or of what is told of one: DCS took 7 to 9 for two Mi-24P, 11 to 13 for four, 14 to 16 for two Mi-8MT,
 * and 13 to 14 for two F-4E.
 */
export function startMinOf({ category, units, type = units[0].type, count = units.length }) {
  if (category === 'plane') return 15;
  return (type === 'Mi-8MT' ? 16 : 10) + (count > 2 ? (count - 2) * 1.5 : 0);
}
/** The same once one knows where it leaves from: six minutes on a ship, fourteen at least where the longest runway has 2,600 m. */
export function startMinAt(group, { after, terrain }) {
  const { category, units: [{ type }], route: [{ padUnitId, airbaseId }] } = group, usual = startMinOf(group);
  if (category === 'plane') return usual;
  const isAboard = padUnitId && groups(after).some((g) => g.category === 'ship' && g.units.some(({ id }) => id === padUnitId));
  if (isAboard) return type === 'Mi-8MT' ? 16 : 6;
  const field = terrain.airfields.find(({ id }) => id === airbaseId);
  return field?.runways.some(({ lengthM }) => lengthM >= 2600) ? Math.max(14, usual) : usual;
}
/** By kind of aircraft: the minutes over the objective, then the speed from end to end, and the most in any case. */
export const WAY = {
  helicopter: { overMin: 15, kmh: () => 180, mostM: 220000 },
  plane: { overMin: 10, kmh: (cruise) => cruise * 0.85, mostM: 700000 },
};
/** With less room than this, there is no time for a way back that is another one. */
const LOOP = 1.07;
const LOOP_BEYOND_LINE = 1.3;
/** Of the pace of a type, the least that a leg is written with. */
const LEAST_PACE = 0.6;
/** Of the same pace, the most on a first leg that is shorter than this: whoever climbs does not go fast, nor slower than a jet climbs. */
const [CLIMB_PACE, CLIMBS_AT_KMH, CLIMBS_FOR_M] = [0.8, 455, 30000];
/** Who comes over the objective after others knows their hour to these minutes before the draw, and keeps them to come home. */
const AFTER_OTHERS_MIN = 5;
const START_UP_MIN = 10;
const ROUND_ABOUT_MIN = 10;
const MOST_GROUND_UNITS = 120;
/** A site may turn by 30 degrees to find its ground, and some layouts are 30 degrees askew themselves. */
const ASKEW_DEG = 61;
/** The reach of an SA-8, the most that an easy mission draws, and the least that a radar hunter is needed for. */
const [EASY_RANGE_M, MEDIUM_RANGE_M] = [10500, 13000];

/**
 * The groups that a batch left as they were. One that it deletes and draws again in the same place is a new one. A view is the same object
 * as long as neither its group nor a text of the mission changes.
 */
export function unchanged(before, after, operations = []) {
  const gone = new Set(operations.filter(({ op }) => op === 'delete_objects').flatMap(({ input }) => input.refs)
    .filter(({ kind }) => kind === 'group').map(({ id }) => id));
  const was = new Map(groups(before).filter(({ id }) => !gone.has(id)).map((g) => [g.id, g]));
  const isSame = (g) => was.get(g.id) === g || (was.has(g.id) && JSON.stringify(was.get(g.id)) === JSON.stringify(g));
  return new Set(groups(after).filter(isSame));
}

/**
 * @param {object} mission { before, after } the state before and after the batch
 * @param {object} order
 * @param {object} result what draw returned
 * @param {{ terrain: object, tables: object }} context
 * @returns {string[]} one line per broken rule; an empty list is a good mission
 */
export function judge({ before, after }, order, result, { terrain, tables }) {
  const wrong = [];
  const say = (rule, group, detail = '') => wrong.push(`${rule} ${group ? `${group.name} ` : ''}${detail}`.trim());
  const old = unchanged(before, after, result.operations);
  const all = groups(after);
  // the flight that keeps the route of its author is no part of the draw
  const kept = new Set(result.refused.filter(({ code }) => code === 'ROUTE_KEPT').map(({ params }) => params.groupId));
  // the men who get off are put by the sentence that carries them: `judge_transport.js` and the tests of the triggers look at them
  const landed = new Set(sentencesOf(after, tables).flatMap(({ made }) => made?.groupIds ?? []));
  const drawn = all.filter((g) => !old.has(g) && !landed.has(g.id) && !(kept.has(g.id) && result.summary.package));
  const enemy = order.side === 'blue' ? 'red' : 'blue';
  const ofEnemy = drawn.filter((g) => g.side === enemy);
  const { objective, base } = result.summary;
  const goesThere = isSentThere(after);
  const arrives = arrivalOf(drawn.filter(goesThere));
  const axis = arrives ? heading(objective, arrives) : result.summary.arrivalDeg;
  const weights = tables.threatWeights;
  const rangeOf = (g) => Math.max(0, ...g.units.map((u) => (weights.units[u.type] || {}).rangeM || 0));
  const onGround = (g) => g.category === 'vehicle' || g.category === 'static';

  drawn.filter(onGround).forEach((g) => checkGround(g, terrain, say));
  drawn.filter((g) => g.category === 'static').forEach((g) => checkRoads(g, terrain, tables.statics.types, say));
  checkNeighbours(drawn.filter(onGround), all, say);
  checkAirfields(drawn.filter(onGround), airbaseSides(after), terrain, say);
  checkSites(drawn, all.filter((g) => !landed.has(g.id)), say);
  checkHelicopterBases(ofEnemy.filter(onGround), all, order.side, say);
  checkBudget(ofEnemy, all.filter((g) => old.has(g) && g.side === enemy), result.summary, weights, rangeOf, say);
  checkYears(ofEnemy, Number(clock(after).date.slice(0, 4)), tables.serviceYears.vehicles, say);

  ofEnemy.filter((g) => g.category === 'vehicle' && g.meta.slot !== 'objective').forEach((g) => {
    const has = (pattern) => g.units.some((u) => pattern.test(u.type));
    const [far, away] = [distance(g, objective), between(heading(objective, g), axis)];
    if (has(LONG_RANGE_SAM)) say('M4 long range drawn', g);
    if (has(MEDIUM_SAM) && result.summary.distanceM < rangeOf(g) + 15000) say('M4 medium range too close to the base', g);
    if (has(MEDIUM_SAM) && (far < 6800 || far > 15400)) say('M4 medium range place', g, Math.round(far));
    // in close support they stand behind the line of contact, wherever the players come from
    // beside the way of men who are taken somewhere, they stand on a flank: `judge_transport.js` says where
    const isOnLine = order.genre === 'support' || order.genre === 'transport';
    if (has(SHORT_SAM) && !isSecond(g) && !isOnLine && away > 95) say('M4 short range off the axis', g, Math.round(away));
    if (has(WARNING_RADAR) && !isSecond(g) && !isOnLine && away < 75) say('M4 radar in front', g, Math.round(away));
    // the axis is known to 20 degrees when the group is placed, and a site close to the objective sees the difference
    const askew = arrives ? between(looksTo(g), heading(g, arrives)) : 0;
    if ((has(MEDIUM_SAM) || has(SHORT_SAM)) && askew > ASKEW_DEG + 35) say('M4 looks away', g, Math.round(askew));
    // a group is where its first unit is, which may be 150 m from its middle; in a team, the next ones come a kilometre beside the first
    const besideM = result.summary.package && arrives ? 1000 / distance(objective, arrives) : 0;
    const isOnAxis = away <= 61 + (Math.atan(150 / far) + Math.atan(besideM)) * 180 / Math.PI;
    const isSaidSo = g.name === g.meta.site && g.meta.why.some((w) => w.code === 'ON_ARRIVAL_AXIS');
    if (isSaidSo && !isOnAxis) say('M9 not on the axis', g, Math.round(away));
  });
  const site = all.find((g) => g.id === after.meta.objective?.group)?.meta?.site;
  const flown = { tables, before, after, site, order, result, objective, terrain, rangeOf, weights, loadouts: tables.loadouts,
    foes: all.filter((g) => g.side === enemy) };
  if (!order.objective.sam && !order.objective.groupId) checkMissiles(ofEnemy, order, flown, say);
  const placed = drawn.filter(onGround).reduce((sum, g) => sum + g.units.length, 0);
  if (placed > MOST_GROUND_UNITS) say('too many units', null, placed);
  ofEnemy.filter((g) => g.category === 'vehicle' && rangeOf(g) > 3000).forEach((g) => {
    if (distance(g, base) < rangeOf(g)) say('M5 base in range', g, Math.round(distance(g, base)));
  });
  const going = drawn.filter(goesThere);
  ofEnemy.filter((g) => g.meta.role === 'patrol' && g.meta.slot !== 'decoy').forEach((g) => checkColumn(g, going, flown, say));
  // those that come for a team have hours of their own: see `judge_joint.js`
  if (!teamIn(after) && !isOnlyCover(after)) ofEnemy.filter((g) => g.meta.role === 'fighters').forEach((g) => checkFighters(g, order, say));
  going.filter((g) => g.players).forEach((g) => checkFlight(g, flown, say));
  drawn.filter((g) => ['plane', 'helicopter'].includes(g.category)).forEach((g) => checkPace(g, weights, say));
  const names = all.map((g) => g.name);
  names.filter((n, i) => names.indexOf(n) !== i).forEach((n) => say('name twice', null, n));
  return wrong;
}

/** Nobody goes over the objective: the draw says it. */
const isOnlyCover = (state) => state.meta.generator?.refused?.some((r) => r.code === 'NOBODY_TO_COVER');
const teamIn = (state) => state.meta.generator?.summary?.package;

/** In a team, only the main flights go over the objective at the hour of the mission; without one, every flight does. */
export function isSentThere(state) {
  const team = teamIn(state) ?? (isOnlyCover(state) ? { flights: [] } : undefined);
  const main = team && team.flights.filter((f) => f.atS === team.atS).map((f) => f.name);
  return (g) => !main || !['plane', 'helicopter'].includes(g.category) || g.meta?.role === 'fighters' || main.includes(g.name);
}

/** The heading its vehicles share. */
function looksTo(g) {
  const sum = (f) => g.units.reduce((total, u) => total + f(u.headingDeg * Math.PI / 180), 0);
  return Math.atan2(sum(Math.sin), sum(Math.cos)) * 180 / Math.PI;
}

function checkGround(g, terrain, say) {
  g.units.forEach((u) => {
    const ground = terrain.ground(u);
    if (g.followsRoads) {
      const road = terrain.roads.nearest(u, 100);
      if (!road || road.distanceM > 10) say('M6 off the road', g, u.type);
    } else if (g.meta.role === 'objective' && ground === 'airfield' && ['Planes', 'Helicopters'].includes(u.kind)) {
      if (!terrain.airfields.some((a) => a.stands.some((s) => distance(s, u) < 3))) say('M2 parked off a stand', g, u.type);
    } else if (ground !== 'free') say('M2 ground', g, `${u.type} ${ground}`);
    else if (terrain.slopeDeg(u) > 12) say('M2 slope', g, `${u.type} ${terrain.slopeDeg(u)}`);
  });
  g.route.slice(1).filter(() => !g.followsRoads).forEach((p) => { if (terrain.ground(p) === 'water') say('M6 into water', g); });
}

/** A second objective has its own guard, and no rule says on which side it stands. */
const isSecond = (g) => /^second/.test(g.meta.slot);

/** No building across a road. */
function checkRoads(g, terrain, buildings, say) {
  g.units.filter((u) => buildings[u.type] && buildings[u.type].sizeM).forEach((u) => {
    const half = Math.min(...buildings[u.type].sizeM) / 2;
    if (terrain.roads.nearest(u, half)) say('M2 across a road', g, u.type);
  });
}

function checkNeighbours(drawn, all, say) {
  const pads = (u) => /FARP$/.test(u.type) || u.kind === 'Heliports';
  const cells = new Map();
  const cell = (x, y) => `${Math.floor(x / 100)}|${Math.floor(y / 100)}`;
  all.filter((g) => g.category !== 'plane').forEach((g) => g.units.forEach((u) => {
    const key = cell(u.x, u.y);
    cells.set(key, [...(cells.get(key) || []), { u, g }]);
  }));
  drawn.forEach((g) => g.units.forEach((u) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      (cells.get(cell(u.x + i * 100, u.y + j * 100)) || []).forEach((other) => {
        if (other.u.id === u.id || pads(u) || pads(other.u)) return;
        if (distance(u, other.u) < 8 - 0.05) say('one on another', g, `${u.type} ${other.u.type} ${distance(u, other.u).toFixed(1)}`);
      });
    }
  }));
}

/** No group near an airfield that is not of its side, nor on the road that a column takes. */
function checkAirfields(drawn, sides, terrain, say) {
  drawn.forEach((g) => {
    const legs = g.followsRoads ? g.route.slice(1, 3).map((p, i) => terrain.roads.path(g.route[i], p)) : [];
    const passes = legs.flatMap((path) => (path || { points: [] }).points);
    terrain.airfields.filter((a) => sides[a.id] !== g.side).forEach((a) => {
      const nearest = Math.min(distance(a, g), ...passes.map((p) => distance(a, p)));
      if (nearest < 4000) say('M3 near an airfield', g, `${a.name} ${Math.round(nearest)}`);
    });
  });
}

/** Every group belongs to a site: it carries its name, and no other site has it. */
function checkSites(drawn, all, say) {
  const ofOthers = new Set(all.filter((g) => !drawn.includes(g)).map((g) => g.name.split('-').slice(0, 2).join('-')));
  drawn.filter((g) => g.meta.source === 'generated').forEach((g) => {
    const { site, slot } = g.meta;
    if (!site || !slot) say('no site', g);
    // the user gives the names that he wants, and the operation that adds a pad names its trucks by their type
    else if (!g.meta.touched && slot !== 'farp' && g.name !== site && !g.name.startsWith(`${site}-`)) {
      say('not named after its site', g, site);
    } else if (ofOthers.has(site)) say('site taken twice', g, site);
  });
}

/** That of the order: the mission lists its groups by category. */
const firstFlight = (drawn) => drawn.filter((g) => g.players).sort((a, b) => ((a.meta.slot || a.id) < (b.meta.slot || b.id) ? -1 : 1))[0];

/** Where the players come from: the initial point of the first flight. */
const arrivalOf = (drawn) => (firstFlight(drawn) || { route: [] }).route.find((p) => p.name === 'IP');

/** Without somebody to hunt its radar, no battery of medium range; in an easy mission, nothing past an SA-8. */
function checkMissiles(foes, order, { rangeOf, weights, loadouts }, say) {
  const { flights, kind } = order.players;
  const isArmed = (f) => weights.aircraft[f.type]?.sead || (loadouts.types[f.type] ?? []).some((l) => l.roles.includes('sead'));
  const hunts = flights.some((f) => f.type && isArmed(f)) || (!flights.length && kind === 'plane');
  if (flights.some((f) => f.groupId)) return;
  foes.filter((g) => g.category === 'vehicle').forEach((g) => {
    const reach = rangeOf(g);
    if (!hunts && reach > MEDIUM_RANGE_M) say('M4 medium range and nobody to hunt it', g, reach);
    if (order.difficulty === 'easy' && reach > EASY_RANGE_M) say('M4 too much for an easy mission', g, reach);
  });
}

/** A patrol drives until the session ends; a convoy is still on the road when the players come, and stops where it is closest. */
function checkColumn(g, drawn, { order, objective, terrain, weights }, say) {
  if (g.route.length < 2) {
    // one that has nowhere to turn stays beside a road: it says so, and it does
    if (!g.meta.why.some(({ code }) => code === 'HALTED')) say('M6 stands still, and not told', g);
    if (g.units.some((u) => !terrain.roads.nearest(u, 40))) say('M6 halted off the road', g);
    return;
  }
  const [start, end] = g.route;
  const { points, lengthM } = terrain.roads.path(start, end);
  const minutes = lengthM * (g.route.length - 1) / 1000 / end.speedKmh * 60;
  if (g.route.length > 2) {
    if (minutes < order.sessionMin - 1) say('M6 patrol stops early', g, Math.round(minutes));
    return;
  }
  const ends = distance(end, objective);
  const near = Math.min(...points.slice(1).map((p, i) => distanceToLeg(objective, points[i], p)));
  if (ends > near + 250) say('M6 convoy goes past', g, `${Math.round(ends)} ${Math.round(near)}`);
  [firstFlight(drawn)].filter(Boolean).forEach((f) => {
    const over = f.route.findIndex((p) => p.name === 'OBJ');
    const metres = f.route.slice(1, over + 1).reduce((sum, p, i) => sum + distance(p, f.route[i]), 0);
    const arrival = startMinOf(f) + metres / 1000 / WAY[f.category].kmh(weights.aircraft[f.units[0].type].cruiseKmh) * 60;
    // the players may have to go round what was placed after the convoy
    if (minutes < arrival - ROUND_ABOUT_MIN) say('M6 convoy already parked', g, `${Math.round(minutes)} ${Math.round(arrival)}`);
  });
}

function distanceToLeg(p, a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const share = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return distance(p, { x: a.x + dx * share, y: a.y + dy * share });
}

/** The station is the leg flown last; nobody is on it before the players leave, and somebody is until the end. */
function checkFighters(g, order, say) {
  const minutesTo = (count) => g.route.slice(1, count + 1).reduce((sum, p, i) => sum + distance(p, g.route[i]) / p.speedKmh * 0.06, 0);
  const [a, b] = g.route.slice(-2);
  const first = g.route.findIndex((p) => distance(p, a) < 1 || distance(p, b) < 1);
  if (minutesTo(first) < START_UP_MIN) say('fighters there too early', g, Math.round(minutesTo(first)));
  if (minutesTo(g.route.length - 1) < order.sessionMin) say('fighters gone too early', g, Math.round(minutesTo(g.route.length - 1)));
}

function checkHelicopterBases(foes, all, side, say) {
  const pads = all.filter((g) => g.side === side && g.category === 'static' && g.units.some((u) => /FARP|HELIPAD/i.test(u.type)));
  foes.forEach((g) => pads.forEach((p) => { if (distance(g, p) < 3000) say('M3 near a helicopter base', g); }));
}

function checkBudget(foes, there, summary, weights, rangeOf, say) {
  const points = (g) => (g.category === 'plane' ? FIGHTER_POINTS * g.units.length
    : g.units.reduce((sum, u) => sum + ((weights.units[u.type] || {}).points || 0), 0) * (SKILL_FACTOR[g.units[0].skill] || 1));
  const total = (list) => list.reduce((sum, g) => sum + points(g), 0);
  const spent = total(foes);
  const met = total(there.filter((g) => g.category === 'vehicle' && distance(g, summary.objective) <= rangeOf(g) + 9000));
  if (spent > 0.001 && spent + met > summary.budget + 0.001) {
    say('M4 budget', null, `${spent.toFixed(1)} and ${met.toFixed(1)} for ${summary.budget}`);
  }
  if (summary.threatPoints + 0.001 < spent) say('M4 points told', null, `${summary.threatPoints} for ${spent.toFixed(1)}`);
}

function checkYears(foes, year, service, say) {
  foes.filter((g) => g.category === 'vehicle').forEach((g) => g.units.forEach((u) => {
    const [from, , to] = service[u.type] || [0, 0, null];
    if (from > year || (to !== null && to < year)) say('M7 not in service', g, `${u.type} ${year}`);
  }));
}

/** One circle per site, that of its longest weapon: its guard is met with it. */
function circlesOf(foes, rangeOf) {
  const bySite = new Map();
  foes.forEach((f) => {
    const site = (f.meta && f.meta.site) || f.id;
    const reach = rangeOf(f);
    if (!bySite.has(site) || bySite.get(site).reach < reach) bySite.set(site, { x: f.x, y: f.y, reach });
  });
  return [...bySite.values()];
}

const siteNameOf = (f) => (f.meta && f.meta.site) || f.id;

/** In a team, the sites that somebody hunts from his racetrack, a minute at least before this flight comes within their range. */
function silencedFor(g, state, foes, rangeOf) {
  const { package: team } = state.meta.generator.summary;
  const isInTeam = team && team.flights.some((f) => f.name === g.name);
  const hunters = isInTeam ? team.flights.filter((f) => f.role === 'sead' && f.atS === undefined) : [];
  const [start, first] = g.route;
  const leftS = first.etaS - distance(start, first) / first.speedKmh * 3.6;
  const comesS = (site) => {
    const near = foes.filter((f) => siteNameOf(f) === site && rangeOf(f) > 3000);
    for (let i = 1; i < g.route.length; i++) {
      const [a, b] = [g.route[i - 1], g.route[i]];
      const fromS = i === 1 ? leftS : a.etaS;
      for (let k = 0; k <= 100; k++) {
        const p = { x: a.x + (b.x - a.x) * k / 100, y: a.y + (b.y - a.y) * k / 100 };
        if (near.some((f) => distance(f, p) < rangeOf(f))) return fromS + (b.etaS - fromS) * k / 100;
      }
    }
    return Infinity;
  };
  const sites = hunters.map((f) => ({ f, target: foes.find((foe) => foe.id === (f.targetId ?? state.meta.objective.group)) }))
    .filter(({ target }) => target);
  return new Set(sites.filter(({ f, target }) => comesS(siteNameOf(target)) >= f.onStationS + 50).map(({ target }) => siteNameOf(target)));
}

/** The way there and the way back are looked at every kilometre. */
function samplesOf(points) {
  return points.slice(1).flatMap((p, i) => {
    const count = Math.max(1, Math.round(distance(p, points[i]) / 1000));
    return Array.from({ length: count }, (_, k) => ({ x: points[i].x + (p.x - points[i].x) * k / count,
      y: points[i].y + (p.y - points[i].y) * k / count }));
  });
}

function crosses(a, b, c, d) {
  const turn = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

/** Nobody flies slowly to be on time: he waits on the ground, or on his racetrack. An escort goes at the pace of the others. */
function checkPace(g, weights, say) {
  const { cruiseKmh } = weights.aircraft[g.units[0].type] ?? {};
  if (!cruiseKmh) return;
  const least = Math.min(...g.route.slice(1).map((p) => p.speedKmh));
  // one that leaves the ground climbs first: DCS sent two F-4E there at full speed, and they never went up
  const [start, first] = g.route, fastest = Math.max(CLIMBS_AT_KMH, CLIMB_PACE * WAY.plane.kmh(cruiseKmh));
  const climbs = g.category === 'plane' && g.players && start.type !== 'turningPoint' && distance(start, first) < CLIMBS_FOR_M;
  if (climbs && first.speedKmh > fastest) say('M8 too fast to climb', g, Math.round(first.speedKmh));
  if (least < LEAST_PACE * WAY[g.category].kmh(cruiseKmh)) say('M8 slower than it flies', g, Math.round(least));
}

function checkFlight(g, { tables, before, after, site, order, result, objective, terrain, rangeOf, weights, foes }, say) {
  const told = new Set(result.refused.map((r) => r.code));
  if (told.has('ROUTE_KEPT')) return;
  // who takes men somewhere goes by where they wait: `judge_transport.js` follows him
  if (order.genre === 'transport') return;
  if (g.route.length < 6) { say('M8 no route', g, g.route.length); return; }
  const at = (name) => g.route.findIndex((p) => p.name === name);
  const [over, end] = [at('OBJ'), g.route.length - 1];
  const [start, initial, target, out, home] = [0, at('IP'), over, over + 1, end].map((i) => g.route[i]);
  if (!target || distance(target, objective) > 50) { say('M8 misses the objective', g); return; }
  if (distance(start, home) > 5000) say('M8 does not come home', g);
  // from the middle of the airfield, whatever the stand
  // a ship is not where it was at the start: they come back to the point that says where it is
  const isToShip = g.route.at(-2).name === 'SHIP', flown = isToShip ? g.route.slice(1, -1) : g.route.slice(1);
  const lengthM = [home, ...flown].reduce((sum, p, i, all) => sum + (i ? distance(p, all[i - 1]) : 0), 0);
  const { overMin, kmh, mostM } = WAY[g.category], startMin = startMinOf(g);
  const allowedM = Math.min(mostM, (order.sessionMin - startMin - overMin) * kmh(weights.aircraft[g.units[0].type].cruiseKmh) * 1000 / 60);
  if (lengthM > allowedM + 1 && !told.has('TOO_FAR_FOR_SESSION')) say('M3 too far for the session', g, Math.round(lengthM / 1000));
  // beyond a front line, the first ground of the enemy may be as far as a team can go that waits for its last flight
  const loop = tables.theatres.theatres[after.theatre].front ? LOOP_BEYOND_LINE : LOOP;
  const mPerMin = kmh(weights.aircraft[g.units[0].type].cruiseKmh) * 1000 / 60;
  // whoever had an hour of his own before the draw has what is left of the session
  const lateMin = (groups(before).find((f) => f.id === g.id)?.route[0].etaS ?? 0) / 60, { package: team } = after.meta.generator.summary;
  const backMin = team ? order.sessionMin - overMin - team.atS / 60 - AFTER_OTHERS_MIN : Infinity;
  const roomM = Math.min(allowedM - lateMin * mPerMin, 2 * backMin * mPerMin);
  const straightM = distance(home, objective) + distance(objective, isToShip ? flown.at(-1) : home);
  const hasRoom = !told.has('TOO_FAR_FOR_SESSION') && roomM > loop * straightM;
  if (hasRoom && between(heading(target, initial), heading(target, out)) < 35) say('M8 same way out', g);
  // what moves and is the objective is met there, and not where it starts
  const isMet = (f) => f.meta?.slot === 'objective' && f.meta.site === site && f.route.length > 1;
  const met = foes.map((f) => (isMet(f) ? { ...f, x: objective.x, y: objective.y } : f));
  const silent = silencedFor(g, after, foes, rangeOf);
  const circles = circlesOf(met.filter((f) => rangeOf(f) > 3000 && !silent.has(siteNameOf(f))), rangeOf);
  const covered = (p, margin) => circles.some((c) => distance(c, p) < c.reach + margin);
  if (covered(initial, 2950) && !told.has('INITIAL_POINT_UNDER_FIRE')) say('M8 initial point under fire', g);
  if (covered(out, 2950) && !told.has('WAY_OUT_UNDER_FIRE')) say('M8 way out under fire', g);
  if (g.route.some((p) => terrain.ground(p) === 'outside')) say('M8 off the map', g);

  const [there, back] = [g.route.slice(0, over + 1), g.route.slice(over)];
  const ofOthers = circles.filter((c) => distance(c, objective) >= c.reach + 300);
  const under = samplesOf(g.route).filter((p) => ofOthers.some((c) => distance(c, p) < c.reach)).length;
  if (under > 2 && !told.has('WAY_UNDER_FIRE')) say('M8 under fire and not told', g, under);
  if (distance(start, objective) < 20000 || !hasRoom) return; // too short for two ways, or for any detour
  const cross = there.slice(1).some((p, i) => back.slice(1).some((q, j) => {
    const legs = [there[i], p, back[j], q];
    return crosses(...legs) && legs.every((l) => distance(l, start) > 8000);
  }));
  if (cross) say('M8 the ways cross', g);
  // looked at every kilometre: one in a hundred is not told from none
  const beside = samplesOf(back).filter((p) => there.slice(1).some((q, i) => distanceToLeg(p, there[i], q) < 2900)).length;
  if (beside / samplesOf(back).length > 0.41) say('M8 the same way back', g, (beside / samplesOf(back).length).toFixed(2));
}
