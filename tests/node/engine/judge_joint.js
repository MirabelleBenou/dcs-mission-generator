/**
 * What a mission of several parts must be, on top of `judge.js` and `judge_genres.js`: everyone in his place at his hour. The hours are
 * worked out again from the places and the paces, with nothing borrowed from the generator; what it told is then compared with them.
 */
import { groups, tasksAt } from '../../../src/core/views.js';
import { teamOf } from '../../../src/core/team.js';
import { WAY, startMinAt, startMinOf } from './judge.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const MIN = 60;
/** What the timeline may be wrong by. */
const DOUBT_S = 60;
/** How close a plane is to the helicopters, and to its own target, where the hour of the attack keeps them apart. */
const [NEAR_M, NEAR_S, NEAR_BASE_M, NEAR_TARGET_M, ATTACK_S] = [2000, 5 * MIN, 10000, 5000, 2.5 * MIN];
/** A plane that attacks comes down on its target: from there on, its height does not count. How fast one climbs after take-off, and what
 * height keeps a plane that only passes away from helicopters. */
const [DIVES_WITHIN_M, CLIMBS, ABOVE_M] = [25000, 0.25, 1500];
/** An AI whose engines somebody chose to have running leaves this soon. */
const AI_IS_HOT_MIN = { helicopter: { parkingHot: 1, groundHot: 1, runway: 1 }, plane: { parkingHot: 3, groundHot: 3, runway: 1 } };
const COVER = new Set(['cap', 'escort']);
const HOLDS = new Set(['cap', 'sead']);
const FIGHTERS_AROUND_MIN = 10;

/** The mark where men get off, in both languages, with its number from the second one on. */
const DROPS = /^(DÉPOSE|DROP-OFF)( \d+)?$/;

/** @returns {string[]} one line per broken rule. The arguments are those of `judge`; a mission without a team keeps all of them. */
export function judgeJoint({ before, after }, order, result, { terrain, tables }) {
  const wrong = [];
  const say = (rule, name = '', detail = '') => wrong.push(`${rule} ${name} ${detail}`.trim().replace(/ +/g, ' '));
  const { package: team, refused } = after.meta.generator.summary.package
    ? { ...after.meta.generator.summary, refused: result.refused } : { refused: result.refused };
  const isAsked = order.players.flights.some((f) => f.role || f.crew === 'ai');
  if (!team) {
    if (isAsked && !refused.some((r) => ['NOBODY_TO_COVER', 'NO_STAND', 'ROUTE_KEPT'].includes(r.code))) say('J1 no team');
    return wrong;
  }
  const all = groups(after);
  const told = new Set(refused.map((r) => r.code));
  const kmhOf = (type, category) => WAY[category].kmh(tables.threatWeights.aircraft[type].cruiseKmh);
  const members = team.flights.map((f) => {
    const group = all.find((g) => g.name === f.name);
    const kmh = group && kmhOf(f.type, group.category);
    return { ...f, group, kmh, way: group && wayOf(group, f, kmh, terrain) };
  });
  if (members.some((m) => !m.group)) { say('J1 a flight that is not there'); return wrong; }
  // the column to stop is met where the objective is, with all that comes with it
  const { objective } = after.meta.generator.summary;
  const site = all.find((g) => g.id === after.meta.objective?.group)?.meta?.site;
  const isMet = (g) => g.meta?.slot === 'objective' && g.meta.site === site && g.route.length > 1;
  const metAt = (g) => (isMet(g) ? { ...g, x: objective.x, y: objective.y } : g);
  const enemies = all.filter((g) => g.side !== order.side && ['vehicle', 'static'].includes(g.category)).map(metAt);
  const rangeOf = (g) => Math.max(0, ...g.units.map((u) => tables.threatWeights.units[u.type]?.rangeM ?? 0));
  const circles = enemies.filter((g) => rangeOf(g) > 3000).map((g) => ({ x: g.x, y: g.y, reachM: rangeOf(g) }));
  // what a large airfield adds to the engines of one of them puts everybody back, and the session was shared out without it
  const taxiMin = Math.max(0, ...members.map(({ group }) => startMinAt(group, { after, terrain }) - startMinOf(group)));
  const context = { taxiMin, before, after, order, team, members, all, circles, told, tables, terrain, say };

  // the route of its author is as it was: only the hours that are told of it are ours
  const isKept = (m) => refused.some((r) => r.code === 'ROUTE_KEPT' && r.params.groupId === m.group.id);
  const drawn = members.filter((m) => !isKept(m));
  members.filter(isKept).forEach((m) => checkKept(m, context));
  drawn.forEach((m) => { checkClock(m, context); checkPlace(m, context); checkTasks(m, context); });
  if (drawn.length === members.length) {
    checkOrder(context);
    checkApart(context);
  }
  checkFighters(context);
  const seen = teamOf(after, all);
  if (members.length > 1 && seen?.members.length !== members.length) say('J15 not all of them on the timeline', '', seen?.members.length);
  if (seen?.members.some((m) => m.isOld)) say('J15 old at once', seen.members.find((m) => m.isOld).group.name);
  const asked = order.players.flights.filter((f) => f.groupId === undefined).length;
  const lost = refused.filter((r) => ['NO_STAND', 'NOT_FLYABLE', 'NOT_FOUND', 'ENEMY_BASE', 'SUPPORT_GONE'].includes(r.code)
    || (r.code === 'FLIGHT_WITHOUT' && r.params.what === 'flight')).length;
  if (members.filter((m) => m.group.meta?.source === 'generated').length < asked - lost) say('J1 a flight is missing');
  return wrong;
}

/** Its hours, from the one that its first waypoint is locked at: { x, y, heightM, s } at every kilometre, and the hour at each point. */
export function wayOf({ route, units, category }, { role, lateS = 0 }, kmh, terrain) {
  const [start, first] = route;
  const fieldM = terrain.altitudeM?.(start) ?? 0;
  /** A plane climbs from its airfield, and comes down to it; a helicopter follows the ground. */
  const heightAt = (p, from, share) => {
    const here = { x: from.x + (p.x - from.x) * share, y: from.y + (p.y - from.y) * share };
    if (p.altRef === 'AGL' || from.altRef === 'AGL') return (terrain.altitudeM?.(here) ?? 0) + first.altM;
    return fieldM + Math.min(first.altM - fieldM, distance(here, start) * CLIMBS);
  };
  // an escort flies at the pace of the others between its first point and its last but one, and a plane climbs at three quarters of its own
  const isClimb = (i) => category === 'plane' && route[i].speedKmh >= 0.74 * kmh && route[i].speedKmh < kmh;
  const metresPerS = (i) => ((role === 'escort' && i > 1 && i < route.length - 1) || isClimb(i) ? route[i].speedKmh : kmh) / 3.6;
  // a route without hours is counted from its start, and the engines are not in it
  const fromS = first.etaS + lateS;
  const at = [fromS - distance(start, first) / metresPerS(1), fromS];
  for (let i = 2; i < route.length; i++) {
    const s = at[i - 1] + distance(route[i - 1], route[i]) / metresPerS(i);
    at.push(route[i].timeLocked ? route[i].etaS : s);
  }
  const places = route.slice(1).flatMap((p, i) => {
    const from = route[i];
    const count = Math.max(1, Math.ceil(distance(p, from) / 1000)), took = at[i + 1] - at[i];
    // who takes men somewhere stays on the ground with them, then flies at his pace
    const stays = role === 'transport' ? Math.max(0, took - distance(p, from) / metresPerS(i + 1)) : 0;
    return Array.from({ length: count }, (_, k) => ({ x: from.x + (p.x - from.x) * k / count, y: from.y + (p.y - from.y) * k / count,
      heightM: heightAt(p, from, k / count), s: at[i] + stays + (took - stays) * k / count }));
  });
  return { at, places, count: units.length };
}

const isNear = (a, b) => Math.abs(a - b) <= DOUBT_S;

function checkKept({ name, group, atS, startS, takeOffS, onStationS, untilS, lateS = 0 }, { before, after, say }) {
  const was = groups(before).find((g) => g.id === group.id);
  if (JSON.stringify(was?.route) !== JSON.stringify(group.route)) say('J16 the route of its author was changed', name);
  if (!group.route.some((p) => isNear(p.etaS + lateS, onStationS))) say('J16 told at another hour than its own', name, onStationS);
  if (startS > takeOffS || takeOffS > onStationS || onStationS > untilS) say('J16 hours out of order', name);
  const { objective } = after.meta.generator.summary;
  const over = group.route.slice(1).filter((p) => distance(p, objective) < 3000);
  if (atS !== undefined && !over.some((p) => isNear(p.etaS + lateS, atS))) say('J16 told over the objective, and it is not', name);
}

/** The point where a flight is at an hour, or -1: the nearest to it, for one before may be a few seconds away. */
function stationOf({ at }, hour) {
  const [best] = at.map((s, i) => ({ i, away: Math.abs(s - hour) })).slice(1).sort((a, b) => a.away - b.away);
  return best.away <= DOUBT_S ? best.i : -1;
}

function checkClock(member, { team, after, order, told, say, terrain, taxiMin }) {
  const { name, role, crew, atS, targetId, startS, takeOffS, onStationS, untilS, group, way, kmh } = member;
  const { route, category } = group;
  const { overMin } = WAY[category], startMin = (crew === 'ai' && AI_IS_HOT_MIN[category][route[0].type])
    || startMinAt(group, { after, terrain });
  if (startS < 0 || startS > takeOffS || takeOffS > onStationS || onStationS > untilS) say('J2 hours out of order', name);
  if (takeOffS - startS < startMin * MIN - 1) say('J2 no time to start', name, takeOffS - startS);
  // the AI leaves as soon as it has started: with an hour that somebody gave, that may be long before it has to
  const leavesAtOnce = crew === 'ai' && isNear(route[0].etaS + startMin * MIN, takeOffS) && way.at[0] >= takeOffS;
  if (!isNear(way.at[0], takeOffS) && !leavesAtOnce) say('J2 take-off', name, `${Math.round(way.at[0])} told ${takeOffS}`);
  // who takes men somewhere is over his place where they get off: that point has the name of their mark
  const overName = role === 'transport' ? route.find((p) => DROPS.test(p.name))?.name : targetId === undefined ? 'OBJ' : 'TGT';
  const over = route.findIndex((p) => ['OBJ', 'TGT', overName].includes(p.name));
  // the racetrack is between the point of the hour and the next one, the last before the way home
  const station = stationOf(way, onStationS);
  if (over < 0 && station < 0) { say('J2 nowhere at its hour', name); return; }
  const compared = (i, s) => `${Math.round(way.at[i])} told ${s}`;
  if (over >= 0 && !isNear(way.at[over], atS ?? onStationS)) say('J2 over its place', name, compared(over, onStationS));
  if (over >= 0 && !isNear(way.at[over + 1], untilS)) say('J2 away', name, compared(over + 1, untilS));
  if (atS !== undefined && route[over]?.name !== overName) say('J2 not over what it goes for', name);
  if (atS === undefined && route.some((p) => p.name === 'OBJ')) say('J2 over the objective and not told', name);
  const attacks = route.some((p) => ['IP', 'OBJ'].includes(p.name));
  if (role !== 'strike' && role !== 'support' && atS === undefined && attacks) say('J9 attacks', name);
  if (HOLDS.has(role) && atS === undefined) {
    const orbit = tasksAt(after, group.id, station).find((t) => t.task === 'orbit');
    if (!orbit || orbit.until?.atS !== untilS) say('J2 no racetrack until its hour', name);
    if (way.at[station + 1] < untilS && !member.lateS) say('J2 leaves before its hour', name);
  }
  if (crew === 'ai' && Math.abs(group.startS - startS) > 1) say('J2 the AI starts at another hour', name, group.startS);
  // the stops of who takes men somewhere are in his route already
  const homeS = way.at.at(-1) + (atS === team.atS && role !== 'transport' ? overMin * MIN : 0);
  const isLate = homeS > (order.sessionMin + taxiMin) * MIN + 2 * DOUBT_S;
  const isSaid = told.has('TOO_SHORT_TOGETHER') || told.has('TOO_FAR_FOR_SESSION') || (told.has('OWN_HOUR') && member.lateS > 0);
  if (crew === 'players' && isLate && !isSaid) say('J10 home too late', name, Math.round(homeS / MIN));
  if (crew === 'players' && kmh < 50) say('J2 no pace', name);
}

function checkPlace({ name, role, atS, onStationS, group, way, targetId, forId },
  { after, all, circles, told, terrain, tables, order, say }) {
  const { route } = group;
  if (route.some((p) => terrain.ground(p) === 'outside')) say('J3 off the map', name);
  // a deck is no airfield: whether it takes this type is for the checks of the mission
  if (group.category === 'plane' && !Number.isInteger(route[0].padUnitId)) {
    const field = terrain.airfields.reduce((a, b) => (distance(b, route[0]) < distance(a, route[0]) ? b : a));
    if (!field.runways.length) say('J13 no runway for a plane', name, field.name);
  }
  if (!HOLDS.has(role) || atS !== undefined) return;
  const [a, b] = [0, 1].map((k) => route[stationOf(way, onStationS) + k]);
  if (!a || !b || a === route[0]) return; // nowhere at its hour: that is said already
  const track = Array.from({ length: 21 }, (_, k) => ({ x: a.x + (b.x - a.x) * k / 20, y: a.y + (b.y - a.y) * k / 20 }));
  const inside = circles.find((c) => track.some((p) => distance(p, c) < c.reachM));
  if (inside && !told.has('NO_FREE_SKY')) say(`J6 ${role} in range`, name, Math.round(distance(a, inside)));
  const { objective } = after.meta.generator.summary;
  const middle = track[10];
  // one that is there for a flight is near what that one goes for: `judge_support.js`
  const isForAll = role === 'cap' && forId === undefined && !told.has('NO_FREE_SKY');
  if (isForAll && distance(middle, objective) > 75000) say('J6 too far to cover', name);
  const [least, most] = group.category === 'plane' ? [29000, 51000] : [7000, 13000];
  if (role === 'cap' && (distance(a, b) < least || distance(a, b) > most) && !told.has('NO_FREE_SKY')) say('J6 length', name);
  if (role !== 'sead') return;
  const hunted = all.find((g) => g.id === (targetId ?? after.meta.objective?.group));
  const hasRadar = hunted?.units.some((u) => tables.threatWeights.units[u.type]?.radarM);
  if (targetId !== undefined && (!hunted || hunted.side === order.side)) say('J7 hunts nobody', name);
  if (!hasRadar && !told.has('NO_RADAR_TO_HUNT')) say('J7 no radar', name);
}

/** What the AI is told once there; the players read it in their briefing. */
function checkTasks({ name, role, crew, atS, group }, { after, told, say }) {
  if (crew !== 'ai') return;
  const tasks = group.route.flatMap((_, i) => tasksAt(after, group.id, i).map((t) => t.task));
  // helicopters have no task of air cover in DCS: they go as an escort, and keep their racetrack
  const covers = group.task === 'CAP' ? ['cap', 'orbit'] : ['orbit'];
  const wanted = role === 'transport' ? ['pickUp', 'dropOff'] : atS === undefined && role === 'sead' ? ['engageGroup'] :
    role === 'cap' ? covers : role === 'escort' ? ['escort']
    : ['attackGroup', 'bombPoint'];
  const isEnough = ['cap', 'transport'].includes(role) ? wanted.every((t) => tasks.includes(t)) : wanted.some((t) => tasks.includes(t));
  const excuses = ['AI_CANNOT_STRIKE', 'AI_CANNOT_ATTACK', 'UNARMED', 'NO_RADAR_TO_HUNT'];
  if (!isEnough && !excuses.some((code) => told.has(code))) say('J12 the AI has nothing to do', name, tasks.join());
}

/** The hunters, then the attack, then the helicopters; and somebody in the sky all the while. */
function checkOrder({ team: { atS: H }, members, told, say }) {
  if (!members.some((m) => m.atS === H)) {
    if (!told.has('NOBODY_TO_COVER')) say('J4 nobody at H');
    return;
  }
  // the flights of the AI over the objective come a minute after one another: never the same way at the same second
  const kind = members.find((m) => m.atS === H).group.category;
  const main = members.filter((m) => m.atS >= H && m.group.category === kind);
  const hours = main.filter((m) => m.crew === 'ai').map((m) => m.atS);
  if (new Set(hours).size < hours.length || Math.max(...hours, H) > H + main.length * MIN) say('J4 over the objective', '', hours.join());
  const hasRotors = main.some((m) => m.group.category === 'helicopter');
  // who serves a flight that somebody holds goes by its hour: `judge_support.js` looks at that
  const isOfAnother = ({ forId }) => members.some(({ group: { id, meta } }) => id === forId && (meta.touched || meta.locked));
  // nobody waits for a flight whose own hour the session does not hold
  members.filter((m) => !main.includes(m) && !m.lateS && !isOfAnother(m)).forEach(({ name, role, onStationS, untilS, group }) => {
    const [from, until] = [(H - onStationS) / MIN, (untilS - H) / MIN];
    if (role === 'sead' && (from < 7.9 || until < 4.9 || until > 10.1)) say('J4 sead', name, `${from.toFixed(1)} ${until.toFixed(1)}`);
    if (role === 'cap' && (from < 7.9 || until < 4.9 || until > 20.1)) say('J4 cap', name, `${from.toFixed(1)} ${until.toFixed(1)}`);
    if (['strike', 'support'].includes(role) && hasRotors && (from < 3.9 || from > 6.1)) say('J4 attack', name, from.toFixed(1));
    const isWithHisOwn = members.some((m) => m.role !== 'cap' && m.role !== 'escort' && m.group.category === group.category);
    if (role === 'escort' && !isWithHisOwn) say('J4 escorts nobody of its pace', name);
  });
}

/** No plane passes within 2 km of a helicopter, nor of where one was or will be five minutes from there. */
function checkApart({ members, say }) {
  const rotors = members.filter((m) => m.group.category === 'helicopter' && m.atS !== undefined);
  rotors.forEach((rotor) => members.filter((m) => m.group.category === 'plane').forEach((plane) => {
    const awayFrom = (m, p) => distance(m.group.route[0], p) > NEAR_BASE_M;
    const target = plane.group.route.find((p) => ['OBJ', 'TGT'].includes(p.name));
    const isDiving = (p) => target && distance(p, target) < DIVES_WITHIN_M;
    const apartS = (p) => (target && distance(p, target) < NEAR_TARGET_M ? ATTACK_S : NEAR_S);
    const close = plane.way.places.filter((p) => awayFrom(plane, p) && awayFrom(rotor, p)).find((p) => rotor.way.places.some((q) => (
      Math.abs(p.s - q.s) < apartS(p) && distance(p, q) < NEAR_M && (isDiving(p) || p.heightM - q.heightM < ABOVE_M))));
    if (close) say('J5 passes close to the helicopters', plane.name, `${rotor.name} ${Math.round(close.s / MIN)}`);
  }));
}

/**
 * Whoever keeps the sky meets somebody when the order asks for fighters, and nobody when it does not. Those that the user kept from an
 * earlier draw have their number and their hours.
 */
function checkFighters({ before, all, order, team: { atS: H }, members, told, say }) {
  const cover = members.filter((m) => COVER.has(m.role)).reduce((sum, m) => sum + m.count, 0);
  const foes = all.filter((g) => g.meta?.role === 'fighters');
  const count = foes.reduce((sum, g) => sum + g.units.length, 0);
  if (count && !order.extras.fighters && foes.some((g) => g.meta.source === 'generated')) say('J11 somebody comes unasked', '', count);
  if (!cover) return;
  // in a mission of transport, who finds nothing to strike keeps the sky in the end: the enemy had no fighters left for him, and it is said
  const isSpent = order.genre === 'transport' && told.has('BUDGET_SPENT');
  if (!count && order.extras.fighters && !told.has('NO_PLACE') && !told.has('NOT_IN_SERVICE') && !isSpent) say('J11 nobody comes');
  if (foes.some((g) => groups(before).some(({ id }) => id === g.id))) return;
  if (order.difficulty !== 'hard' && count > cover) say('J11 more than one for one', '', `${count} ${cover}`);
  foes.filter((g) => g.meta.source === 'generated').forEach((g) => {
    // from its station on, it goes back and forth between two places
    const isStation = (i) => g.route[i + 2] && distance(g.route[i], g.route[i + 2]) < 1;
    const first = g.route.findIndex((_, i) => i > 0 && isStation(i));
    const last = g.route.findLastIndex((_, i) => i > 1 && isStation(i - 2));
    const [from, until] = [first, last].map((i) => (g.route[i].etaS - H) / MIN);
    if (from < -FIGHTERS_AROUND_MIN - 1 || from > 0) say('J11 not when it matters', g.name, from.toFixed(1));
    if (until < FIGHTERS_AROUND_MIN - 1 || until > FIGHTERS_AROUND_MIN + 6) say('J11 stays', g.name, until.toFixed(1));
  });
}
