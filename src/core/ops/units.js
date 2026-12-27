/** The settings of a group and of its units, and one more unit. */
import { append, assign, get, list, setIn } from '../lua.js';
import { checkName, findGroup, findUnit, freeName, nextIds, saveGroup, usedNames } from '../edit.js';
import { setText } from '../dictionary.js';
import { aircraftUnit, callsignNames, hasStock, staticLook, vehicleUnit } from '../build.js';
import { withOrders } from '../orders.js';
import { isParked, pointsOf } from '../route.js';
import { groundProblem, requireGround } from '../ground.js';
import { offset } from '../geo.js';
import { USUAL_SPACING_M, placesOf } from '../layout.js';
import { referencesTo } from '../references.js';
import { chooseStands, onStand } from '../stands.js';
import { groupById } from '../views.js';
import { typeInfo } from '../tables.js';
import { withGroupMeta } from '../state.js';
import { Refusal } from '../refusal.js';
import { ID, NAME, ORDERS, PLAYER_SKILLS, POINT, REFUSALS, SKILL, TEXT, YES_NO, defineOp, fields } from './define.js';
import { requireType, withStock } from './add.js';
import { unitIn } from './place.js';

const LIMITS = { vehicle: 99, ship: 99, plane: 4, helicopter: 4, static: 1 };
const RINGS_M = [20, 40, 60, 90, 120];
const isAircraft = (category) => category === 'plane' || category === 'helicopter';

/** The fields of a group in the Lua table, by their name here, and the categories they mean something for. */
const GROUP_KEYS = {
  lateActivation: { key: 'lateActivation', for: ['vehicle', 'plane', 'helicopter', 'ship'] },
  visibleBefore: { key: 'visible', for: ['vehicle', 'ship'] },
  uncontrolled: { key: 'uncontrolled', for: ['plane', 'helicopter'] },
  hiddenOnMap: { key: 'hidden' },
  hiddenOnMfd: { key: 'hiddenOnMFD' },
  hiddenOnPlanner: { key: 'hiddenOnPlanner' },
  spawnChancePct: { key: 'probability', for: ['vehicle', 'plane', 'helicopter', 'ship'] },
  frequencyMhz: { key: 'frequency', for: ['plane', 'helicopter'] },
  modulation: { key: 'modulation', for: ['plane', 'helicopter'], value: (name) => ['AM', 'FM'].indexOf(name) },
};

/** A new name in the place of the old one, with a word when a script knew the old one. */
function rename(state, path, kind, ref, old, name) {
  if (name === undefined || name === old) return { state, warnings: [] };
  checkName(kind, name, usedNames(state));
  const files = referencesTo(state, [ref]).filter((r) => !r.breaks && r.field === old);
  return {
    state: setText(state, [...path, 'name'], name),
    warnings: files.map(({ by }) => ({ code: 'NAME_IN_SCRIPT', params: { by, name: old }, refs: [ref] })),
  };
}

/** Refuses a frequency that no radio of the aircraft has: DCS would not save the mission. */
function requireFrequency(tables, category, type, mhz) {
  const bands = typeInfo(tables, category, type)?.bandsMhz ?? [];
  if (bands.length && !bands.some(([low, high]) => mhz >= low && mhz <= high))
    throw new Refusal('BAD_FREQUENCY', { type, bandsMhz: bands });
}

export const setGroup = defineOp({
  name: 'set_group',
  summary: 'Changes the settings of a group; what is not given stays.',
  input: fields({
    groupId: ID,
    'name?': NAME,
    'frequencyMhz?': { type: 'number', minimum: 0.1, maximum: 1000 },
    'modulation?': { enum: ['AM', 'FM'] },
    'lateActivation?': YES_NO,
    'visibleBefore?': YES_NO,
    'uncontrolled?': YES_NO,
    'hiddenOnMap?': YES_NO,
    'hiddenOnMfd?': YES_NO,
    'hiddenOnPlanner?': YES_NO,
    'spawnChancePct?': { type: 'number', minimum: 0, maximum: 100 },
    'orders?': ORDERS,
    'locked?': YES_NO,
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.nameTaken,
    REFUSALS.notForCategory,
    { code: 'BAD_FREQUENCY', when: 'no radio of this aircraft has it; `bandsMhz` gives those it has' },
  ],
  returns: { group: 'the group now, as in `groups(state)`' },
  run(ctx, { groupId, name, locked, orders = {}, ...wanted }) {
    const placement = findGroup(ctx.state, groupId),
      { table, category, path } = placement,
      ref = { kind: 'group', id: groupId };
    const wrong = Object.keys(wanted).find((field) => GROUP_KEYS[field].for && !GROUP_KEYS[field].for.includes(category));
    if (wrong) throw new Refusal('NOT_FOR_CATEGORY', { field: wrong, category });
    if (wanted.frequencyMhz !== undefined) requireFrequency(ctx.tables, category, get(table, 'units', 1, 'type'), wanted.frequencyMhz);
    const changes = Object.entries(wanted).map(([field, value]) => [GROUP_KEYS[field].key, GROUP_KEYS[field].value?.(value) ?? value]);
    const ordered = withOrders(placement, orders),
      saved = saveGroup(ctx.state, placement, assign(ordered, Object.fromEntries(changes)));
    const { state: named, warnings } = rename(saved, path, 'group', ref, groupById(ctx.state, groupId).name, name);
    const renamed = named === saved ? named : withGroupMeta(named, groupId, { touched: true });
    const state = locked === undefined ? renamed : withGroupMeta(renamed, groupId, { locked });
    return { state, changed: [ref], warnings, group: groupById(state, groupId) };
  },
});

// ---------------------------------------------------------------- one unit

/** A callsign as it is said, « Enfield11 » or « 101 », in the form of the country. */
function callsignOf(tables, country, category, type, text) {
  const names = callsignNames(tables, country, category, type);
  if (!names) {
    if (!/^[1-9]\d{0,4}$/.test(text)) throw new Refusal('BAD_CALLSIGN', { callsign: text, names });
    return Number(text);
  }
  const [, name, flight, place] = /^(.+?)([1-9])([1-9])$/.exec(text) ?? [],
    rank = names.indexOf(name) + 1;
  if (!rank) throw new Refusal('BAD_CALLSIGN', { callsign: text, names });
  return { 1: rank, 2: Number(flight), 3: Number(place), name: text };
}

/** The fields that go with a type: another type makes the old livery, load and shape wrong. */
function changeType(ctx, { table, category, country }, unit, type) {
  if (category === 'static') return { type, livery_id: undefined, shape_name: undefined, ...staticLook(ctx.tables, type) };
  if (category === 'ship') throw new Refusal('KEPT_AS_IS', { kind: 'unit', id: get(unit, 'unitId'), why: 'ship' });
  requireType(ctx.tables, category, type, country);
  if (category === 'vehicle') return { type, livery_id: undefined, AddPropVehicle: undefined };
  if (list(get(table, 'units')).length > 1) throw new Refusal('MIXED_FLIGHT', { type });
  const fresh = aircraftUnit(ctx.tables, { type, category, headingDeg: 0, x: 0, y: 0 });
  return {
    type,
    livery_id: undefined,
    datalinks: undefined,
    Radio: undefined,
    AddPropAircraft: undefined,
    ...pick(fresh, ['payload', 'Radio', 'AddPropAircraft']),
  };
}

function pick(object, names) {
  return Object.fromEntries(names.filter((name) => object[name] !== undefined).map((name) => [name, object[name]]));
}

/** Refuses a player where nobody can sit. */
function requireSkill(tables, category, type, skill) {
  if (category === 'static') throw new Refusal('NOT_FOR_CATEGORY', { field: 'skill', category });
  if (PLAYER_SKILLS.includes(skill) && !typeInfo(tables, category, type)?.task) throw new Refusal('NOT_FLYABLE', { type });
}

export const setUnit = defineOp({
  name: 'set_unit',
  summary: 'Changes the settings of a unit; what is not given stays.',
  input: fields({
    unitId: ID,
    'type?': NAME,
    'skill?': SKILL,
    'name?': NAME,
    'onboard?': { type: 'string', pattern: '^\\d{1,3}$' },
    'callsign?': NAME,
    'livery?': TEXT,
    'playerCanDrive?': YES_NO,
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.unknownType,
    REFUSALS.notInCountry,
    REFUSALS.nameTaken,
    REFUSALS.notForCategory,
    { code: 'UNKNOWN_SHAPE', when: 'a static whose shape we do not know: DCS would not load the mission' },
    { code: 'MIXED_FLIGHT', when: 'a flight has one type of aircraft' },
    { code: 'NOT_FLYABLE', when: 'no player can fly this type' },
    { code: 'BAD_CALLSIGN', when: 'the flights of this country do not have such a callsign' },
    { code: 'KEPT_AS_IS', when: 'the type of a ship' },
  ],
  returns: { unit: 'the unit now, as in `groups(state)`' },
  run(ctx, { unitId, name, ...wanted }) {
    const placement = findUnit(ctx.state, unitId),
      { table, category, country, side, path } = placement,
      unit = unitIn(table, unitId),
      ref = { kind: 'unit', id: unitId };
    const { type = get(unit, 'type'), skill, onboard, callsign, livery, playerCanDrive } = wanted;
    const wrong =
      ['onboard', 'callsign'].find((field) => wanted[field] !== undefined && !isAircraft(category)) ??
      (playerCanDrive !== undefined && category !== 'vehicle' && 'playerCanDrive');
    if (wrong) throw new Refusal('NOT_FOR_CATEGORY', { field: wrong, category });
    if (skill !== undefined) requireSkill(ctx.tables, category, type, skill);
    const changes = {
      ...(type !== get(unit, 'type') && changeType(ctx, placement, unit, type)),
      ...(skill !== undefined && { skill }),
      ...(onboard !== undefined && { onboard_num: onboard.padStart(3, '0') }),
      ...(callsign !== undefined && { callsign: callsignOf(ctx.tables, country, category, type, callsign) }),
      ...(livery !== undefined && { livery_id: livery || undefined }),
      ...(playerCanDrive !== undefined && { playerCanDrive }),
    };
    const at = ['units', list(get(table, 'units')).indexOf(unit) + 1];
    let saved = saveGroup(ctx.state, placement, setIn(table, at, assign(unit, changes)));
    if (hasStock(changes.category) && !get(saved.docs.warehouses?.root, 'warehouses', unitId)) saved = withStock(saved, unitId, side);
    const { state: named, warnings } = rename(saved, [...path, ...at], 'unit', ref, viewOf(ctx.state, table, unitId).name, name);
    const state = named === saved ? named : withGroupMeta(named, get(table, 'groupId'), { touched: true });
    return { state, changed: [ref], warnings, unit: viewOf(state, table, unitId) };
  },
});

function viewOf(state, table, unitId) {
  return groupById(state, get(table, 'groupId')).units.find((unit) => unit.id === unitId);
}

// ---------------------------------------------------------------- one more unit

/** The place of one more unit: the next one of the layout, or behind the last; on free ground close by if that one is not free. */
function nextPlace(ctx, view, category) {
  const { units, meta, headingDeg } = view,
    last = units.at(-1),
    spacingM = meta?.spacingM ?? USUAL_SPACING_M;
  const next = meta?.formation
    ? placesOf(meta.formation, units.length + 1, units[0], headingDeg, spacingM).at(-1)
    : offset(last, last.headingDeg, -spacingM);
  const around = RINGS_M.flatMap((radius) => Array.from({ length: 8 }, (_, i) => offset(next, headingDeg + i * 45, radius)));
  const road = view.route[0]?.formation === 'On Road';
  return [next, ...around].find((place) => !groundProblem(ctx.terrain, category, place, { road })) ?? next;
}

/** One more aircraft: on the free stand that is closest, or beside the last one. */
function newAircraft(ctx, { table, category }, view, { unitId, name, skill, pos }) {
  const units = list(get(table, 'units')),
    lead = units[0],
    last = units.at(-1),
    type = get(lead, 'type'),
    airbaseId = get(pointsOf(table)[0], 'airdromeId');
  if (get(pointsOf(table)[0], 'helipadId') !== undefined) throw new Refusal('NO_STAND', { airbaseId: null, type, wanted: 1, free: 0 });
  const place =
    isParked(table) && get(lead, 'parking') !== undefined
      ? onStand(chooseStands(ctx, airbaseId, category, type, 1, { from: pos ?? view.units.at(-1) })[0])
      : (pos ?? offset(view.units.at(-1), view.headingDeg, -50, 50));
  const callsign = get(last, 'callsign'),
    number = units.length + 1;
  return assign(last, {
    unitId,
    name,
    ...place,
    skill: skill ?? get(last, 'skill'),
    onboard_num: String(unitId).padStart(3, '0').slice(-3),
    callsign:
      typeof callsign === 'number'
        ? callsign + 1
        : { 1: get(callsign, 1) ?? 1, 2: get(callsign, 2) ?? 1, 3: number, name: `${String(get(callsign, 'name')).slice(0, -1)}${number}` },
    datalinks: undefined,
  });
}

export const addUnit = defineOp({
  name: 'add_unit',
  summary: 'Adds one unit to a group, of the type given or of the last one, in its place in the layout.',
  input: fields({ groupId: ID, 'type?': NAME, 'pos?': POINT, 'skill?': SKILL, 'name?': NAME }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.unknownType,
    REFUSALS.notInCountry,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.nameTaken,
    { code: 'GROUP_FULL', when: '4 aircraft, 99 vehicles, 1 static' },
    { code: 'MIXED_FLIGHT', when: 'a flight has one type of aircraft' },
    { code: 'NO_STAND', when: 'no free stand is left for the flight' },
    { code: 'NO_TERRAIN_DATA', when: 'without a terrain, nobody knows where the stands are' },
    { code: 'NOT_FLYABLE', when: 'no player can fly this type' },
    { code: 'KEPT_AS_IS', when: 'a group of ships' },
  ],
  returns: { unitId: 'id of the unit' },
  run(ctx, { groupId, type, pos, skill, name }) {
    const { state, tables } = ctx,
      placement = findGroup(state, groupId),
      { table, category, country } = placement,
      view = groupById(state, groupId);
    if (view.units.length >= LIMITS[category]) throw new Refusal('GROUP_FULL', { maximum: LIMITS[category] });
    if (category === 'ship') throw new Refusal('KEPT_AS_IS', { kind: 'group', id: groupId, why: 'ship' });
    const last = view.units.at(-1),
      wanted = type ?? last.type,
      unitId = nextIds(state).unit,
      used = usedNames(state);
    if (name !== undefined) checkName('unit', name, used);
    if (skill !== undefined) requireSkill(tables, category, wanted, skill);
    const unitName = name ?? freeName(`${view.name}-${view.units.length + 1}`, used.unit);
    let unit;
    if (isAircraft(category)) {
      if (wanted !== view.units[0].type) throw new Refusal('MIXED_FLIGHT', { type: view.units[0].type });
      unit = newAircraft(ctx, placement, view, { unitId, name: unitName, skill, pos });
    } else {
      if (type !== undefined) requireType(tables, category, type, country);
      const place = pos ?? nextPlace(ctx, view, category),
        road = view.route[0]?.formation === 'On Road';
      requireGround(ctx.terrain, category, place, { road }, { type: wanted });
      unit = vehicleUnit({
        id: unitId,
        name: unitName,
        type: wanted,
        ...place,
        headingDeg: last.headingDeg,
        skill: skill ?? last.skill ?? 'Average',
      });
    }
    const next = saveGroup(state, placement, setIn(table, ['units'], append(get(table, 'units'), unit)[0]));
    return { state: next, changed: [{ kind: 'group', id: groupId }], unitId };
  },
});
