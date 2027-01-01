/**
 * What a mission of transport owes to who flies it: who waits, where, how many, by what hour, and that nobody lands under fire. Like the
 * other judges, it borrows nothing from the generator: everything is read in the mission.
 */
import { problemsOf } from '../../../src/core/triggers/check.js';
import { sentencesOf } from '../../../src/core/triggers/ours.js';
import { groups, tasksAt } from '../../../src/core/views.js';
import { massLeft } from '../../../src/core/transport.js';
import { get, list } from '../../../src/core/lua.js';
import { indexOf } from '../../../src/core/walk.js';
import { carriages } from '../../../src/core/carriage.js';

/** Three groups in four, and all of them below three. */
const shareOf = (groups) => (groups < THREE ? groups : Math.ceil(groups * (THREE / IN_FOUR)));

/** What counts those whom the AI puts down: one sentence for all of them, around where they get off, for the same hour. */
function judgeArrival({ flight, troops, to, byS, sentences }, say) {
  const found = sentences.filter(({ recipe, values }) => recipe === 'troopsArrived' && values.troops.some((id) => troops.includes(id)));
  if (found.length !== 1) return say('T4 nobody counts those of the AI, or twice', flight.name, found.length);
  const [{ values }] = found, enough = shareOf(troops.length);
  if (String(values.troops) !== String(troops)) say('T4 the AI takes others than those who are counted', flight.name, values.troops);
  if ((values.enough ?? troops.length) !== enough) say('T4 not the share that it should be', flight.name, values.enough);
  if (values.beforeS !== byS || !values.late || !values.toMark) say('T4 another hour, or something unsaid', flight.name, values.beforeS);
  if (distance(values.to, to) > 1 || values.distanceM < 100 * flight.units.length)
    say('T4 they get off elsewhere', flight.name, distance(values.to, to));
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** From a point to the closest railway. */
const railM = ({ railways = [] }, p) => railways.flatMap((track) => track.slice(1).map((b, i) => {
  const a = track[i], [dx, dy] = [b.x - a.x, b.y - a.y], t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  return distance(p, { x: a.x + Math.min(1, Math.max(0, t)) * dx, y: a.y + Math.min(1, Math.max(0, t)) * dy });
})).reduce((least, metres) => Math.min(least, metres), Infinity);
const MAN_KG = 100;
/** Open ground around a mark, and around each aircraft that lands side by side; and how far from the men, who are in squads. */
const [OPEN_M, MEN_OFF_M, OTHERS_OFF_M] = [60, 45, 55];
/** Wires and poles go along the roads and the railways. */
const WIRES_M = 50;
const MOST_SLOPE_DEG = 8;
/** A weapon never reaches a mark; what drives has a gun or a machine gun as well, of which the tables say nothing for the ground. */
const [OUT_OF_RANGE_M, GUNS_M] = [1000, 3500];
const HELD_ON_ROAD = 0.9;
const BRUSH_M = 500;
const FROM_BASE_M = { usual: [4500, 15500], beside: [600, 3000] };
const STEP_S = 30;
const MOST_MEN = 8;
const [THREE, IN_FOUR] = [3, 4];

const middleOf = (units) => ({ x: units.reduce((sum, u) => sum + u.x, 0) / units.length,
  y: units.reduce((sum, u) => sum + u.y, 0) / units.length });

/** @returns {string[]} one line per broken rule. The arguments are those of `judge`. */
export function judgeTransport({ before, after }, order, result, { terrain, tables }) {
  if (order.genre !== 'transport') return [];
  const wrong = [], all = groups(after), { lift, byS, base, flights: told } = after.meta.generator.summary;
  const say = (rule, name = '', detail = '') => wrong.push(`${rule} ${name} ${detail}`.trim());
  const codes = new Set(result.refused.map(({ code }) => code)), byId = (id) => all.find((g) => g.id === id);
  const ours = (g) => g.side === order.side;
  const waiting = all.filter((g) => g.meta?.slot === 'pickup'), carried = carriages(after, tables);
  const sentences = sentencesOf(after, tables);
  const weapons = (g) => Math.max(0, ...g.units.map((u) => tables.threatWeights.units[u.type]?.rangeM ?? 0));
  const foes = all.filter((g) => !ours(g) && ['vehicle', 'ship'].includes(g.category) && !g.dead);

  // ---- who waits, and who takes them
  if (!waiting.length) say('T1 nobody waits');
  if (byS !== lift.byS || !(byS > 0)) say('T1 no hour');
  waiting.forEach((g) => {
    const takers = carried.filter(({ troops }) => troops.includes(g.id));
    if (takers.length !== 1) say('T2 not taken by one flight', g.name, takers.length);
    if (!ours(g) || g.lateActivation) say('T2 not there, or not ours', g.name);
    if (g.units.length > MOST_MEN) say('T2 too many men', g.name, g.units.length);
  });
  const mine = carried.filter(({ troops }) => troops.some((id) => waiting.some((g) => g.id === id)));
  const marks = mine.flatMap(({ flightId, from, to }) => [{ at: from, flightId, isPickup: true }, { at: to, flightId }]);
  const byPlayers = mine.filter(({ how }) => how === 'sentence');
  mine.forEach(({ flightId, troops, from, to, sentenceId, how }) => {
    const flight = byId(flightId), men = Math.max(...troops.map((id) => byId(id).units.length));
    const { cabin, roomKg } = tables.transports.aircraft[flight.units[0].type] ?? {};
    if (!cabin || !(roomKg >= men * MAN_KG)) say('T3 no room for them', flight.name, `${men} in ${roomKg} kg`);
    const units = list(get(indexOf(after.docs.mission.root).groups.get(flightId).table, 'units'));
    const left = Math.min(...units.map((unit) => massLeft(tables, unit)?.leftKg ?? Infinity));
    if (left < men * MAN_KG) say('T3 too heavy with them', flight.name, `${Math.round(left)} for ${men * MAN_KG}`);
    if ((how === 'ai') !== !flight.players) say('T3 not in the way of who flies', flight.name, how);
    if (how === 'ai') return judgeArrival({ flight, troops, to, byS, sentences }, say);
    const sentence = sentences.find(({ id }) => id === sentenceId), { values, made } = sentence,
      problems = problemsOf(after, sentence, null, tables);
    const { countedIn } = values, enough = countedIn ? troops.length : shareOf(troops.length);
    if (countedIn ? values.points || values.beforeS || values.failed : byPlayers.length > 1) say('T4 not told as a team', flight.name);
    if ((values.enough ?? troops.length) !== enough) say('T4 not the share that it should be', flight.name, values.enough);
    if (!countedIn && (values.beforeS !== byS || !values.late)) say('T4 another hour', flight.name, values.beforeS);
    if (values.manKg !== MAN_KG || !values.fromMark || !values.toMark || !values.boarding) say('T4 something unsaid', flight.name);
    if (made.groupIds.length !== troops.length) say('T4 somebody would not get off', flight.name);
    if (problems.length) say('T4 the sentence has a problem', flight.name, problems.map(({ code }) => code).join());
    if (troops.some((id) => distance(byId(id), from) > 250)) say('T4 they wait elsewhere', flight.name);
    made.groupIds.map(byId).forEach((g) => { if (distance(g, to) > 400) say('T4 they get off elsewhere', g.name); });
  });
  const team = sentences.filter(({ recipe }) => recipe === 'troopsTogether');
  const inTeam = byPlayers.reduce((sum, { troops }) => sum + troops.length, 0);
  if (team.length !== Number(byPlayers.length > 1)) say('T4 no sentence for the team, or for a flight alone', '', team.length);
  team.forEach(({ id, values }) => {
    if (values.groups !== inTeam || values.enough !== shareOf(inTeam))
      say('T4 not the share of the team', '', `${values.enough} ${values.groups}`);
    if (values.beforeS !== byS || !values.late || !values.failed || !values.text)
      say('T4 the team is told something else', '', values.beforeS);
    if (sentences.filter((one) => one.values.countedIn === id).length !== byPlayers.length) say('T4 somebody is not in the team');
  });
  const loads = mine.reduce((sum, { troops }) => sum + troops.length, 0);
  if (loads !== waiting.length) say('T2 more or fewer than those who wait', '', `${loads} ${waiting.length}`);

  // ---- the ground where they land
  const landing = all.filter((g) => !g.lateActivation && !['plane', 'helicopter'].includes(g.category))
    .flatMap((g) => g.units.map((u) => ({ u, g })));
  marks.forEach(({ at, flightId, isPickup }) => {
    const { name, units } = byId(flightId), heading = isPickup ? [at, lift.drop] : [lift.pickup, at],
      what = isPickup ? 'pick-up' : 'drop-off';
    const [dx, dy] = [heading[1].x - heading[0].x, heading[1].y - heading[0].y], far = Math.hypot(dx, dy) || 1;
    const places = units.map((_, i) => (i - (units.length - 1) / 2) * 60)
      .map((right) => ({ x: at.x - dy / far * right, y: at.y + dx / far * right }));
    const around = Array.from({ length: 12 }, (_, i) => i * Math.PI / 6);
    // the row is square to the way, give or take a few degrees: each place has its open ground all the same
    const open = (p, metres) => around.every((a) => terrain.ground({ x: p.x + metres * Math.cos(a), y: p.y + metres * Math.sin(a) })
      === 'free');
    if (!places.every((p) => terrain.ground(p) === 'free' && open(p, OPEN_M / 2) && open(p, OPEN_M * 0.8)))
      say(`T5 no open ground at the ${what}`, name);
    if (places.some((p) => terrain.roads.nearest(p, WIRES_M) || railM(terrain, p) < WIRES_M))
      say(`T5 a road or a railway at the ${what}`, name);
    if (terrain.slopeDeg(at) > MOST_SLOPE_DEG) say(`T5 a slope at the ${what}`, name, terrain.slopeDeg(at));
    landing.forEach(({ u, g }) => {
      const metres = Math.min(...places.map((p) => distance(p, u)));
      if (metres < (g.meta?.slot === 'pickup' ? MEN_OFF_M : OTHERS_OFF_M))
        say(`T5 somebody stands at the ${what}`, name, `${g.name} ${Math.round(metres)}`);
    });
    marks.filter((other) => other.flightId !== flightId && distance(other.at, at) < 300)
      .forEach((other) => say('T5 two flights on one mark', name, byId(other.flightId).name));

    // ---- nobody lands under fire, before the hour that they have
    foes.forEach((foe) => {
      const reachM = Math.max(weapons(foe), foe.route.length > 1 ? GUNS_M : 0),
        spreadM = Math.max(...foe.units.map((u) => distance(u, foe)));
      if (foe.route.length < 2) {
        const metres = Math.min(...foe.units.map((u) => distance(u, at)));
        if (metres < reachM + OUT_OF_RANGE_M) say(`T6 the ${what} is under fire`, name, `${foe.name} ${Math.round(metres)} for ${reachM}`);
        return;
      }
      const inTime = placesUntil(foe, byS, terrain).find((p) => distance(p, at) < reachM);
      if (inTime) say(`T6 the ${what} is under fire before the hour`, name,
        `${foe.name} ${Math.round(inTime.s / 60)} of ${Math.round(byS / 60)} ${Math.round(spreadM)}`);
    });
  });

  // ---- where they wait, seen from the base
  const metres = distance(base, lift.pickup), isShip = base.airfieldId < 0;
  const isAmong = ([least, most]) => metres >= least && metres <= most;
  // men that somebody holds where they are wait there, wherever the flights come from
  const isHeld = waiting.some(({ id }) => groups(before).some((g) => g.id === id));
  if (!isShip && !isHeld && !isAmong(FROM_BASE_M.usual) && !(order.difficulty === 'easy' && isAmong(FROM_BASE_M.beside)))
    say('T7 the pick-up is too near or too far', '', Math.round(metres));
  const holder = byId(after.meta.objective.group);
  if (!holder || !ours(holder) || distance(holder, lift.drop) > 1800) say('T7 nobody holds the drop-off');

  // ---- the flights: by the men, then to the place, in time, and home
  mine.forEach(({ flightId, from, to }) => {
    const flight = byId(flightId), { route, name } = flight, load = lift.loads.find(({ groupId }) => groupId === flightId);
    if (flight.meta?.source !== 'generated' || codes.has('ROUTE_KEPT')) return;
    const at = (place) => route.findIndex((p, i) => i > 0 && distance(p, place) < 750), [pick, drop] = [at(from), at(to)];
    if (pick !== 1 || drop <= pick || drop >= route.length - 1) { say('T8 does not go by them', name, `${pick} ${drop}`); return; }
    if (route.some((p) => ['IP', 'OBJ', 'TGT', 'PICK'].includes(p.name))) say('T8 told as an attack', name);
    if (distance(route[0], route.at(-1)) > 5000 && !isShip) say('T8 does not come home', name);
    const stop = route[pick + 1].etaS - route[pick].etaS,
      flies = distance(route[pick], route[pick + 1]) / 1000 / route[pick + 1].speedKmh * 3600;
    if (stop < flies + 100) say('T8 no time for them to climb aboard', name, `${Math.round(stop)} ${Math.round(flies)}`);
    const again = (load.trips - 1) * 2 * distance(from, to) / 1000 / route[drop].speedKmh * 3600;
    if (route[drop].etaS + again + 120 > byS)
      say('T8 the hour is too soon', name, `${Math.round(route[drop].etaS / 60)} and ${Math.round(again / 60)} for ${byS / 60}`);
    const homeS = route.at(-1).etaS,
      isSaid = ['TOO_FAR_FOR_SESSION', 'TOO_SHORT_TOGETHER', 'AI_HOME_LATE', 'OWN_HOUR'].some((code) => codes.has(code));
    // of a team, `judge_joint.js` and `judge_crews.js` say it, with what a large airfield adds to the engines
    const isAlone = !after.meta.generator.summary.package;
    if (isAlone && homeS > order.sessionMin * 60 + 90 && !isSaid) say('T8 home too late', name, Math.round(homeS / 60));
    if (load.trips * flight.units.length < load.groups) say('T8 not enough trips', name, `${load.trips} ${load.groups}`);
    // the point of the AI is short of the place where it lands, and from which it leaves
    const flown = flight.players ? route : route.map((p, i) => ({ ...p, ...(i === pick && { x: from.x, y: from.y }),
      ...(i === drop && { x: to.x, y: to.y }) }));
    const fire = foes.filter((foe) => foe.route.length < 2 && weapons(foe) > 0)
      .map((foe) => ({ foe, m: metresUnder(flown, foe, weapons(foe)) }))
      .filter(({ m }) => m > BRUSH_M);
    if (fire.length && !codes.has('WAY_UNDER_FIRE'))
      say('T9 goes through fire, unsaid', name, fire.map(({ foe, m }) => `${foe.name} ${Math.round(m)}`).join());
  });
  // nobody attacks the troops that the men are taken to
  all.filter((g) => ours(g) && ['plane', 'helicopter'].includes(g.category)).forEach((g) => g.route.forEach((_, i) => {
    tasksAt(after, g.id, i).forEach(({ task, params }) => {
      const target = ['attackGroup', 'engageGroup'].includes(task) && byId(params.targetId);
      if (target && ours(target)) say('T9 attacks our own', g.name, target.name);
      if (task === 'bombPoint' && all.some((one) => ours(one) && distance(one, params.pos) < 1000)) say('T9 bombs our own', g.name);
    });
  }));
  if (order.difficulty === 'hard' && !all.some((g) => g.meta?.slot === 'late')
    && !result.refused.some(({ role }) => role === 'late') && !lift.noLate)
    say('T9 no patrol after the hour, unsaid');
  if (told.length < mine.length) say('T9 a flight that nobody tells');
  return wrong;
}

/** Where the head and the tail of a column are until an hour, by the road, at what DCS holds of its pace. */
function placesUntil(g, untilS, terrain) {
  const places = [];
  let s = 0;
  for (let i = 1; i < g.route.length && s < untilS; i++) {
    const [a, b] = [g.route[i - 1], g.route[i]], points = terrain.roads.path(a, b)?.points ?? [a, b],
      perS = b.speedKmh / 3.6 * HELD_ON_ROAD;
    for (let k = 1; k < points.length && s < untilS; k++) {
      const [p, q] = [points[k - 1], points[k]], far = distance(p, q), takesS = far / perS, steps = Math.max(1, Math.ceil(takesS / STEP_S));
      for (let n = 0; n < steps && s + takesS * n / steps < untilS; n++)
        places.push({ x: p.x + (q.x - p.x) * n / steps, y: p.y + (q.y - p.y) * n / steps, s: s + takesS * n / steps });
      s += takesS;
    }
  }
  return places;
}

/** How much of a route is within reach of a group, in metres. */
function metresUnder(route, foe, rangeM) {
  const middle = middleOf(foe.units);
  return route.slice(1).reduce((sum, to, i) => {
    const from = route[i], far = distance(from, to), steps = Math.max(1, Math.ceil(far / 100));
    return sum + Array.from({ length: steps }, (_, k) => k / steps).filter((k) => (
      distance({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }, middle) < rangeM)).length * far / steps;
  }, 0);
}
