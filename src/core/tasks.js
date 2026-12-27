/**
 * The task of a flight, and the actions that come with it. When a flight is given a task, the DCS editor puts at its first point the
 * actions that make it do it: a patrol without them flies along its route and fires at nobody. It marks them `auto`, and changes them with
 * the task; those that somebody added are not marked, and stay.
 */
import { assign, forEach, fromJS, get, isTable, list, relist, setIn } from './lua.js';
import { indexOf } from './walk.js';
import { countryInfo, typeInfo } from './tables.js';
import { Refusal } from './refusal.js';

const TASKS = ['task', 'params', 'tasks'];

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

/** The options of DCS by their number, and the values that the editor gives them. */
const option = (name, value, more) => ({ id: 'WrappedAction', params: { action: { id: 'Option', params: { name, value, ...more } } } });
const command = (id, params) => ({ id: 'WrappedAction', params: { action: { id, params } } });
const engage = (key, targetTypes) => ({ id: 'EngageTargets', key, params: { targetTypes, priority: 0 } });

const EVADE = option(1, 2),
  DEFEND_AND_GO_ON = option(1, 1),
  MAY_ABORT = option(1, 4),
  RADAR_TO_ATTACK = option(3, 1),
  FINGER_FOUR = option(5, 131074),
  JAM_WHEN_LOCKED = option(13, 2),
  KEEP_STORES = option(15, true),
  NO_GROUND_ATTACK = option(17, true),
  FIRE_AT_ANY_RANGE = option(18, 4),
  QUIET_AT_WAYPOINTS = option(19, true),
  WING_MAY_SWAP_SIDES = option(35, true);

const AIR_DEFENCE = 'AAA,SR SAM,MR SAM,LR SAM'.split(',');
/** What a pilot may call out on the radio when he sees it. */
const CONTACTS = [
  ...'Fighters,Multirole fighters,Bombers,Helicopters,UAVs'.split(','),
  ...'Infantry,Fortifications,Tanks,IFV,APC,Artillery,Unarmed vehicles'.split(','),
  ...AIR_DEFENCE,
  ...'Aircraft Carriers,Cruisers,Destroyers,Frigates,Corvettes,Light armed ships,Unarmed ships,Submarines'.split(','),
  ...'Cruise missiles,Antiship Missiles,AA Missiles,AG Missiles,SA Missiles'.split(','),
];
const CALLS_NOTHING = option(21, 'none;', { targetTypes: [], noTargetTypes: CONTACTS });
const CALLS_AIR_DEFENCE = option(21, 'Air Defence;', {
  targetTypes: ['Air Defence'],
  noTargetTypes: CONTACTS.filter((name) => !AIR_DEFENCE.includes(name)),
});

const AGAINST = {
  CAP: engage('CAP', ['Air']),
  'Fighter Sweep': engage('FighterSweep', ['Planes']),
  CAS: engage('CAS', ['Helicopters', 'Ground Units', 'Light armed ships']),
  SEAD: engage('SEAD', ['Air Defence']),
  'Antiship Strike': engage('AntiShip', ['Ships']),
};
const LIKE_A_FIGHTER = [NO_GROUND_ATTACK, FIRE_AT_ANY_RANGE, QUIET_AT_WAYPOINTS, CALLS_NOTHING],
  LIKE_A_BOMBER = [DEFEND_AND_GO_ON, RADAR_TO_ATTACK, FINGER_FOUR, KEEP_STORES, CALLS_NOTHING];
const OF_A_PLANE = {
  CAP: LIKE_A_FIGHTER,
  'Fighter Sweep': LIKE_A_FIGHTER,
  Intercept: LIKE_A_FIGHTER,
  Escort: LIKE_A_FIGHTER,
  CAS: [EVADE, RADAR_TO_ATTACK, FINGER_FOUR, KEEP_STORES, CALLS_NOTHING, QUIET_AT_WAYPOINTS],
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

/** What only some flights are told: a radar aircraft, a tanker, a forward controller (of the countries that speak as NATO does). */
function service(tables, { info, country, task }) {
  if (task === 'AWACS') return [{ id: 'AWACS', params: {} }];
  if (task === 'Refueling') return [{ id: 'Tanker', params: {} }, ...(info.beacon && info.callsigns === 'tanker' ? [BEACON] : [])];
  if (task === 'AFAC' && Array.isArray(tables.countries.callsigns[countryInfo(tables, country)?.callsigns]?.air))
    return [{ id: 'FAC', params: {} }];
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
      for (const task of list(get(point, 'task', 'params', 'tasks')))
        if (get(task, 'params', 'action', 'id') === 'EPLRS') found.push(get(task, 'params', 'action', 'params', 'groupId'));
    links.set(group, found);
  }
  return links.get(group);
}

/** The first number that is free. The planes have theirs, everything else shares the others; 0 when all are taken, as in the editor. */
function freeLink(state, plane, groupId) {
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
    point = get(table, 'route', 'points', 1),
    auto = list(get(point, ...TASKS)).filter((entry) => get(entry, 'auto') === true),
    others = auto.filter((entry) => get(entry, 'id') !== WARN);
  if (wanted.length === auto.length - others.length) return table;
  const actions = [...wanted, ...others].map((entry, i) => assign(fromJS(entry), { number: i + 1 }));
  return setIn(table, ['route', 'points', 1], withActions(point, actions, groupId));
}

// ---------------------------------------------------------------- another task

/** The tasks of a point: ours first, then those that somebody added, which keep their text but for their number. */
function withActions(point, actions, groupId) {
  const task = get(point, 'task');
  if (isTable(task) && get(task, 'id') !== 'ComboTask') throw new Refusal('KEPT_AS_IS', { kind: 'group', id: groupId, why: 'task' });
  const now = get(point, ...TASKS),
    added = list(now).filter((entry) => get(entry, 'auto') !== true);
  if (!actions.length && added.length === list(now).length) return point;
  const all = [...actions.map(fromJS), ...added.map((entry, i) => assign(entry, { number: actions.length + i + 1 }))];
  const listed = isTable(now) ? point : setIn(point, ['task'], { id: 'ComboTask', params: { tasks: {} } });
  return setIn(listed, TASKS, relist(get(listed, ...TASKS), all));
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
