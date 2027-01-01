/**
 * The form of each thing that a group can be told to do: what the API asks, and what the DCS editor writes. The forms come from its own
 * files, with every field that it fills in when its panel opens; those that real missions hold are compared with them in the tests.
 */
import { get, list } from '../lua.js';
import { findAirfield } from '../stands.js';
import { findGroup, findUnit } from '../edit.js';
import { radians } from '../geo.js';
import { requireGround, requireInside } from '../ground.js';
import { KMH, isAircraft, placeOf } from '../kinds.js';
import { TARGET_KINDS, lookFor } from '../contacts.js';
import { BEACONS, tacanMhz } from '../ships.js';
import { GROUND_FIRE, WEAPON_KINDS, weaponKindsFor, weaponNumber } from '../weapons.js';
import { engageLike, speaksAsNato } from '../tasks.js';
import { entriesOf, deedOf } from '../entries.js';
import { problemWith } from '../schema.js';
import { typeInfo } from '../tables.js';
import { menRoom, sharedOut } from '../transport.js';
import { airbaseSides } from '../views.js';
import { hasFrequency } from '../fitness.js';
import { Refusal } from '../refusal.js';
import { DEGREES, ID, METRES, NAME, POINT, TEXT, YES_NO, fields } from './define.js';

const TARGETS = { type: 'array', minItems: 1, items: { enum: TARGET_KINDS } },
  SECONDS = { type: 'integer', minimum: 1 },
  PRIORITY = { type: 'integer', minimum: 0, maximum: 100 },
  LASER_CODE = { type: 'integer', minimum: 1111, maximum: 1788 },
  LONG_WAY_M = 500000;
const AIM = { 'weapon?': { enum: WEAPON_KINDS }, 'fromDeg?': DEGREES, 'altM?': METRES };
const TOGETHER = { 'groupAttack?': YES_NO };
const MHZ = 1000000;

// ---------------------------------------------------------------- the targets

const wrong = (field, why, more) => new Refusal('WRONG_TARGET', { field, why, ...more });

/** Refuses a target of the side of the group: DCS lets nobody attack his own. A neutral one can be. */
function requireOther(who, side, field, id) {
  if (side === who.placement.side) throw wrong(field, 'friendly', { id });
}

function enemyGroup(who, id) {
  const found = findGroup(who.ctx.state, id);
  requireOther(who, found.side, 'targetId', id);
  if (found.category === 'static') throw wrong('targetId', 'static', { id, unitId: get(found.table, 'units', 1, 'unitId') });
  return found;
}

/** A group of the same side to stay with: a plane goes with planes, a helicopter with anything that moves. */
function friendlyGroup(who, id) {
  const { placement } = who,
    found = findGroup(who.ctx.state, id);
  if (id === placement.id) throw wrong('targetId', 'itself', { id });
  if (found.side !== placement.side) throw wrong('targetId', 'enemy', { id, side: found.side });
  const goes = placement.category === 'helicopter' ? ['helicopter', 'vehicle', 'ship'] : ['plane'];
  if (!goes.includes(found.category)) throw wrong('targetId', 'category', { id, category: found.category, categories: goes });
  return found;
}

// ---------------------------------------------------------------- parts that several forms share

/** The height above the sea of the point, or null when it is counted from a ground that nobody knows. */
function heightOf({ ctx, point }) {
  const altM = get(point, 'alt') ?? 0;
  if (get(point, 'alt_type') !== 'RADIO') return altM;
  const groundM = ctx.terrain?.altitudeM?.(placeOf(point)) ?? null;
  return groundM === null ? null : groundM + altM;
}

/** How to attack: the kind of weapon, where from, how high. */
function aim(who, { weapon = 'auto', fromDeg, altM, groupAttack = false }, against, limited = false) {
  const { category, table } = who.placement,
    task = get(table, 'task'),
    allowed = weaponKindsFor(against, task);
  if (!allowed.includes(weapon)) throw new Refusal('BAD_VALUE', { field: 'params.weapon', allowed });
  if (altM !== undefined && category !== 'plane') throw new Refusal('NOT_FOR_CATEGORY', { field: 'params.altM', category });
  return {
    weaponType: weaponNumber(weapon, against, task),
    expend: 'Auto',
    attackQtyLimit: limited,
    attackQty: 1,
    groupAttack,
    directionEnabled: fromDeg !== undefined,
    direction: radians(fromDeg ?? 0),
    altitudeEnabled: altM !== undefined,
    altitude: altM ?? heightOf(who) ?? 0,
    ...(altM !== undefined && { altitudeEdited: true }),
  };
}

function onMap({ ctx }, pos) {
  requireInside(ctx.terrain, pos);
  return { x: pos.x, y: pos.y };
}

/** A place where a helicopter can come down. */
function whereToLand({ ctx }, pos) {
  requireGround(ctx.terrain, 'static', pos, { aircraft: true }, { field: 'params.pos' });
  return { x: pos.x, y: pos.y };
}

/**
 * Beside another group: behind it, above it and to its right, as far as a point of its route: the last one if it is not said, or if there
 * are not as many.
 */
function beside(target, [behind, above, right], untilIndex) {
  const count = list(get(target.table, 'route', 'points')).length,
    last = Math.min(count, (untilIndex ?? count) + 1),
    until = last > 1 ? { lastWptIndex: last } : {};
  return {
    groupId: target.id,
    pos: { x: behind, y: above, z: right },
    lastWptIndexFlag: last > 1,
    lastWptIndexFlagChangedManually: true,
    ...until,
  };
}

const OFFSET = { type: 'array', minItems: 3, maxItems: 3, items: { type: 'number', minimum: -40000, maximum: 40000 } },
  USUAL_OFFSET = [-500, 0, 200], // that of the DCS editor
  UNTIL_INDEX = { type: 'integer', minimum: 1 };

// ---------------------------------------------------------------- the beacons

/** What a command for the beacon of a ship says: that of the first ship of the group. */
const onShip = (kind) => ({ placement }, said) => BEACONS[kind](said, get(placement.table, 'units', 1, 'unitId')).params.action.params;
const SYSTEM = { ship: { X: 3, Y: 3 }, plane: { X: 4, Y: 5 } };

function beacon({ ctx, placement }, { channel, band, callsign = 'TKR' }) {
  const { category, table } = placement,
    type = get(table, 'units', 1, 'type'),
    info = typeInfo(ctx.tables, category, type);
  if (category === 'plane' && !(info?.beacon && info.callsigns === 'tanker')) throw new Refusal('NO_BEACON', { type });
  return {
    type: 4,
    system: SYSTEM[category][band],
    AA: false,
    callsign,
    channel,
    modeChannel: band,
    bearing: true,
    frequency: tacanMhz(channel, band) * MHZ,
    unitId: get(table, 'units', 1, 'unitId'),
  };
}

// ---------------------------------------------------------------- the troops

const CARRIED = ['waitForTransport'];

/** The troops that a helicopter takes: groups of its side that were told to wait for it. */
function troops(who, ids) {
  for (const id of ids) {
    const { side, category, table } = findGroup(who.ctx.state, id);
    if (side !== who.placement.side) throw wrong('groupIds', 'enemy', { id, side });
    if (category !== 'vehicle') throw wrong('groupIds', 'category', { id, category, categories: ['vehicle'] });
    const waits = list(get(table, 'route', 'points')).some((point) =>
      entriesOf(point).some((entry) => deedOf(entry).id === 'EmbarkToTransport'),
    );
    if (!waits) throw wrong('groupIds', 'notWaiting', { id, task: CARRIED[0] });
  }
  return ids;
}

/** Who goes in which helicopter: by its room when somebody knows it, else one after the other. */
function shares({ ctx: { state, tables }, placement }, ids) {
  const roomOf = (unit) => ({ id: get(unit, 'unitId'), room: menRoom(tables, get(unit, 'type')) }),
    carriers = list(get(placement.table, 'units')).map(roomOf);
  return sharedOut(
    carriers,
    ids.map((id) => ({ id, men: list(get(findGroup(state, id).table, 'units')).length })),
  );
}

const pause = (durationS) => ({ durationFlag: durationS !== undefined, duration: durationS ?? 300 });

/** A forward controller speaks to pilots: only the countries that have the words for it have one. */
function controller({ ctx, placement }, { laserCode, mhz = 133, modulation = 'AM' }) {
  if (!speaksAsNato(ctx.tables, placement.country)) throw new Refusal('NOT_FOR_COUNTRY', { task: 'fac', country: placement.country });
  const shows = laserCode === undefined ? { designation: 'Auto' } : { designation: 'Laser', laserCode };
  return {
    ...shows,
    datalink: true,
    number: 1,
    callname: 1,
    frequency: Math.round(mhz * MHZ),
    modulation: MODULATIONS.indexOf(modulation),
  };
}
const MODULATIONS = ['AM', 'FM'];
const RADIO = { 'mhz?': { type: 'number', minimum: 0.1, maximum: 400 }, 'modulation?': { enum: MODULATIONS } };

/** Another point of the same route, by its number in DCS. */
function otherPoint({ placement, index }, toIndex) {
  const count = list(get(placement.table, 'route', 'points')).length;
  if (toIndex >= count || toIndex === index) throw new Refusal('BAD_VALUE', { field: 'params.toIndex', maximum: count - 1, except: index });
  return toIndex + 1;
}
/** How far from the way of a flight a target may be. */
const FROM_ITS_WAY = { type: 'number', minimum: 1, maximum: LONG_WAY_M / 1000 };

/**
 * By the name of what is to be done: `params`, the schema of what the API asks, and `make(who, params)`, the parameters of DCS. `who` is
 * `{ ctx, placement, point, index }`.
 */
export const FORMS = {
  attackGroup: {
    params: fields({ targetId: ID, ...AIM, ...TOGETHER }),
    make(who, p) {
      const { id, category } = enemyGroup(who, p.targetId);
      return { groupId: id, ...aim(who, p, category) };
    },
  },
  attackUnit: {
    params: fields({ unitId: ID, ...AIM, ...TOGETHER }),
    make(who, p) {
      const { side, category } = findUnit(who.ctx.state, p.unitId);
      requireOther(who, side, 'unitId', p.unitId);
      return { unitId: p.unitId, ...aim(who, p, category) };
    },
  },
  attackScenery: {
    params: fields({ pos: POINT, ...AIM, ...TOGETHER }),
    make: (who, p) => ({ ...onMap(who, p.pos), ...aim(who, p, 'point', true) }),
  },
  bombPoint: {
    params: fields({ pos: POINT, ...AIM, ...TOGETHER }),
    make: (who, p) => ({ ...onMap(who, p.pos), ...aim(who, p, 'point') }),
  },
  bombRunway: {
    params: fields({ airbaseId: ID, ...AIM, ...TOGETHER }),
    make(who, p) {
      const { state, terrain } = who.ctx,
        side = airbaseSides(state)[p.airbaseId];
      if (terrain) findAirfield(terrain, p.airbaseId);
      else if (side === undefined) throw new Refusal('NOT_FOUND', { kind: 'airbase', id: p.airbaseId });
      requireOther(who, side, 'airbaseId', p.airbaseId);
      // the fields of the one script that was seen to drop its bombs on a runway: all of them, once, and no kind of weapon unless asked
      const { weaponType, ...how } = aim(who, { groupAttack: true, ...p }, 'runway', true);
      return { runwayId: p.airbaseId, ...how, expend: 'All', ...((p.weapon ?? 'auto') !== 'auto' && { weaponType }) };
    },
  },
  orbit: {
    params: fields({
      pattern: { enum: ['circle', 'raceTrack'] },
      'altM?': METRES,
      'speedKmh?': { type: 'number', minimum: 1, maximum: 3000 },
    }),
    make(who, { pattern, altM, speedKmh }) {
      const count = list(get(who.placement.table, 'route', 'points')).length;
      if (pattern === 'raceTrack' && who.index === count - 1) throw new Refusal('FEW_POINTS', { minimum: who.index + 2 });
      const altitude = altM ?? heightOf(who);
      if (altitude === null) throw new Refusal('NEED_HEIGHT', { index: who.index });
      return {
        pattern: pattern === 'circle' ? 'Circle' : 'Race-Track',
        altitude,
        speed: speedKmh === undefined ? get(who.point, 'speed') : speedKmh / KMH,
        ...(altM !== undefined && { altitudeEdited: true }),
        speedEdited: true, // else the editor puts its own speed in the place of that of the route
      };
    },
  },
  escort: {
    params: fields({
      targetId: ID,
      'engageWithinKm?': { type: 'number', minimum: 1, maximum: 250 },
      'targets?': TARGETS,
      'offsetM?': OFFSET,
      'untilIndex?': UNTIL_INDEX,
    }),
    make(who, { targetId, engageWithinKm = 60, targets, offsetM = USUAL_OFFSET, untilIndex }) {
      const usual = who.placement.category === 'plane' ? ['planes'] : ['air', 'groundUnits'];
      const where = beside(friendlyGroup(who, targetId), offsetM, untilIndex);
      return { ...where, engagementDistMax: engageWithinKm * 1000, ...lookFor(targets ?? usual) };
    },
  },
  follow: {
    params: fields({ targetId: ID, 'offsetM?': OFFSET, 'untilIndex?': UNTIL_INDEX }),
    make: (who, { targetId, offsetM = USUAL_OFFSET, untilIndex }) => beside(friendlyGroup(who, targetId), offsetM, untilIndex),
  },
  land: {
    params: fields({ pos: POINT, 'durationS?': SECONDS }),
    make: (who, { pos, durationS }) => ({
      ...whereToLand(who, pos),
      ...pause(durationS),
      combatLandingFlag: false,
      directionEnabled: false,
      direction: 0,
    }),
  },
  refuel: { params: fields({}), make: () => ({}) },
  pickUp: {
    params: fields({ groupIds: { type: 'array', minItems: 1, items: ID }, 'pos?': POINT }),
    make: (who, { groupIds, pos = placeOf(who.point) }) => ({
      ...whereToLand(who, pos),
      // DCS does not heed it: a flight that was told to wait for three minutes left as soon as its men were aboard
      ...pause(),
      groupsForEmbarking: troops(who, groupIds),
      distributionFlag: false,
      distribution: shares(who, groupIds),
      onStartMission: false,
    }),
  },
  dropOff: {
    params: fields({ groupIds: { type: 'array', minItems: 1, items: ID }, 'pos?': POINT }),
    make: (who, { groupIds, pos = placeOf(who.point) }) => ({ ...whereToLand(who, pos), groupsForEmbarking: troops(who, groupIds) }),
  },
  waitForTransport: {
    params: fields({ 'pos?': POINT, 'radiusM?': { type: 'number', minimum: 1, maximum: 2000 }, 'carrier?': NAME }),
    make(who, { pos = placeOf(who.point), radiusM = 200, carrier }) {
      if (carrier && !typeInfo(who.ctx.tables, 'helicopter', carrier))
        throw new Refusal('UNKNOWN_TYPE', { category: 'helicopter', type: carrier });
      return { ...onMap(who, pos), zoneRadius: radiusM, ...(carrier && { selectedType: carrier }) };
    },
  },
  fireAtPoint: {
    params: fields({
      pos: POINT,
      'radiusM?': { type: 'number', minimum: 0, maximum: 1000 },
      'rounds?': { type: 'integer', minimum: 1, maximum: 100 },
    }),
    make: (who, { pos, radiusM = 0, rounds }) => ({
      ...onMap(who, pos),
      zoneRadius: radiusM,
      templateId: '',
      expendQtyEnabled: rounds !== undefined,
      expendQty: rounds ?? 1,
      alt_type: 1,
      weaponType: GROUND_FIRE,
      ...(who.placement.category === 'vehicle' && { counterbattaryRadius: 0 }),
    }),
  },
  hold: { params: fields({}), make: ({ placement }) => (placement.category === 'vehicle' ? { templateId: '' } : {}) },
  engageGroup: {
    params: fields({ targetId: ID, 'weapon?': AIM['weapon?'], 'priority?': PRIORITY }),
    make(who, { targetId, weapon, priority = 1 }) {
      const { id, category } = enemyGroup(who, targetId);
      return { visible: false, groupId: id, priority, weaponType: aim(who, { weapon }, category).weaponType };
    },
  },
  engageInZone: {
    params: fields({ pos: POINT, radiusM: { type: 'number', minimum: 1, maximum: LONG_WAY_M }, targets: TARGETS, 'priority?': PRIORITY }),
    make: (who, { pos, radiusM, targets, priority = 0 }) => ({ ...onMap(who, pos), zoneRadius: radiusM, ...lookFor(targets), priority }),
  },
  engageTargets: {
    params: fields({ targets: TARGETS, 'maxDistanceKm?': FROM_ITS_WAY, 'priority?': PRIORITY }),
    make: (who, { targets, maxDistanceKm, priority = 0 }) => ({
      maxDistEnabled: maxDistanceKm !== undefined,
      maxDist: (maxDistanceKm ?? 15) * 1000,
      ...lookFor(targets),
      priority,
    }),
  },
  cap: { params: fields({}), make: () => engageLike('CAP') },
  sweep: { params: fields({}), make: () => engageLike('Fighter Sweep') },
  // the editor gives this one no distance: the flight goes for whatever it sees
  cas: {
    params: fields({ 'maxDistanceKm?': FROM_ITS_WAY }),
    make: (who, { maxDistanceKm: km }) => ({ ...engageLike('CAS'), ...(km && { maxDistEnabled: true, maxDist: km * 1000 }) }),
  },
  sead: { params: fields({}), make: () => engageLike('SEAD') },
  antiShip: { params: fields({}), make: () => engageLike('Antiship Strike') },
  tanker: { params: fields({}), make: () => ({}) },
  awacs: { params: fields({}), make: () => ({}) },
  fac: { params: fields({ 'laserCode?': LASER_CODE, ...RADIO }), make: controller },
  designate: {
    params: fields({ targetId: ID, 'laserCode?': LASER_CODE, ...RADIO }),
    make(who, params) {
      const how = controller(who, params),
        { id, category } = enemyGroup(who, params.targetId);
      return { groupId: id, weaponType: weaponNumber('auto', category, 'AFAC'), ...how };
    },
  },
  setFrequency: {
    params: fields({ mhz: { type: 'number', minimum: 0.1, maximum: 400 }, modulation: { enum: MODULATIONS } }),
    make({ ctx, placement: { category, table } }, { mhz, modulation }) {
      const type = get(table, 'units', 1, 'type');
      if (isAircraft(category) && !hasFrequency(ctx.tables, category, type, mhz))
        throw new Refusal('BAD_FREQUENCY', { type, bandsMhz: typeInfo(ctx.tables, category, type).bandsMhz });
      return { frequency: Math.round(mhz * MHZ), modulation: MODULATIONS.indexOf(modulation), power: 10 };
    },
  },
  tacan: {
    params: fields({
      channel: { type: 'integer', minimum: 1, maximum: 126 },
      band: { enum: ['X', 'Y'] },
      'callsign?': { type: 'string', pattern: '^[A-Za-z0-9]{1,5}$' },
    }),
    make: beacon,
  },
  icls: {
    params: fields({
      channel: { type: 'integer', minimum: 1, maximum: 20 },
      'callsign?': { type: 'string', pattern: '^[A-Za-z0-9]{1,5}$' },
    }),
    make: onShip('icls'),
  },
  link4: { params: fields({ mhz: { type: 'number', minimum: 225, maximum: 400 } }), make: onShip('link4') },
  acls: { params: fields({}), make: onShip('acls') },
  switchWaypoint: {
    params: fields({ toIndex: { type: 'integer', minimum: 0 } }),
    make(who, { toIndex }) {
      const to = otherPoint(who, toIndex),
        fromWaypointIndex = who.index + 1;
      return isAircraft(who.placement.category) ? { goToWaypointIndex: to, fromWaypointIndex } : { nWaypointIndx: to, fromWaypointIndex };
    },
  },
  runScript: { params: fields({ lua: { ...TEXT, minLength: 1 } }), make: (who, { lua }) => ({ command: lua }) },
};

// ---------------------------------------------------------------- a change of some params

/** The fields of DCS that each param stands for. A test tries them all: a param that writes more than this would lose what it changes. */
const WRITES = {
  targetId: ['groupId'],
  unitId: ['unitId'],
  airbaseId: ['runwayId'],
  pos: ['x', 'y'],
  weapon: ['weaponType'],
  fromDeg: ['directionEnabled', 'direction'],
  altM: ['altitudeEnabled', 'altitude', 'altitudeEdited'],
  groupAttack: ['groupAttack'],
  pattern: ['pattern'],
  speedKmh: ['speed', 'speedEdited'],
  engageWithinKm: ['engagementDistMax'],
  targets: ['targetTypes', 'noTargetTypes', 'value'],
  offsetM: ['pos'],
  untilIndex: ['lastWptIndex', 'lastWptIndexFlag', 'lastWptIndexFlagChangedManually'],
  durationS: ['durationFlag', 'duration'],
  groupIds: ['groupsForEmbarking', 'distribution', 'distributionFlag'],
  radiusM: ['zoneRadius'],
  carrier: ['selectedType'],
  rounds: ['expendQtyEnabled', 'expendQty'],
  priority: ['priority'],
  maxDistanceKm: ['maxDistEnabled', 'maxDist'],
  laserCode: ['designation', 'laserCode'],
  mhz: ['frequency'],
  modulation: ['modulation'],
  channel: ['channel', 'frequency'],
  band: ['modeChannel', 'system', 'frequency'],
  callsign: ['callsign', 'name'], // an ICLS keeps its own under `name`
  toIndex: ['goToWaypointIndex', 'nWaypointIndx'],
  lua: ['command'],
};
/** What goes with the target: the same weapon has another number, and the point where to leave the other flight is one of its route. */
const FOLLOWS = { targetId: ['weapon', 'untilIndex'], unitId: ['weapon'] };

/**
 * The fields of DCS to write when some params of a task change, and no other: a file holds more than we read (the number of passes, the
 * name of a controller). A field without a value goes away. `who` is where the task goes.
 * @param {Object} now  its params, as `entryView` reads them
 * @param {Object} changes  null for one that is left out from now on
 */
export function changedFields(who, job, now, changes) {
  const { params: schema, make } = FORMS[job],
    isKnown = (name) => Object.hasOwn(now, name) && !problemWith(schema.properties[name], now[name]);
  const following = Object.keys(changes)
    .flatMap((name) => FOLLOWS[name] ?? [])
    .filter((name) => schema.properties[name] && !Object.hasOwn(changes, name) && isKnown(name));
  // `untilIndex` is not kept: it counted in the route of the one before, so the new one is followed to its end
  const kept = [...schema.required, ...following.filter((name) => name !== 'untilIndex')].map((name) => [name, now[name]]),
    asked = Object.entries({ ...Object.fromEntries(kept), ...changes }).filter(([, value]) => value !== null),
    made = make(who, Object.fromEntries(asked));
  return Object.fromEntries([...Object.keys(changes), ...following].flatMap((name) => WRITES[name]).map((field) => [field, made[field]]));
}

/** Where a task stands, for the few that write it. */
export const placeFields = ({ index }, job) => (job === 'switchWaypoint' ? { fromWaypointIndex: index + 1 } : {});
