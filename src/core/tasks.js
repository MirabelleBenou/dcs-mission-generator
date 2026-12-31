/**
 * The task of a flight, and the actions that come with it. When a flight is given a task, the DCS editor puts at its first point the
 * actions that make it do it: a patrol without them flies along its route and fires at nobody. It marks them `auto`, and changes them with
 * the task; those that somebody added are not marked, and stay.
 */
import { assign, forEach, fromJS, get, list, setIn } from './lua.js';
import { command, deedOf, entriesOf, option, withEntries } from './entries.js';
import { CONTACTS, lookFor } from './contacts.js';
import { indexOf } from './walk.js';
import { countryInfo, typeInfo } from './tables.js';

/** What a flight is for: the tasks of DCS that say so, the best first. The first five carry weapons. */
const TASKS_OF_ROLE = {
  strike: ['Ground Attack', 'Pinpoint Strike', 'Runway Attack', 'Antiship Strike', 'CAS'],
  cas: ['CAS', 'Ground Attack'],
  cap: ['CAP', 'Fighter Sweep', 'Intercept', 'Escort'],
  sead: ['SEAD', 'Ground Attack', 'CAS'],
  intercept: ['Intercept', 'CAP'],
  escort: ['Escort', 'CAP'],
  afac: ['AFAC'],
  awacs: ['AWACS'],
  tanker: ['Refueling'],
  transport: ['Transport'],
  recon: ['Reconnaissance'],
};
/** « Ground Attack » gives a helicopter nothing to do by itself; with « CAS » it engages what it meets. */
const HELICOPTER_STRIKE = ['CAS', 'Ground Attack', 'Antiship Strike'];
export const ROLES = Object.keys(TASKS_OF_ROLE);

/** Is it there for what flies? @param {string | null} task */
export const isForTheSky = (task) => TASKS_OF_ROLE.cap.includes(task);

/** The task of DCS for a role, among those that the type can have, or null. */
export function taskOf(tables, category, type, role) {
  const can = typeInfo(tables, category, type).tasks,
    fit = role === 'strike' && category === 'helicopter' ? HELICOPTER_STRIKE : TASKS_OF_ROLE[role];
  return fit.find((task) => can.includes(task)) ?? null;
}

/** The role that a task of DCS stands for, or null (« Nothing »). */
export function roleOf(task) {
  return ROLES.find((role) => TASKS_OF_ROLE[role][0] === task) ?? ROLES.find((role) => TASKS_OF_ROLE[role].includes(task)) ?? null;
}

// ---------------------------------------------------------------- the actions

const engage = (key, targetTypes) => ({ id: 'EngageTargets', key, params: { targetTypes, priority: 0 } });

// the options of DCS by their number, with the values that its editor gives them (options.js says what they mean)
const EVADE = option(1, 2),
  DEFEND_AND_GO_ON = option(1, 1),
  MAY_ABORT = option(1, 4),
  RADAR_TO_ATTACK = option(3, 1),
  IN_TRAIL = option(5, 131074),
  JAM_WHEN_LOCKED = option(13, 2),
  KEEP_STORES = option(15, true),
  NO_GROUND_ATTACK = option(17, true),
  FIRE_AT_ANY_RANGE = option(18, 4),
  QUIET_AT_WAYPOINTS = option(19, true),
  WING_MAY_SWAP_SIDES = option(35, true);

const CALLS_NOTHING = option(21, 'none;', { targetTypes: [], noTargetTypes: CONTACTS });
const { value: AIR_DEFENCE, ...airDefence } = lookFor(['airDefence']),
  CALLS_AIR_DEFENCE = option(21, AIR_DEFENCE, airDefence);

const AGAINST = {
  CAP: engage('CAP', ['Air']),
  'Fighter Sweep': engage('FighterSweep', ['Planes']),
  CAS: engage('CAS', ['Helicopters', 'Ground Units', 'Light armed ships']),
  SEAD: engage('SEAD', ['Air Defence']),
  'Antiship Strike': engage('AntiShip', ['Ships']),
};
const LIKE_A_FIGHTER = [NO_GROUND_ATTACK, FIRE_AT_ANY_RANGE, QUIET_AT_WAYPOINTS, CALLS_NOTHING],
  LIKE_A_BOMBER = [DEFEND_AND_GO_ON, RADAR_TO_ATTACK, IN_TRAIL, KEEP_STORES, CALLS_NOTHING];
const OF_A_PLANE = {
  CAP: LIKE_A_FIGHTER,
  'Fighter Sweep': LIKE_A_FIGHTER,
  Intercept: LIKE_A_FIGHTER,
  Escort: LIKE_A_FIGHTER,
  CAS: [EVADE, RADAR_TO_ATTACK, IN_TRAIL, KEEP_STORES, CALLS_NOTHING, QUIET_AT_WAYPOINTS],
  'Ground Attack': LIKE_A_BOMBER,
  'Pinpoint Strike': LIKE_A_BOMBER,
  'Runway Attack': LIKE_A_BOMBER,
  'Antiship Strike': LIKE_A_BOMBER,
  SEAD: [EVADE, JAM_WHEN_LOCKED, QUIET_AT_WAYPOINTS, CALLS_AIR_DEFENCE],
};
const OF_A_HELICOPTER = { SEAD: [MAY_ABORT] };
/** The beacon of a tanker, on the channel 1X that the editor starts from: 962 MHz. */
const BEACON = command('ActivateBeacon', {
  type: 4,
  system: 4,
  AA: false,
  callsign: 'TKR',
  channel: 1,
  modeChannel: 'X',
  bearing: true,
  frequency: 962000000,
});

/** Does DCS tell a flight with this task to leave the ground alone? */
export const sparesGround = (category, task) => category === 'plane' && Boolean(OF_A_PLANE[task]?.includes(NO_GROUND_ATTACK));

/** What a flight with this task of DCS engages by itself, as the parameters of the action. */
export const engageLike = (task) => AGAINST[task].params;

/** Does a flight with this task of DCS go for whatever it sees of the ground, with nothing said of how far? */
export const huntsGround = (task) => task === 'CAS';

/** Does this country call its flights by a name? DCS gives a forward controller to those alone. */
export function speaksAsNato(tables, country) {
  return Array.isArray(tables.countries.callsigns[countryInfo(tables, country)?.callsigns]?.air);
}

/** What only some flights are told: a radar aircraft, a tanker, a forward controller (of the countries that speak as NATO does). */
function service(tables, { info, country, task }) {
  if (task === 'AWACS') return [{ id: 'AWACS', params: {} }];
  if (task === 'Refueling') return [{ id: 'Tanker', params: {} }, ...(info.beacon && info.callsigns === 'tanker' ? [BEACON] : [])];
  if (task === 'AFAC' && speaksAsNato(tables, country)) return [{ id: 'FAC', params: {} }];
  return [];
}

/**
 * The actions that DCS gives a flight for its task, in its order, as plain JavaScript.
 * @param {{ state: object, tables: object }} ctx
 * @param {{ category: 'plane' | 'helicopter', type: string, country: string, task: string }} flight
 * @param {number} [groupId]  that of the flight when it is in the mission already
 * @returns {object[]}
 */
export function automaticActions({ state, tables }, { category, type, country, task }, groupId) {
  const info = typeInfo(tables, category, type),
    plane = category === 'plane';
  const actions = [
    ...(AGAINST[task] ? [AGAINST[task]] : service(tables, { info, country, task })),
    ...((plane ? OF_A_PLANE : OF_A_HELICOPTER)[task] ?? []),
    ...(info.dataLink ? [command('EPLRS', { value: true, groupId: freeLink(state, plane, groupId) })] : []),
    ...(plane ? [WING_MAY_SWAP_SIDES] : []),
  ];
  return actions.map((action, i) => ({ number: i + 1, auto: true, enabled: true, ...action }));
}

// ---------------------------------------------------------------- the number of a flight on the data link

const LINKS = 99;
const links = new WeakMap();

/** The numbers that a group has on the data link: one, or none. */
function linksOf(group) {
  if (!links.has(group)) {
    const found = [];
    for (const point of list(get(group, 'route', 'points')))
      for (const { id, params } of entriesOf(point).map(deedOf)) if (id === 'EPLRS') found.push(get(params, 'groupId'));
    links.set(group, found);
  }
  return links.get(group);
}

/** The first number that is free. The planes have theirs, everything else shares the others; 0 when all are taken, as in the editor. */
export function freeLink(state, plane, groupId) {
  const others = indexOf(state.docs.mission.root).all.filter(({ id, category }) => (category === 'plane') === plane && id !== groupId);
  const taken = new Set(others.flatMap(({ table }) => linksOf(table)));
  for (let n = 1; n <= LINKS; n++) if (!taken.has(n)) return n;
  return 0;
}

// ---------------------------------------------------------------- the radars on the ground

/** The radars that warn a whole side of what flies: DCS gives their group the action that makes them speak. Seen in real missions only. */
const EARLY_WARNING = ['1L13 EWR', '55G6 EWR', 'FPS-117', 'FPS-117 Dome'];
const WARN = 'EWR';

/** The actions that DCS gives a ground group for the units it has, as plain JavaScript. */
export function groundActions(types) {
  return types.some((type) => EARLY_WARNING.includes(type)) ? [{ number: 1, auto: true, enabled: true, id: WARN, params: {} }] : [];
}

/** The table of a ground group whose units have changed: it warns if it has a radar for it, and no more if it has none. */
export function withGroundActions(table, groupId) {
  const wanted = groundActions(list(get(table, 'units')).map((unit) => get(unit, 'type'))),
    start = ['route', 'points', 1],
    entries = entriesOf(get(table, ...start)),
    warns = (entry) => get(entry, 'auto') === true && get(entry, 'id') === WARN;
  if (wanted.length === entries.filter(warns).length) return table;
  const next = [...wanted.map(fromJS), ...entries.filter((entry) => !warns(entry))];
  return setIn(table, start, withEntries(get(table, ...start), next, groupId));
}

// ---------------------------------------------------------------- another task

/** Do two entries tell the same thing, whatever they say about it: one option, one kind of beacon, one kind of prey? */
function sameDeed(a, b) {
  const [one, other] = [deedOf(a), deedOf(b)];
  return one.id === other.id && one.key === other.key && (one.id !== 'Option' || get(one.params, 'name') === get(other.params, 'name'));
}

/**
 * The entries of a point: ours first, then those that somebody added, which keep their text but for their number. What somebody said about
 * a thing holds: ours on the same one does not come.
 */
function withActions(point, actions, groupId) {
  const entries = entriesOf(point),
    added = entries.filter((entry) => get(entry, 'auto') !== true),
    ours = actions.map(fromJS).filter((action) => !added.some((entry) => sameDeed(action, entry)));
  if (!ours.length && added.length === entries.length) return point;
  return withEntries(point, [...ours, ...added], groupId);
}

/**
 * The table of a flight with another task: what DCS had given it for the old one goes away, what it gives for the new one comes, and what
 * somebody added stays. Refused: KEPT_AS_IS.
 * @param {{ state: object, tables: object }} ctx
 * @param {{ id: number, table: object, category: string, country: string }} placement
 * @param {{ again?: boolean }} [how]  `again`: write the actions even for the same task, for the type has changed
 */
export function withTask(ctx, { id, table, category, country }, task, { again = false } = {}) {
  if (get(table, 'task') === task && !again) return table;
  const type = get(table, 'units', 1, 'type'),
    actions = automaticActions(ctx, { category, type, country, task }, id),
    points = get(table, 'route', 'points');
  let next = points;
  forEach(points, (point, key) => {
    next = setIn(next, [key], withActions(point, key === 1 ? actions : [], id));
  });
  return assign(setIn(table, ['route', 'points'], next), { task, taskSelected: true });
}
