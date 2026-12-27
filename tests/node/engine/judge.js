/**
 * Reads a mission after a draw and says which rules it breaks. It knows the terrain, the tables and the mission, and nothing of how the
 * generator works: it borrows no function from it, so that a mistake there is not made twice here.
 */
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
const MINUTES_OVER_TARGET = 15;
/** A site may turn by 30 degrees to find its ground, and some layouts are 30 degrees askew themselves. */
const ASKEW_DEG = 61;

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
  const old = new Set(groups(before).map((g) => g.id));
  const all = groups(after);
  const drawn = all.filter((g) => !old.has(g.id));
  const enemy = order.side === 'blue' ? 'red' : 'blue';
  const ofEnemy = drawn.filter((g) => g.side === enemy);
  const { objective, base } = result.summary;
  const axis = heading(objective, base);
  const weights = tables.threatWeights;
  const rangeOf = (g) => Math.max(0, ...g.units.map((u) => (weights.units[u.type] || {}).rangeM || 0));
  const onGround = (g) => g.category === 'vehicle' || g.category === 'static';

  drawn.filter(onGround).forEach((g) => checkGround(g, terrain, say));
  drawn.filter((g) => g.category === 'static').forEach((g) => checkRoads(g, terrain, tables.statics.types, say));
  checkNeighbours(drawn.filter(onGround), all, say);
  const target = result.summary.kind === 'runway' && objective;
  checkAirfields(drawn.filter(onGround), { sides: airbaseSides(after), target, enemy }, terrain, say);
  checkHelicopterBases(ofEnemy.filter(onGround), all, order.side, say);
  checkBudget(ofEnemy, all.filter((g) => old.has(g.id) && g.side === enemy), result.summary, weights, rangeOf, say);
  checkYears(ofEnemy, Number(clock(after).date.slice(0, 4)), tables.serviceYears.vehicles, say);

  ofEnemy.filter((g) => g.category === 'vehicle' && g.meta.role !== 'objective').forEach((g) => {
    const has = (pattern) => g.units.some((u) => pattern.test(u.type));
    const [far, away] = [distance(g, objective), between(heading(objective, g), axis)];
    if (has(LONG_RANGE_SAM)) say('M4 long range drawn', g);
    if (has(MEDIUM_SAM) && (far < 6900 || far > 15400)) say('M4 medium range place', g, Math.round(far));
    if (has(SHORT_SAM) && away > 75) say('M4 short range off the axis', g, Math.round(away));
    if (has(WARNING_RADAR) && away < 90) say('M4 radar in front', g, Math.round(away));
    if ((has(MEDIUM_SAM) || has(SHORT_SAM)) && between(looksTo(g), heading(g, base)) > ASKEW_DEG) say('M4 looks away', g);
  });
  ofEnemy.filter((g) => g.category === 'vehicle' && rangeOf(g) > 3000).forEach((g) => {
    if (distance(g, base) < rangeOf(g)) say('M5 base in range', g, Math.round(distance(g, base)));
  });
  const flown = { order, result, objective, terrain, rangeOf, weights, foes: all.filter((g) => g.side === enemy) };
  drawn.filter((g) => g.players).forEach((g) => checkFlight(g, flown, say));
  const names = all.map((g) => g.name);
  names.filter((n, i) => names.indexOf(n) !== i).forEach((n) => say('name twice', null, n));
  return wrong;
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

/** The enemy holds the airfield that it defends, and the pads around it. Elsewhere, no group near an airfield that is not of its side. */
function checkAirfields(drawn, { sides, target, enemy }, terrain, say) {
  const held = (a) => target && sides[a.id] === 'neutrals' && distance(a, target) < 6000;
  drawn.forEach((g) => terrain.airfields.filter((a) => sides[a.id] !== g.side && !(g.side === enemy && held(a))).forEach((a) => {
    if (distance(a, g) < 4000) say('M3 near an airfield', g, `${a.name} ${Math.round(distance(a, g))}`);
  }));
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
    if (service[u.type] && service[u.type][0] > year) say('M7 not in service', g, `${u.type} ${year}`);
  }));
}

function checkFlight(g, { order, result, objective, terrain, rangeOf, weights, foes }, say) {
  const told = new Set(result.refused.map((r) => r.code));
  if (g.route.length < 6) { say('M8 no route', g, g.route.length); return; }
  const [start, , initial, over, out] = g.route;
  const end = g.route[g.route.length - 1];
  if (distance(over, objective) > 50) say('M8 misses the objective', g);
  if (distance(start, end) > 5000) say('M8 does not come home', g);
  if (between(heading(over, initial), heading(over, out)) < 35) say('M8 same way out', g);
  const lengthM = g.route.slice(1).reduce((sum, p, i) => sum + distance(p, g.route[i]), 0);
  const { cruiseKmh } = weights.aircraft[g.units[0].type];
  if (lengthM / 1000 / cruiseKmh * 60 + MINUTES_OVER_TARGET > order.sessionMin && !told.has('OUT_OF_REACH')) say('M3 out of reach', g);
  const covered = (p) => foes.some((f) => rangeOf(f) > 3000 && distance(f, p) < rangeOf(f) + 3000 - 50);
  if (covered(initial) && !told.has('INITIAL_POINT_UNDER_FIRE')) say('M8 initial point under fire', g);
  if (covered(out) && !told.has('WAY_OUT_UNDER_FIRE')) say('M8 way out under fire', g);
  if (g.route.some((p) => terrain.ground(p) === 'outside')) say('M8 off the map', g);
}
