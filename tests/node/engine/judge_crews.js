/**
 * What each flight of a team is told, carries and is said to do, on top of `judge_joint.js`: the rules that a review of the joint missions
 * played on its own. Nothing here is borrowed from the generator, nor from the lists that it chooses its tasks with.
 */
import { loadoutsOf } from '../../../src/core/loadouts.js';
import { get, keys } from '../../../src/core/lua.js';
import { groups, tasksAt } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { WAY } from './judge.js';
import { wayOf } from './judge_joint.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const heading = (a, b) => (Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + 360) % 360;
const between = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
/** What sees with its eyes, whatever range of detection our tables give it, and guns that a radar aims all the same. */
const [BY_EYE, RADAR_GUNS] = [/Chaparral|Avenger|Linebacker|Strela|[Ss]tinger|Igla|manpad/, /Shilka|Gepard|SON_9|Phalanx/];
/** The tasks of DCS that allow each thing that the AI is told to do: its editor takes away the others. */
const ALLOWED = {
  attackGroup: ['CAS', 'SEAD', 'Antiship Strike', 'AFAC', 'Intercept'],
  bombPoint: ['Ground Attack', 'Pinpoint Strike', 'Runway Attack', 'AFAC'],
  engageGroup: ['CAS', 'SEAD', 'Antiship Strike', 'CAP', 'Fighter Sweep', 'AFAC'], escort: ['Escort', 'SEAD'],
};
const ARMED_FOR = { strike: ['strike', 'cas'], support: ['strike', 'cas'], sead: ['sead'], cap: ['cap'], escort: ['cap'] };
/** Two flights are one inside the other when they are this close for that long. */
const INSIDE = { metres: 100, heightM: 100, seconds: 120 };
const [BEHIND_DEG, FAR_M] = [95, 45000];
const LATE_MIN = 2;

/** @returns {string[]} one line per broken rule. The arguments are those of `judge`. */
export function judgeCrews({ after }, order, result, { terrain, tables }) {
  const { package: team, objective, success } = after.meta.generator.summary;
  if (!team) return [];
  const wrong = [];
  const say = (rule, name = '', detail = '') => wrong.push(`${rule} ${name} ${detail}`.trim());
  const all = groups(after);
  const told = (code, type) => result.refused.some((r) => r.code === code && (type === undefined || r.params?.type === type));
  const toldOf = (code, name) => result.refused.some((r) => r.code === code && r.params?.name === name);
  const members = team.flights.map((f) => ({ ...f, group: all.find((g) => g.name === f.name) })).filter((m) => m.group).map((m) => {
    const kmh = WAY[m.group.category].kmh(tables.threatWeights.aircraft[m.type].cruiseKmh);
    return { ...m, kmh, way: wayOf(m.group, m, kmh, terrain) };
  });
  const site = all.find((g) => g.id === success.groupId);
  const context = { after, order, all, members, team, objective, site, told, toldOf, tables, say };
  const isKept = (m) => result.refused.some((r) => r.code === 'ROUTE_KEPT' && r.params.groupId === m.group.id);
  const looks = [checkCargo, checkDeeds, checkSky, checkHunt, checkHome, checkFuel];
  members.filter((m) => !isKept(m)).forEach((m) => looks.forEach((look) => look(m, context)));
  checkInside(context);
  result.refused.filter((r) => r.code === 'ROLE_NOT_POSSIBLE').forEach(({ params }) => {
    const kept = members.filter((m) => m.type === params.type && m.role === params.wanted).length;
    const asked = order.players.flights.filter((f) => f.type === params.type && f.role === params.wanted).length;
    if (kept && kept === asked) say('K8 told that it has another role', params.type);
  });
  members.filter((m) => m.group.category === 'helicopter' && told('ESCORT_AS_CAP', m.type))
    .forEach((m) => say('K8 told that it is a plane', m.name));
  const mhz = members.map((m) => m.group.frequencyMhz);
  const areOurs = members.every((m) => m.group.meta?.source === 'generated');
  if (new Set(mhz).size < mhz.length && areOurs) say('K9 the same frequency', '', mhz.join());
  return wrong;
}

/** The weapons are those of the role, and of the year, or the maker is told. */
function checkCargo({ name, type, role, group }, { after, order, told, tables, say }) {
  if (group.meta?.source !== 'generated' || group.meta.touched) return;
  // who takes men somewhere goes without weapons: what he weighs is for `judge_transport.js`
  if (role === 'transport') return;
  const known = loadoutsOf(tables, type);
  if (!known.length) { if (!told('UNARMED', type)) say('K7 nothing to fight with', name); return; }
  const { table } = indexOf(after.docs.mission.root).groups.get(group.id);
  const pylons = get(table, 'units', 1, 'payload', 'pylons');
  const carried = keys(pylons).map((n) => `${n} ${get(pylons, n, 'CLSID')}`).toSorted().join();
  const same = known.filter((one) => Object.entries(one.pylons).map(([n, clsid]) => `${n} ${clsid}`).toSorted().join() === carried);
  const year = Number(order.date.slice(0, 4));
  const isFit = same.some(({ roles }) => roles.some((r) => ARMED_FOR[role].includes(r)));
  // one that found nothing to strike beside the way of the men keeps what it has, and waits: it is told
  const isIdle = order.genre === 'transport' && role === 'cap' && told('NOTHING_TO_OPEN', type);
  if (!isFit && !isIdle) say('K7 weapons of another role', name, `${type} ${role} ${year}`);
  const isSaid = told('WEAPONS_TOO_RECENT', type) || told('AIRCRAFT_TOO_RECENT', type);
  if (!same.some(({ from }) => from <= year) && !isSaid) say('K7 too recent', name);
}

const drives = ({ route }) => route.length > 1 && route.some((p) => distance(p, route[0]) > 500);

function checkDeeds({ name, type, role, crew, atS, targetId, group }, { after, site, all, told, say }) {
  if (crew !== 'ai') return;
  const deeds = group.route.flatMap((_, i) => tasksAt(after, group.id, i)).filter(({ task, enabled }) => task && enabled);
  const isRotorEscort = group.category === 'helicopter' && group.task === 'Escort';
  deeds.filter(({ task }) => ALLOWED[task] && !ALLOWED[task].includes(group.task) && !isRotorEscort)
    .forEach(({ task }) => say('K5 DCS takes it away', name, `${task} ${group.task}`));
  const strikes = ['strike', 'support'].includes(role) || (atS !== undefined && role !== 'transport');
  const aim = targetId === undefined ? site : all.find((g) => g.id === targetId);
  const bombs = deeds.find(({ task }) => task === 'bombPoint'), attacks = deeds.find(({ task }) => task === 'attackGroup');
  if (strikes && !bombs && !attacks && !told('UNARMED', type) && !told('AI_CANNOT_STRIKE', type) && !told('AI_CANNOT_ATTACK', type)) {
    say('K4 nothing to attack', name, group.task);
  }
  if (bombs && aim && drives(aim)) say('K4 bombs an empty road', name);
  if (bombs && aim?.category === 'vehicle' && ALLOWED.attackGroup.includes(group.task)) say('K4 bombs a place, and there is a group', name);
  if (attacks && attacks.params.targetId !== aim?.id) say('K4 attacks another one', name);
}

/** Between the objective and the enemy, or it is said; and it is not said for nothing. */
function checkSky({ name, type, role, atS, onStationS, group, way, forId }, { objective: its, all, members, team, told, say }) {
  if (role !== 'cap' || atS !== undefined || group.category !== 'plane') return;
  const i = way.at.findIndex((s) => Math.abs(s - onStationS) < 61);
  if (i < 1 || !group.route[i + 1] || told('NO_FREE_SKY', type)) return;
  const [a, b] = [group.route[i], group.route[i + 1]], middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const home = members.find((m) => m.atS === team.atS)?.group.route[0];
  if (!home) return;
  // one that is there for a flight is between the enemy and what that one goes for
  const served = forId === undefined ? undefined : members.find((m) => m.group.id === forId);
  const over = served?.group.route.find((p) => ['OBJ', 'TGT'].includes(p.name));
  const objective = over ?? all.find(({ id }) => id === served?.targetId) ?? its;
  const deg = between(heading(objective, middle), heading(home, objective)), metres = distance(objective, middle);
  if (deg > BEHIND_DEG && !told('SKY_BEHIND', type)) say('K3 behind the helicopters', name, `${Math.round(deg)} ${Math.round(metres)}`);
  if (metres > FAR_M && !told('SKY_BEHIND', type) && !told('SKY_FURTHER', type)) say('K3 far', name, Math.round(metres));
}

/** Never what sees with its eyes; never a gun, as long as missiles that a radar guides cover the objective or somebody's way. */
function checkHunt({ name, type, role, atS, targetId, group, forId }, { all, order, site, members, objective, told, tables, say }) {
  if (role !== 'sead' || atS !== undefined) return;
  const { units } = tables.threatWeights;
  const radarOf = (g) => Math.max(...g.units.map((u) => (!units[u.type]?.radarM || BY_EYE.test(u.type) ? 0
    : RADAR_GUNS.test(u.type) ? 1 : tables.vehicles.types[u.type]?.family === 'aaa' ? 0 : 2)));
  const hunted = targetId === undefined ? site : all.find((g) => g.id === targetId);
  const rank = told('NO_RADAR_TO_HUNT', type) || !hunted ? 0 : radarOf(hunted);
  if (!rank && !told('NO_RADAR_TO_HUNT', type)) say('K2 hunts what has no radar', name, hunted?.units.map((u) => u.type).join());
  if (rank === 2 || members.filter((m) => m.role === 'sead').length > 1) return;
  // one that serves a flight whose author sends it elsewhere hunts what threatens that one, and not what stands at the objective
  const served = members.find((m) => m.group.id === forId), isElsewhere = Boolean(served) && served.atS === undefined
    && (served.group.meta.touched || served.group.meta.locked);
  const main = isElsewhere ? [served] : members.filter((m) => m.atS !== undefined && m.targetId === undefined);
  const isWithin = (g, metres) => (!isElsewhere && distance(g, objective) < metres)
    || main.some((m) => m.way.places.some((p) => distance(p, g) < metres));
  const left = all.find((g) => g.side !== order.side && g.category === 'vehicle' && g !== group && !drives(g) && radarOf(g) === 2
    && isWithin(g, Math.max(...g.units.map((u) => units[u.type]?.rangeM ?? 0)) - 300));
  if (left) say('K2 leaves the radar', name, left.name);
}

function checkHome({ name, type, crew, untilS, way }, { order, told, toldOf, say }) {
  if (crew !== 'ai') return;
  const lateMin = Math.max(way.at.at(-1), untilS) / 60 - order.sessionMin;
  const isSaid = told('AI_HOME_LATE', type) || toldOf('OWN_HOUR', name);
  if (lateMin > LATE_MIN && !isSaid) say('K6 the AI is home late, unsaid', name, Math.round(lateMin));
}

/** Everything flown between the wheels up and the wheels down, against what the type carries. */
function checkFuel({ name, type, kmh, takeOffS, way }, { told, tables, say }) {
  const flownKm = (way.at.at(-1) - takeOffS) / 3600 * kmh, { rangeKm } = tables.threatWeights.aircraft[type];
  if (flownKm > rangeKm * 1.05 && !told('BEYOND_FUEL', type)) say('K10 beyond its fuel, unsaid', name, `${Math.round(flownKm)} ${rangeKm}`);
  if (flownKm < rangeKm * 0.7 && told('BEYOND_FUEL', type)) say('K10 told for nothing', name, `${Math.round(flownKm)} ${rangeKm}`);
}

/** Where a flight is at a second, between two of the places that `wayOf` gives. */
function placeAt(places, s) {
  const i = places.findIndex((p, k) => p.s <= s && places[k + 1]?.s > s);
  if (i < 0) return null;
  const [p, q] = [places[i], places[i + 1]], share = (s - p.s) / (q.s - p.s);
  return { x: p.x + (q.x - p.x) * share, y: p.y + (q.y - p.y) * share, heightM: p.heightM + (q.heightM - p.heightM) * share };
}

/** Players who fly side by side keep their distances themselves; the AI does not see who is there. */
function checkInside({ members, say }) {
  members.forEach((a, i) => members.slice(i + 1).forEach((b) => {
    if (a.group.category !== b.group.category || (a.crew !== 'ai' && b.crew !== 'ai')) return;
    const isInside = (p, q) => Boolean(q) && distance(p, q) < INSIDE.metres && Math.abs(p.heightM - q.heightM) < INSIDE.heightM;
    const close = a.way.places.slice(2).filter((p) => isInside(p, placeAt(b.way.places, p.s)));
    if (close.length > 1 && close.at(-1).s - close[0].s > INSIDE.seconds) say('K1 one inside the other', a.name, b.name);
  }));
}
