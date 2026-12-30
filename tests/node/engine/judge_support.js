/**
 * What the support of a flight must be, on top of `judge_joint.js`: there for that flight, near it, at its hour, or gone with it and told.
 * The places and the hours are read in the mission; nothing here is borrowed from the generator.
 */
import { groups } from '../../../src/core/views.js';
import { WAY } from './judge.js';
import { wayOf } from './judge_joint.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const MIN = 60;
/** What sees with its eyes, whatever range of detection our tables give it: no missile homes on it. */
const BY_EYE = /Chaparral|Avenger|Linebacker|Strela|[Ss]tinger|Igla|manpad/;
const LOST = ['NO_STAND', 'NOT_FLYABLE', 'NOT_FOUND', 'ENEMY_BASE'];
/** How far from what its flight strikes a patrol may turn, and how far from its hunting ground a hunter may. */
const [COVERS_M, HUNTS_M, BESIDE_M] = [75000, 110000, 7000];
/** The circle of a site starts from its outermost piece, and not from its middle. */
const RIM_M = 1500;
/** Two that do the same are either this far apart, or at heights this far apart. */
const [SKY_APART_M, HEIGHT_APART_M] = [6000, 190];

/** @returns {string[]} one line per broken rule. The arguments are those of `judge`. */
export function judgeSupport({ after }, order, result, { terrain, tables }) {
  const wrong = [], { package: team, objective } = after.meta.generator.summary;
  const say = (rule, name = '', detail = '') => wrong.push(`${rule} ${name} ${detail}`.trim());
  const asked = order.players.flights, supports = asked.flatMap((f, i) => (Number.isInteger(f.for) ? [i] : []));
  if (!team) return supports.length && !result.refused.some(({ code }) => LOST.includes(code)) ? ['S1 no team'] : [];
  const all = groups(after), told = (code, type) => result.refused.some((r) => r.code === code && (!type || r.params?.type === type));
  const bySlot = new Map(team.flights.map((f) => {
    // one whose route is its author's is not in the batch: only its name says which one it is
    const group = all.find(({ id, name }) => (f.groupId === undefined ? name === f.name : id === f.groupId));
    const kmh = WAY[group.category].kmh(tables.threatWeights.aircraft[f.type].cruiseKmh);
    const over = group.route.find((p) => ['OBJ', 'TGT'].includes(p.name));
    return [f.slot, { ...f, group, over, way: wayOf(group, f, kmh, terrain) }];
  }));
  const at = (i) => bySlot.get(`flight${i + 1}`);
  const isWithout = (type) => result.refused.some(({ code, params }) => code === 'FLIGHT_WITHOUT' && params.what === 'flight'
    && type) || told('NO_STAND', type);
  const context = { say, told, all, objective, tables };
  for (const i of supports) {
    const support = at(i), served = at(asked[i].for);
    if (!support) {
      if (served && !isWithout(asked[i].type)) say('S1 it does not come, and nothing says so', asked[i].type);
      if (!served && !told('SUPPORT_GONE') && !isWithout(asked[i].type)) say('S1 gone with its flight, and nothing says so', asked[i].type);
    } else if (!served) say('S1 it serves a flight that is not there', support.name);
    else if (support.forId !== served.group.id) say('S1 it does not say whom it serves', support.name);
    else look(support, served, context);
  }
  asked.forEach((f, i) => { if (!Number.isInteger(f.for) && at(i)?.forId !== undefined) say('S1 it serves nobody', at(i).name); });
  checkSky([...bySlot.values()], say);
  return wrong;
}

function look(support, served, context) {
  const { role, name, onStationS, untilS } = support, { say, objective, told, all } = context;
  const place = served.over ?? all.find(({ id }) => id === served.targetId) ?? objective;
  if (role === 'escort') return lookBeside(support, served, context);
  // over its place at its hour, from a few minutes before
  const isInAHurry = support.startS < 2 * MIN || told('OWN_HOUR'), beforeS = served.onStationS - onStationS;
  if (beforeS < 4.9 * MIN && !isInAHurry) say(`S2 ${role} comes too late`, name, beforeS / MIN);
  if (untilS < served.onStationS + 3.9 * MIN) say(`S2 ${role} leaves too soon`, name, (untilS - served.onStationS) / MIN);
  if (beforeS > 45 * MIN) say(`S2 ${role} is there long before`, name, beforeS / MIN);
  const station = support.group.route[support.key], turns = support.group.route[support.key + 1];
  const middle = { x: (station.x + turns.x) / 2, y: (station.y + turns.y) / 2 };
  const awayM = Math.round(distance(middle, place));
  if (role === 'cap' && awayM > COVERS_M && !told('NO_FREE_SKY')) say('S3 too far to cover it', name, awayM);
  if (role === 'sead') lookHunt(support, served, context, middle);
}

/** What a hunter goes for is what reaches the way of its flight, when something does. */
function lookHunt({ name, targetId }, { group: { route }, over }, { say, told, all, objective, tables }, middle) {
  const reachOf = ({ units }) => Math.max(0, ...units.map(({ type }) => tables.threatWeights.units[type]?.rangeM ?? 0));
  const isGuided = ({ units }) => units.some(({ type }) => tables.threatWeights.units[type]?.radarM
    && !BY_EYE.test(type)) && reachOf({ units }) > 3000;
  // a column is met where the objective is, with what guards it
  const placeOf = (group) => (group.route.length < 2 ? group : { ...group, x: objective.x, y: objective.y });
  const on = route.slice(1).flatMap((p, i) => Array.from({ length: 40 }, (_, k) => (
    { x: route[i].x + (p.x - route[i].x) * k / 40, y: route[i].y + (p.y - route[i].y) * k / 40 }))).concat(over ?? []);
  const reaches = (group, marginM = 0) => on.some((p) => distance(p, placeOf(group)) < reachOf(group) + marginM);
  const target = all.find(({ id }) => id === targetId);
  if (!target) { if (!told('NO_RADAR_TO_HUNT')) say('S4 it hunts nobody', name); return; }
  const awayM = Math.round(distance(middle, placeOf(target)));
  if (awayM > HUNTS_M && !told('NO_FREE_SKY')) say('S4 too far from what it hunts', name, awayM);
  const { side } = target, foes = all.filter((group) => group.side === side && group.category === 'vehicle' && isGuided(group));
  const isOfUse = !isGuided(target) || reaches(target, RIM_M) || !foes.some((group) => reaches(group));
  if (!isOfUse) say('S4 another site threatens its flight', name);
}

/** From the first point of the others to the one after their target, it is beside them at every minute. */
function lookBeside({ name, way: { places }, onStationS }, served, { say }) {
  const theirs = served.way.places.filter(({ s }) => s >= onStationS + MIN && s <= served.onStationS);
  const far = theirs.find((p) => !places.some((q) => Math.abs(q.s - p.s) < 1.5 * MIN && distance(p, q) < BESIDE_M));
  if (far) say('S5 it is not beside them', name, `${served.name} ${Math.round(far.s / MIN)}`);
}

/** Nobody shares his racetrack with somebody at the same height. */
function checkSky(members, say) {
  const isHolding = ({ role, atS, group }) => ['cap', 'sead'].includes(role) && atS === undefined && group.category === 'plane';
  const holding = members.filter(isHolding)
    .map(({ name, key, group: { route, units } }) => ({ name, count: units.length, altM: route[key].altM,
      x: (route[key].x + route[key + 1].x) / 2, y: (route[key].y + route[key + 1].y) / 2 }));
  holding.forEach((a, i) => holding.slice(i + 1).forEach((b) => {
    if (distance(a, b) < SKY_APART_M && Math.abs(a.altM - b.altM) < HEIGHT_APART_M) say('S6 two in the same sky', a.name, b.name);
  }));
}
