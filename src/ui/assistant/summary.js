/**
 * The mission as a model reads it: short, in plain JSON, every thing with the number that an operation takes and the place where it is.
 * What the mission holds was written by somebody, maybe a stranger: it goes out as data, and says so. No DOM.
 */
import { rangeOf } from '../../core/budget.js';
import { check } from '../../core/checks.js';
import { distance } from '../../core/geo.js';
import { hasGround } from '../../core/ground.js';
import { limitOf } from '../../core/lift-hour.js';
import { heldGroups } from '../../core/locks.js';
import { runOperation } from '../../core/ops/registry.js';
import { roleOf } from '../../core/tasks.js';
import { briefing, clock, groupOfUnit, groups, weather } from '../../core/views.js';
import { lastForm } from '../panels/asked.js';
import { isLife } from '../../core/life.js';
import { driveOf } from '../../engine/drive.js';
import { kindOfSlot } from '../../engine/names.js';
import { objectiveOf } from '../titles.js';
import { hourOf, sunOf } from './hours.js';
import { sortOf } from './order.js';
import { lifeSaid } from './life.js';
import { landmarkOf, whereabouts } from './places.js';
import { checkSaid, inEnglish, keptSaid, warningSaid, withoutScripts } from './said.js';
import { scriptsIn } from './scripts.js';

const MOST_GROUPS = 60;
const MOST_CHECKS = 12;
/** A way that comes back this close to where it begins is a round. */
const ROUND_M = 1500;
const MOST_TEXT = 600;

/** « 4 × T-55, 1 × Ural-375 », by the types of DCS: those that an operation takes. */
export function makeUp({ units }) {
  const count = new Map();
  units.forEach(({ type }) => count.set(type, (count.get(type) ?? 0) + 1));
  return [...count].map(([type, n]) => `${n} x ${type}`).join(', ');
}

/** Where a group comes from: the draw, the hand of the user, or the file that he opened. */
export const sourceOf = ({ meta }) => ({ generated: 'draw', placed: 'user' }[meta?.source] ?? 'file');

const FLIES = ['plane', 'helicopter'];

/** One group in a line. @param {{ state: object, terrain: object | null, tables: object, held?: Set<number> }} where */
export function groupLine({ state, terrain, tables, held = heldGroups(state) }, group) {
  const { id, name, side, category, players, lateActivation, meta, route } = group;
  const base = FLIES.includes(category) ? baseNameOf(state, tables, group) : undefined, missiles = missilesOf(group, tables);
  return { id, name, side, category, units: makeUp(group), ...(base ? { base } : { where: whereabouts(terrain, group) }),
    from: sourceOf(group), ...(players && { players }), ...(lateActivation && { lateActivation }), ...(held.has(id) && { locked: true }),
    ...(missiles.length && { missiles }), ...(meta?.slot && { part: kindOfSlot(meta.slot) }),
    ...(meta?.template && { template: meta.template }), ...(route?.length > 1 && { waypoints: route.length - 1 }),
    ...waySaid({ state, terrain }, group) };
}

/** The types of a group that fire missiles at who flies: a difficulty never says whether there are some. */
const missilesOf = ({ category, units }, tables) => (category === 'vehicle' ? [...new Set(units.map(({ type }) => type)
  .filter((type) => tables.vehicles.types[type]?.family === 'sam' && rangeOf([{ type }], tables) > 0))] : []);

/**
 * Where a group of the ground or of the sea goes, and when a column gets there by the roads that we know.
 * @returns {{ isRound?: true, goesTo?: { name: string, distanceM: number, headingDeg: number } | null, arrivesAt?: string }}
 */
export function wayOf({ state, terrain }, { category, route, lateActivation, followsRoads, meta }) {
  if (!['vehicle', 'ship'].includes(category) || !(route?.length > 1)) return {};
  const end = route.at(-1), farM = route.map((point) => distance(route[0], point));
  if (meta?.role === 'patrol' && kindOfSlot(meta.slot ?? '') === 'patrol') return { isRound: true };
  if (farM.some((metres, i) => i > 1 && metres < ROUND_M && metres < farM[i - 1])) return { isRound: true };
  const drive = category === 'vehicle' && !lateActivation && hasGround(terrain) ? driveOf(terrain, { route, followsRoads }) : null;
  return { goesTo: landmarkOf(terrain, end), ...(drive && { arrivesAt: hourOf(clock(state).startS + drive.end.atS) }) };
}

/** The same in words. */
function waySaid(where, group) {
  const { isRound, goesTo, arrivesAt } = wayOf(where, group);
  if (isRound) return { goes: 'round, and back where it starts' };
  return { ...(goesTo && { goesTo: whereabouts(where.terrain, group.route.at(-1)) }), ...(arrivesAt && { arrivesAt }) };
}

/** Where a flight starts from: an airfield, or the ship or the pad that it stands on. Undefined in the air, and in the open. */
export function baseNameOf(state, { theatres: { theatres } }, { route }) {
  const [start = {}] = route, pad = start.padUnitId && groupOfUnit(state, start.padUnitId);
  return pad ? pad.name : theatres[state.theatre]?.airports?.[start.airbaseId];
}

/** What a flight is asked to do, by what its task in DCS is for: the AI goes for a group and for a place with two tasks, and one role. */
const ASKED_AS = { cas: ['support', 'strike'], strike: ['strike', 'support'], sead: ['sead'], cap: ['cap'], intercept: ['cap'],
  escort: ['escort'] };
/** What the draw notes goes further: an aircraft that DCS gives no hunt of radars hunts them with a task of attack. */
const NOTED_AS = { ...ASKED_AS, cas: ['support', 'strike', 'sead'], strike: ['strike', 'support', 'sead'], cap: ['cap', 'escort'],
  escort: ['escort', 'cap'] };

/**
 * What a flight of the draw does: what the draw noted of it, when several work together; else what it was asked, if that is what its task
 * in DCS is for; else what that task is for. Somebody may have given it another task since. Undefined for a task that is no role of ours.
 * @param {object} state @param {object} group @param {string | null} [asked]
 */
export function roleInDraw(state, { meta: { slot }, task }, asked = null) {
  const noted = state.meta.generator?.summary?.package?.flights.find((one) => one.slot === slot)?.role, sort = roleOf(task);
  const isOf = (roles, role) => Boolean(roles[sort]?.includes(role));
  return isOf(NOTED_AS, noted) ? noted : isOf(ASKED_AS, asked) ? asked : ASKED_AS[sort]?.[0];
}

/** What the last draw was asked, in the words of `draw_mission`. */
function lastOrder(state, terrain, airports = {}) {
  const form = lastForm(state);
  if (!form) return undefined;
  const { genre, side, sessionMin, difficulty, near, column, flights, patrols, fighters, friendly, crews } = form;
  const kind = sortOf(state) ?? form.objective;
  return { genre, side, session_min: sessionMin, difficulty, objective: { kind, ...(near && { near: whereabouts(terrain, near) }),
    ...(column && { from: column.from, to: column.to }) },
    patrols, fighters, friendly, flights: flights.map(({ type, count, role, crew, airfieldId, for: serves }) => ({ aircraft: type, count,
      ...(role && { role }), ...(crew && { crew }), ...(airfieldId && { from: airports[airfieldId] }),
      ...(serves !== undefined && { serves }) })), ...(genre === 'transport' && liftSaid(state, crews)),
    ...(genre === 'support' && form.theirSize && { enemy_size: form.theirSize, our_size: form.ourSize }),
    ...(genre === 'support' && form.fightStart && { fight_starts: form.fightStart,
      ...(form.fightStart === 'before' && { fight_minutes: form.fightMinutes }) }) };
}

/** What a transport asks of those who fly it: by when the men are down, how many groups are enough, and how often each flight goes. */
function liftSaid(state, crews) {
  const { lift } = state.meta.generator?.summary ?? {};
  if (!lift) return {};
  const { loads, team } = lift, nameOf = (id) => groups(state).find((group) => group.id === id)?.name, byS = limitOf(state, lift);
  return { ...(crews && { expected_players: crews }), transport: {
    ...(byS !== null && { menDownBefore: hourOf(clock(state).startS + byS) }),
    ...(team && { enoughGroupsOfAllPlayers: `${team.enough} of ${team.groups}` }),
    flights: loads.map(({ groupId, groups: count, men, trips, come, enough, isTeam }) => ({ flight: nameOf(groupId), groups: count,
      menInEach: men, aircraftWithACrew: come, trips, ...(!isTeam && { enoughGroups: enough }) })) } };
}

/** The sky and the sun, as the model reads them: the hour alone does not say that it is night. */
export function dayOf(state) {
  const { date, startS } = clock(state), { preset, temperatureC, winds, dynamic, fog, dust } = weather(state);
  return { date, start: hourOf(startS), sun: sunOf(state),
    weather: { dynamic, preset, temperatureC, groundWind: winds?.[0], ...(fog && { fog }), ...(dust && { dust }) } };
}

/**
 * The mission in some forty lines. Groups are listed while there are few of them; the rest is for `list_objects` to give.
 * @param {{ state: object, terrain: object | null, tables: object, english: object }} where @param {{ isFresh?: boolean }} [known]
 */
export const missionSummary = (where, known) => withoutScripts(inEnglish(where, () => summed(where, known)), scriptsIn(where.state));

function summed({ state, terrain, tables }, { isFresh = false } = {}) {
  const { mission, kept, warnings } = runOperation({ state, terrain, tables }, 'describe_mission', {});
  const all = groups(state).filter((group) => !isLife(group)), life = lifeSaid({ state, terrain });
  const held = heldGroups(state), objective = objectiveOf(state), { title, situation } = briefing(state);
  const checks = findings({ state, terrain, tables }), { airports } = tables.theatres.theatres[state.theatre] ?? {};
  return {
    map: state.theatre, ground: terrain ? (terrain.isBare ? 'only the airfields of this map are known' : 'known') : 'not loaded',
    ...(isFresh && { empty: 'no mission is open: what is proposed will start one' }),
    title, ...dayOf(state), ...(situation && { situation: short(situation) }),
    count: mission.groups, objective: objective && { ...objective.ref, title: objective.title, where: whereabouts(terrain, objective),
      ...(objective.ref.kind === 'target' && { fixed: 'it is part of the map: nothing moves it, another draw chooses another one' }) },
    ...(life && { lifeOfTheBases: life }), lastDraw: lastOrder(state, terrain, airports), sentences: mission.sentences,
    groups: all.length <= MOST_GROUPS ? all.map((group) => groupLine({ state, terrain, tables, held }, group))
      : `${all.length} groups: ask list_objects for those you need`,
    ...(kept.length && { keptAsIs: keptSaid(kept) }), ...(warnings.length && { toKnow: warnings.map(warningSaid) }),
    checks: [...checks.slice(0, MOST_CHECKS).map(checkSaid),
      ...(checks.length > MOST_CHECKS ? [`${checks.length - MOST_CHECKS} more: ask check_mission`] : [])],
  };
}

const short = (text) => (text.length > MOST_TEXT ? `${text.slice(0, MOST_TEXT)}…` : text);

/** What the checks have against a mission. */
export const findings = ({ state, terrain, tables }) => check(state, { terrain, tables }).filter((one) => one.state === 'toSee');

/** What they have against the draft and had not against the mission: each with what was found, without what was there before. */
export function newFindings(before, after) {
  const was = new Map(findings(before).map((one) => [one.code, new Set((one.params.found ?? [one.params]).map(keyOf))]));
  return findings(after).flatMap((one) => {
    const old = was.get(one.code), found = (one.params.found ?? [one.params]).filter((each) => !old?.has(keyOf(each)));
    return found.length ? [{ ...one, params: { ...one.params, ...(one.params.found && { found }) } }] : [];
  });
}

const keyOf = (value) => JSON.stringify(value);

/** Plain JSON for a model: metres without decimals, nothing that is not there, and no more than it can read. */
export function written(value, most = Infinity) {
  const text = JSON.stringify(value, (key, item) => (item === null || item === undefined ? undefined
    : typeof item === 'number' && Math.abs(item) >= 1000 ? Math.round(item) : item));
  return text.length <= most ? text : `${text.slice(0, most)}… [cut: ${text.length - most} characters more; ask for less at a time]`;
}
