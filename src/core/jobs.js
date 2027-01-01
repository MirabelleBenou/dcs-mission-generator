/**
 * What a group can be told to do at a point of its route, beyond going there: by name, what DCS calls it, and who can do it. The editor of
 * DCS takes away, without a word, what is out of place for the task of a flight; so do we refuse it. The forms are in job-forms.js.
 */
import { get, isTable, list } from './lua.js';
import { deedOf, entriesOf } from './entries.js';
import { optionOf } from './options.js';
import { kindsOf } from './contacts.js';
import { degrees, normalDeg } from './geo.js';
import { KMH, isAircraft } from './kinds.js';
import { neverAboard, withoutCabin } from './transport.js';
import { weaponKindOf } from './weapons.js';

const PLANE = ['plane'],
  AIR = ['plane', 'helicopter'],
  GROUND = ['vehicle', 'ship'],
  VEHICLE = ['vehicle'];
/** The tasks of DCS that let a flight do this or that, as its editor has it. */
const HUNTERS = ['CAS', 'SEAD', 'Antiship Strike', 'AFAC', 'Intercept'],
  BOMBERS = ['Pinpoint Strike', 'Ground Attack', 'Runway Attack', 'AFAC'],
  SEEKERS = ['CAS', 'SEAD', 'Antiship Strike', 'CAP', 'Fighter Sweep', 'AFAC'],
  CARRIERS = ['CAS', 'Ground Attack', 'Transport'];

/**
 * By name: `id` and `key` of DCS; `for`, the categories; `tasks`, those of DCS that a flight must have, any if it is not said. `takesTime`:
 * the next thing waits until it is done; `endless`: it never is, unless it is told when to stop. `once`: a point has one at most. `onFoot`:
 * the DCS editor takes it from a group that has anything else than infantry; `cabin`: from a helicopter that has none for men.
 */
export const JOBS = {
  attackGroup: { id: 'AttackGroup', for: AIR, tasks: HUNTERS, takesTime: true },
  attackUnit: { id: 'AttackUnit', for: AIR, tasks: HUNTERS, takesTime: true },
  attackScenery: { id: 'AttackMapObject', for: AIR, tasks: BOMBERS, takesTime: true },
  bombPoint: { id: 'Bombing', for: AIR, tasks: BOMBERS, takesTime: true },
  bombRunway: { id: 'BombingRunway', for: PLANE, tasks: ['Runway Attack'], takesTime: true },
  orbit: { id: 'Orbit', for: AIR, takesTime: true, endless: true },
  escort: { id: 'Escort', for: AIR, tasks: ['Escort', 'SEAD'], takesTime: true },
  follow: { id: 'Follow', for: AIR, takesTime: true },
  land: { id: 'Land', for: ['helicopter'], takesTime: true },
  refuel: { id: 'Refueling', for: PLANE, takesTime: true },
  pickUp: { id: 'Embarking', for: ['helicopter'], tasks: CARRIERS, takesTime: true, cabin: true },
  dropOff: { id: 'Disembarking', for: ['helicopter'], tasks: CARRIERS, takesTime: true, cabin: true },
  waitForTransport: { id: 'EmbarkToTransport', for: VEHICLE, takesTime: true, endless: true, onFoot: true },
  fireAtPoint: { id: 'FireAtPoint', for: GROUND, takesTime: true },
  hold: { id: { vehicle: 'Hold', ship: 'ShipHoldPoint' }, for: GROUND, takesTime: true, endless: true },
  engageGroup: { id: 'EngageGroup', for: AIR, tasks: SEEKERS },
  engageInZone: { id: 'EngageTargetsInZone', for: AIR, tasks: SEEKERS },
  engageTargets: { id: 'EngageTargets', for: AIR, tasks: SEEKERS },
  cap: { id: 'EngageTargets', key: 'CAP', for: PLANE, tasks: ['CAP'], once: true },
  sweep: { id: 'EngageTargets', key: 'FighterSweep', for: PLANE, tasks: ['Fighter Sweep'], once: true },
  cas: { id: 'EngageTargets', key: 'CAS', for: AIR, tasks: ['CAS'], once: true },
  sead: { id: 'EngageTargets', key: 'SEAD', for: AIR, tasks: ['SEAD'], once: true },
  antiShip: { id: 'EngageTargets', key: 'AntiShip', for: AIR, tasks: ['Antiship Strike'], once: true },
  tanker: { id: 'Tanker', for: PLANE, tasks: ['Refueling'], once: true },
  awacs: { id: 'AWACS', for: PLANE, tasks: ['AWACS'], once: true },
  fac: { id: 'FAC', for: [...AIR, ...VEHICLE], tasks: ['AFAC'], once: true },
  designate: { id: 'FAC_AttackGroup', for: [...AIR, ...VEHICLE], tasks: ['AFAC'], takesTime: true },
  setFrequency: { id: 'SetFrequency', for: [...AIR, ...VEHICLE] },
  tacan: { id: 'ActivateBeacon', for: ['plane', 'ship'], once: true },
  icls: { id: 'ActivateICLS', for: ['ship'], once: true },
  link4: { id: 'ActivateLink4', for: ['ship'], once: true },
  acls: { id: 'ActivateACLS', for: ['ship'], once: true },
  switchWaypoint: {
    id: { plane: 'SwitchWaypoint', helicopter: 'SwitchWaypoint', vehicle: 'GoToWaypoint', ship: 'GoToWaypoint' },
    for: [...AIR, ...GROUND],
  },
  runScript: { id: 'Script', for: [...AIR, ...GROUND] },
};
export const JOB_NAMES = Object.keys(JOBS);
/** The commands of DCS: they take no time and cannot be told when to stop. */
export const COMMANDS = ['setFrequency', 'tacan', 'icls', 'link4', 'acls', 'switchWaypoint', 'runScript'];

const idFor = ({ id }, category) => (typeof id === 'string' ? id : id[category]);
export const dcsNameOf = (job, category) => idFor(JOBS[job], category);

/** The job that an entry gives, by its name, or null: an option, an order, or something that we do not know. */
export function jobOf(entry, category) {
  const { id, key } = deedOf(entry);
  return JOB_NAMES.find((job) => idFor(JOBS[job], category) === id && JOBS[job].key === key) ?? null;
}

/** Can a group of this category, with this task of DCS, be told to do this? A helicopter on « Escort » may also engage what it meets. */
export function mayDo(job, category, task) {
  const { for: who, tasks } = JOBS[job];
  if (!who.includes(category)) return false;
  return !tasks || !isAircraft(category) || tasks.includes(task) || (category === 'helicopter' && task === 'Escort' && tasks === SEEKERS);
}

/** The first type of a group that may not be told this, whatever its category, or undefined. */
export function strangeTo(tables, job, types) {
  if (JOBS[job].cabin) return withoutCabin(tables, types);
  return JOBS[job].onFoot ? neverAboard(tables, types) : undefined;
}

/**
 * The tasks of a flight that need a cabin and that its aircraft, or those of the type given, have none for.
 * @param {object} table  that of the group
 * @returns {{ index: number, taskIndex: number, task: string, type: string }[]}  `index`: of the point; `taskIndex`: its place in the list
 */
export function withoutRoom(tables, { category, table }, types = list(get(table, 'units')).map((unit) => get(unit, 'type'))) {
  const type = category === 'helicopter' ? withoutCabin(tables, types) : undefined;
  if (type === undefined) return [];
  return list(get(table, 'route', 'points')).flatMap((point, index) =>
    entriesOf(point).flatMap((entry, taskIndex) => {
      const task = jobOf(entry, category);
      return task && JOBS[task].cabin ? [{ index, taskIndex, task, type }] : [];
    }),
  );
}

/** Everything that such a group can be told to do, for a screen: the names, in the order of this file. */
export const jobsFor = (category, task) => JOB_NAMES.filter((job) => mayDo(job, category, task));

/** Does the group stay on this for ever? What comes after is never reached. */
export function isEndless(entry, category) {
  const job = jobOf(entry, category);
  if (!job || !JOBS[job].endless || get(entry, 'enabled') === false) return false;
  return !Object.keys(untilOf(entry) ?? {}).length;
}

// ---------------------------------------------------------------- what an entry says, in the words of the API

const text = (value) => (value === undefined ? undefined : String(value));
const said = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

/** When it stops, or null: `{ durationS, atS, flag }`. Another reason that we do not know gives an empty object with `other`. */
function untilOf(entry) {
  const stop = get(entry, 'params', 'stopCondition');
  if (get(entry, 'id') !== 'ControlledTask' || !isTable(stop)) return null;
  const known = said({ durationS: get(stop, 'duration'), atS: get(stop, 'time'), flag: text(get(stop, 'userFlag')) }),
    more = stop.keys.some((key) => !['duration', 'time', 'userFlag'].includes(key));
  return more ? { ...known, other: true } : known;
}

function whenOf(entry) {
  const start = get(entry, 'params', 'condition');
  if (get(entry, 'id') !== 'ControlledTask' || !isTable(start)) return null;
  const known = said({ chancePct: get(start, 'probability'), flag: text(get(start, 'userFlag')) }),
    more = start.keys.some((key) => !['probability', 'userFlag'].includes(key));
  return more ? { ...known, other: true } : known;
}

const pos = (p) => ({ pos: { x: get(p, 'x'), y: get(p, 'y') } });
const strike = (p) => ({
  weapon: weaponKindOf(get(p, 'weaponType')),
  fromDeg: get(p, 'directionEnabled') === true ? normalDeg(degrees(get(p, 'direction'))) : undefined,
  altM: get(p, 'altitudeEnabled') === true ? get(p, 'altitude') : undefined,
  groupAttack: get(p, 'groupAttack') === true,
});
const group = (p) => ({ targetId: get(p, 'groupId') });
const kinds = (p) => ({ targets: kindsOf(list(get(p, 'targetTypes'))) });
const radio = (p) =>
  get(p, 'frequency') === undefined ? {} : { mhz: get(p, 'frequency') / 1e6, modulation: get(p, 'modulation') === 1 ? 'FM' : 'AM' };
const toPoint = (name) => (p) => ({ toIndex: get(p, name) - 1 });
/** How far from its way a flight goes for what it sees, when that is said. */
const howFar = (p) => (get(p, 'maxDistEnabled') === true ? { maxDistanceKm: get(p, 'maxDist') / 1000 } : {});

/** By the name of DCS. */
const READ = {
  AttackGroup: (p) => ({ ...group(p), ...strike(p) }),
  AttackUnit: (p) => ({ unitId: get(p, 'unitId'), ...strike(p) }),
  AttackMapObject: (p) => ({ ...pos(p), ...strike(p) }),
  Bombing: (p) => ({ ...pos(p), ...strike(p) }),
  BombingRunway: (p) => ({ airbaseId: get(p, 'runwayId'), ...strike(p) }),
  Orbit: (p) => ({
    pattern: { Circle: 'circle', 'Race-Track': 'raceTrack' }[get(p, 'pattern')] ?? get(p, 'pattern'),
    altM: get(p, 'altitude'),
    speedKmh: get(p, 'speed') === undefined ? undefined : get(p, 'speed') * KMH,
  }),
  Escort: (p) => ({ ...group(p), engageWithinKm: get(p, 'engagementDistMax') / 1000, ...kinds(p), ...offset(p), ...asFarAs(p) }),
  Follow: (p) => ({ ...group(p), ...offset(p), ...asFarAs(p) }),
  Land: (p) => ({ ...pos(p), durationS: get(p, 'durationFlag') === true ? get(p, 'duration') : undefined }),
  Embarking: (p) => ({ groupIds: list(get(p, 'groupsForEmbarking')), ...pos(p) }),
  Disembarking: (p) => ({ groupIds: list(get(p, 'groupsForEmbarking')), ...pos(p) }),
  EmbarkToTransport: (p) => ({ ...pos(p), radiusM: get(p, 'zoneRadius'), carrier: get(p, 'selectedType') }),
  FireAtPoint: (p) => ({
    ...pos(p),
    radiusM: get(p, 'zoneRadius'),
    rounds: get(p, 'expendQtyEnabled') === true ? get(p, 'expendQty') : undefined,
  }),
  EngageGroup: (p) => ({ ...group(p), weapon: strike(p).weapon, priority: get(p, 'priority') }),
  EngageTargetsInZone: (p) => ({ ...pos(p), radiusM: get(p, 'zoneRadius'), ...kinds(p), priority: get(p, 'priority') }),
  EngageTargets: (p) => ({
    ...kinds(p),
    ...howFar(p),
    priority: get(p, 'priority'),
  }),
  FAC: (p) => ({ laserCode: get(p, 'laserCode'), ...radio(p) }),
  FAC_AttackGroup: (p) => ({ ...group(p), laserCode: get(p, 'laserCode'), ...radio(p) }),
  SetFrequency: radio,
  ActivateBeacon: (p) => ({ channel: get(p, 'channel'), band: get(p, 'modeChannel'), callsign: get(p, 'callsign') }),
  ActivateICLS: (p) => ({ channel: get(p, 'channel'), callsign: get(p, 'name') }),
  ActivateLink4: (p) => ({ mhz: get(p, 'frequency') / 1e6 }),
  ActivateACLS: () => ({}),
  SwitchWaypoint: toPoint('goToWaypointIndex'),
  GoToWaypoint: toPoint('nWaypointIndx'),
  Script: (p) => ({ lua: get(p, 'command') }),
};

/** The point of the route of the other group where it lets it go. */
const asFarAs = (p) => (get(p, 'lastWptIndexFlag') === true ? { untilIndex: get(p, 'lastWptIndex') - 1 } : {});

function offset(p) {
  const at = get(p, 'pos');
  return isTable(at) ? { offsetM: ['x', 'y', 'z'].map((axis) => get(at, axis)) } : {};
}

/**
 * What an entry says: `{ task, params }` for something to do, `{ option, value }` for an option; `dcs`, the name of DCS, says the rest. A
 * group that keeps what we do not know shows it so.
 * @returns {{ task: string | null, params: object, option: string | null, value: *, dcs: string, name: string | null, auto: boolean,
 *   enabled: boolean, until: object | null, when: object | null }}
 */
export function entryView(entry, category) {
  const job = jobOf(entry, category),
    known = job ? null : optionOf(entry, category),
    { id, params } = deedOf(entry);
  return Object.freeze({
    task: job,
    params: job && READ[id] && !JOBS[job].key ? Object.freeze(said(READ[id](params))) : job === 'cas' ? Object.freeze(howFar(params)) : {},
    option: known?.option ?? null,
    value: known?.value ?? null,
    dcs: id === 'Option' ? `Option ${get(params, 'name')}` : String(id ?? ''),
    name: text(get(entry, 'name')) ?? null,
    auto: get(entry, 'auto') === true,
    enabled: get(entry, 'enabled') !== false,
    until: untilOf(entry),
    when: whenOf(entry),
  });
}
