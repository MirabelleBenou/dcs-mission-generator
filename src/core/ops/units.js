/** The settings of a unit, and one more unit in a group. */
import { append, assign, get, list, setIn } from '../lua.js';
import { checkName, findGroup, findUnit, freeName, mapUnits, nextIds, originOf, saveGroup, touch, usedNames } from '../edit.js';
import { aircraftUnit, hasStock, usualRadio, vehicleUnit } from '../build.js';
import { nextCallsign, withCallsign } from '../callsigns.js';
import { hasFrequency, isAircraftStatic, requireAircraft, requireCrew, requireSeat, requireStatic, requireVehicle } from '../fitness.js';
import { isParked, pointsOf } from '../route.js';
import { forSearch, groundProblem, isRefused, requireGround } from '../ground.js';
import { offset } from '../geo.js';
import { ON_ROAD, isAircraft, isPlayer, placeOf } from '../kinds.js';
import { USUAL_SPACING_M, placesOf } from '../layout.js';
import { chooseStands, onStand, standOf } from '../stands.js';
import { groupById, groups } from '../views.js';
import { newPayload } from '../loadouts.js';
import { followed } from '../radios.js';
import { roleOf, withGroundActions, withTask } from '../tasks.js';
import { typeInfo } from '../tables.js';
import { defaultLivery, liveryWarnings } from '../liveries.js';
import { withoutRoom } from '../jobs.js';
import { Refusal } from '../refusal.js';
import { hasDeck, hullOf, requireApart, requireShip } from '../hulls.js';
import { requireAboard, requireDecks } from '../decks.js';
import { USUAL_SHIP_SPACING_M, shipUnit } from '../ships.js';
import { ID, NAME, POINT, REFUSALS, SKILL, TEXT, YES_NO, defineOp, fields } from './define.js';
import { withStock } from './add.js';
import { missionOf } from './flight.js';
import { rename } from './groups.js';
import { unitIn } from './place.js';

const LIMITS = { vehicle: 99, ship: 99, plane: 4, helicopter: 4, static: 1 };
const RINGS_M = [20, 40, 60, 90, 120];
/** The settings that mean something for some kinds of units only. */
const ONLY_FOR = { onboard: isAircraft, callsign: isAircraft, playerCanDrive: (category) => category === 'vehicle' };

// ---------------------------------------------------------------- another type

const typesOf = (table) => list(get(table, 'units')).map((unit) => get(unit, 'type'));
const isAlone = (table) => typesOf(table).length === 1;

/**
 * Refuses a type that the unit cannot become, as if it were put now; `isWhole`: the others of its flight become it too.
 * @returns {object} the fields that go with the type
 */
function fieldsOfType(ctx, { table, category, country }, unit, { type, skill, isWhole = false }) {
  if (category === 'ship') {
    requireShip(ctx, { type, country }, hullOf(unit));
    return { livery_id: undefined };
  }
  if (category === 'static') return { shape_name: undefined, mass: undefined, canCargo: undefined, ...requireStatic(ctx, { type }, null) };
  if (category === 'vehicle') {
    requireVehicle(ctx, { type, country, skill }, null);
    return { AddPropVehicle: undefined };
  }
  // a flight has one type; one of the file that has several already may change them one by one
  if (!isWhole && !isAlone(table) && new Set(typesOf(table)).size === 1) throw new Refusal('MIXED_FLIGHT', { type });
  const stand = isParked(table) ? standOf(ctx.terrain, get(pointsOf(table)[0], 'airdromeId'), placeOf(unit)) : null;
  requireAircraft(ctx, { category, type, country, skill, stand });
  const flightMhz = get(table, 'frequency'),
    { Radio, AddPropAircraft } = aircraftUnit(ctx.tables, { type, category, country, skill, headingDeg: 0, x: 0, y: 0, flightMhz });
  return { datalinks: undefined, Radio, AddPropAircraft };
}

/**
 * The table of a flight after the aircraft of `places` have another type: it does the same thing as before, with what the new type has for
 * it: a task, weapons, fuel and, unless a radio takes the old one, a frequency. When others keep their type, only these are armed again.
 */
function likeItsType(ctx, placement, table, places, { from, to }) {
  const { tables } = ctx,
    { id, category } = placement,
    ref = { kind: 'group', id },
    role = roleOf(get(table, 'task')) ?? undefined;
  const { task, loadout, warnings } = missionOf(ctx, { category, type: to, role }, ref),
    armed = places.reduce((next, at) => setIn(next, [...at, 'payload'], newPayload(tables, category, to, loadout)), table);
  if (places.length < typesOf(table).length) return { table: armed, warnings };
  const [old, now] = [from, to].map((type) => typeInfo(tables, category, type)),
    mhz = get(table, 'frequency'),
    tuned = now.frequencyMhz && now.frequencyMhz !== mhz && (mhz === old?.frequencyMhz || !hasFrequency(tables, category, to, mhz));
  const flying = withTask(ctx, { ...placement, table: armed }, task, { again: true });
  if (!tuned) return { table: flying, warnings };
  const said = { code: 'FREQUENCY_CHANGED', params: { frequencyMhz: now.frequencyMhz, type: to }, refs: [ref] };
  const retuned = places.reduce((next, at) => setIn(next, at, followed(tables, get(next, ...at), { from: mhz, to: now.frequencyMhz })),
    flying);
  return { table: assign(retuned, { frequency: now.frequencyMhz }), warnings: [...warnings, said] };
}

/** The table of a group with the changes of a unit, and what the group changes with it. */
function withUnit(ctx, placement, at, changes) {
  const { table, category, id } = placement,
    before = get(table, ...at),
    next = setIn(table, at, assign(before, changes)),
    [from, to] = [get(before, 'type'), changes.type ?? get(before, 'type')];
  if (from === to) return { table: next, warnings: [] };
  if (isAircraft(category)) return likeItsType(ctx, placement, next, [at], { from, to });
  return { table: category === 'vehicle' ? withGroundActions(next, id) : next, warnings: [] };
}

// ---------------------------------------------------------------- the settings

/** The table of a flight after one of its aircraft was given another callsign. */
function calledAs({ tables }, { category, country }, table, at, text) {
  const units = list(get(table, 'units')),
    said = units.map((unit) => get(unit, 'callsign')),
    next = withCallsign(tables, { category, country, type: get(units[at], 'type') }, said, at, text);
  return mapUnits(table, (_, i) => (next[i] === said[i] ? null : { callsign: next[i] }));
}

/** DCS lets two aircraft of a country have one number, but never gives it twice itself. */
function onboardWarnings(state, { country }, unitId, onboard) {
  const others = groups(state)
    .filter((group) => isAircraft(group.category) && group.country === country)
    .flatMap(({ units }) => units.filter((unit) => unit.id !== unitId && unit.onboard === onboard));
  const refs = others.map(({ id }) => ({ kind: 'unit', id }));
  return refs.length ? [{ code: 'ONBOARD_TAKEN', params: { onboard, country, name: others[0].name }, refs }] : [];
}

const NO_CABIN = { code: 'NO_CABIN', when: 'the flight takes men aboard, and DCS lets nobody climb aboard this type' };

/** A flight that already has such an aircraft may take another: nothing gets worse, and the check says it. */
function requireCabin({ tables }, placement, type) {
  const [cramped] = withoutRoom(tables, placement, [type]);
  if (cramped && !withoutRoom(tables, placement).length) throw new Refusal('NO_CABIN', { type, task: cramped.task });
}

const WRONG_DECK = { code: 'WRONG_PAD', when: 'a deck that does not take this type, of a flight or of the ship: `why` says which' };

export const setUnit = defineOp({
  name: 'set_unit',
  touches: true,
  summary: 'Changes the settings of a unit; what is not given stays. A callsign with a name, « Enfield12 », is that of its whole flight.',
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
    WRONG_DECK,
    NO_CABIN,
    REFUSALS.nameTaken,
    REFUSALS.notForCategory,
    REFUSALS.notFlyable,
    REFUSALS.wrongStand,
    REFUSALS.playerTaken,
    { code: 'UNKNOWN_SHAPE', when: 'a static whose shape we do not know: DCS would not load the mission' },
    { code: 'MIXED_FLIGHT', when: 'a flight of several aircraft has one type: `set_flight_type` changes them all' },
    { code: 'BAD_CALLSIGN', when: 'the flights of this country do not have such a callsign, or its last figure is not `place`' },
    REFUSALS.badGround,
  ],
  returns: { unit: 'the unit now, as in `groups(state)`' },
  run(ctx, { unitId, name, callsign, ...wanted }) {
    const placement = findUnit(ctx.state, unitId),
      { table, side, path } = placement,
      unit = unitIn(table, unitId),
      ref = { kind: 'unit', id: unitId };
    const at = ['units', list(get(table, 'units')).indexOf(unit) + 1],
      { type = get(unit, 'type') } = wanted,
      isNew = type !== get(unit, 'type');
    if (isNew && isAircraft(placement.category)) {
      requireCabin(ctx, placement, type);
      requireDecks(ctx, placement, type);
    }
    if (isNew && placement.category === 'ship') requireAboard(ctx, unitId, get(unit, 'type'), type);
    const changes = fieldsOf(ctx, placement, unit, { ...wanted, callsign, type, isNew });
    const { table: made, warnings } = withUnit(ctx, placement, at, changes),
      next = callsign === undefined ? made : calledAs(ctx, placement, made, at[1] - 1, callsign);
    let saved = saveGroup(ctx.state, placement, next);
    const isDeck = placement.category === 'ship' && isNew && hasDeck(ctx.tables, type);
    const needsStock = isDeck || hasStock(changes.category);
    if (needsStock && !get(saved.docs.warehouses?.root, 'warehouses', unitId)) saved = withStock(saved, unitId, side);
    const named = rename(saved, [...path, ...at], 'unit', ref, viewOf(ctx.state, table, unitId).name, name);
    const state = named.state === saved ? saved : touch(named.state, originOf(ctx.state, placement));
    const now = viewOf(state, table, unitId),
      strange = liveryWarnings(ctx.tables, type, wanted.livery, ref),
      twice = wanted.onboard === undefined ? [] : onboardWarnings(state, placement, unitId, now.onboard);
    return { state, changed: [ref], warnings: [...warnings, ...strange, ...twice, ...named.warnings], unit: now };
  },
});

/** A company that changes its tanks: each vehicle stays where it is, with its name and its skill. */
export const setGroupType = defineOp({
  name: 'set_group_type',
  touches: true,
  summary: 'Changes the type of the vehicles of a group, all of them or those of one type; each stays in its place.',
  input: fields({ groupId: ID, type: NAME, 'from?': NAME }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.unknownType,
    REFUSALS.notInCountry,
    { code: 'NOT_FOR_CATEGORY', when: 'anything but vehicles: `set_flight_type` is for a flight, `set_unit` for a ship or a static' },
    { code: 'NONE_OF_TYPE', when: 'no vehicle of the group has the type `from`' },
  ],
  returns: { unitIds: 'the vehicles that changed' },
  run(ctx, { groupId, type, from }) {
    const { category } = findGroup(ctx.state, groupId);
    if (category !== 'vehicle') throw new Refusal('NOT_FOR_CATEGORY', { field: 'type', category });
    const { units } = groupById(ctx.state, groupId),
      asked = units.filter((unit) => from === undefined || unit.type === from);
    if (!asked.length) throw new Refusal('NONE_OF_TYPE', { type: from });
    const unitIds = asked.filter((unit) => unit.type !== type).map(({ id }) => id),
      first = { state: ctx.state, changed: [], warnings: [] };
    const done = unitIds.reduce(({ state, changed, warnings }, unitId) => {
      const one = setUnit.run({ ...ctx, state }, { unitId, type });
      return { state: one.state, changed: [...changed, ...one.changed], warnings: [...warnings, ...one.warnings] };
    }, first);
    return { ...done, unitIds };
  },
});

export const setFlightType = defineOp({
  name: 'set_flight_type',
  touches: true,
  summary: 'Gives another type to all the aircraft of a flight: the same role, with the weapons, the livery and the radios of the new one.',
  input: fields({ groupId: ID, type: NAME }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.unknownType,
    REFUSALS.notInCountry,
    REFUSALS.notForCategory,
    REFUSALS.notFlyable,
    REFUSALS.wrongStand,
    WRONG_DECK,
    NO_CABIN,
  ],
  returns: { group: 'the flight now, as in `groups(state)`' },
  run(ctx, { groupId, type }) {
    const placement = findGroup(ctx.state, groupId),
      { table, category } = placement;
    if (!isAircraft(category)) throw new Refusal('NOT_FOR_CATEGORY', { field: 'type', category });
    const units = list(get(table, 'units')),
      from = typesOf(table).find((one) => one !== type),
      places = units.map((_, i) => ['units', i + 1]);
    if (!from) return { state: ctx.state, changed: [], warnings: [], group: groupById(ctx.state, groupId) };
    requireCabin(ctx, placement, type);
    requireDecks(ctx, placement, type);
    const given = (unit) => ({ type, skill: get(unit, 'skill'), isWhole: true });
    const next = mapUnits(table, (unit) => ({
      type,
      livery_id: usualLivery(ctx, placement, unit, type),
      ...fieldsOfType(ctx, placement, unit, given(unit)),
    }));
    const { table: made, warnings } = likeItsType(ctx, placement, next, places, { from, to: type }),
      state = saveGroup(ctx.state, placement, made);
    return { state, changed: [{ kind: 'group', id: groupId }], warnings, group: groupById(state, groupId) };
  },
});

/** The fields of the Lua table that the settings change, after what each of them must be. */
function fieldsOf(ctx, placement, unit, { type, isNew, skill, onboard, callsign, livery, playerCanDrive }) {
  const { category } = placement,
    given = { onboard, callsign, playerCanDrive },
    wrong = Object.keys(ONLY_FOR).find((field) => given[field] !== undefined && !ONLY_FOR[field](category));
  if (wrong) throw new Refusal('NOT_FOR_CATEGORY', { field: wrong, category });
  if (skill !== undefined) requireCrew(ctx.tables, category, type, skill);
  requireSeat(ctx, skill, get(unit, 'unitId'));
  return {
    ...(isNew && {
      type,
      livery_id: usualLivery(ctx, placement, unit, type),
      ...fieldsOfType(ctx, placement, unit, { type, skill: skill ?? get(unit, 'skill') }),
    }),
    ...(skill !== undefined && { skill, ...(!isNew && isAircraft(category) && seated(ctx, placement, unit, skill)) }),
    ...(onboard !== undefined && { onboard_num: onboard.padStart(3, '0') }),
    ...(livery !== undefined && { livery_id: livery || undefined }),
    ...(playerCanDrive !== undefined && { playerCanDrive }),
  };
}

/** What changes in an aircraft when a player takes it, or leaves it: its radios. Those that somebody set stay with the player. */
function seated({ tables }, { category, table }, unit, skill) {
  if (isPlayer(skill) === isPlayer(get(unit, 'skill'))) return {};
  const usual = () => usualRadio(tables, category, get(unit, 'type'), skill, get(table, 'frequency'));
  return { Radio: isPlayer(skill) ? (get(unit, 'Radio') ?? usual()) : undefined };
}

/** The livery of the new type of an aircraft; the vehicles and the buildings go without. */
function usualLivery({ tables }, { category, country, side }, unit, type) {
  return isAircraft(category) || isAircraftStatic(get(unit, 'category')) ? defaultLivery(tables, type, { country, side }) : undefined;
}

function viewOf(state, table, unitId) {
  return groupById(state, get(table, 'groupId')).units.find((unit) => unit.id === unitId);
}

// ---------------------------------------------------------------- one more unit

/** The place of one more vehicle: the next one of the layout, or behind the last; on free ground close by if that one is not free. */
function nextPlace(ctx, { units, meta, headingDeg }, road) {
  const last = units.at(-1),
    spacingM = meta?.spacingM ?? USUAL_SPACING_M;
  const next = meta?.formation
    ? placesOf(meta.formation, units.length + 1, units[0], headingDeg, spacingM).at(-1)
    : offset(last, last.headingDeg, -spacingM);
  const around = RINGS_M.flatMap((radius) => Array.from({ length: 8 }, (_, i) => offset(next, headingDeg + i * 45, radius)));
  const places = [next, ...around],
    { terrain } = forSearch(ctx),
    why = (on, place) => groundProblem(on, 'vehicle', place, { road });
  // a place without fault first; by hand, else the first that takes it all the same
  return places.find((place) => !why(terrain, place)) ?? places.find((place) => !isRefused(why(ctx.terrain, place), ctx.anyGround)) ?? next;
}

function newVehicle(ctx, { country }, view, { type, skill, pos, ...own }) {
  const last = view.units.at(-1),
    road = view.route[0]?.formation === ON_ROAD,
    place = pos ?? nextPlace(ctx, view, road);
  // a type that is there already is taken as it is, even if our tables do not know it
  if (type !== last.type) requireVehicle(ctx, { type, country, skill }, place, { road });
  else {
    if (skill !== undefined) requireCrew(ctx.tables, 'vehicle', type, skill);
    requireGround(ctx.terrain, 'vehicle', place, { road, anyGround: ctx.anyGround }, { type });
  }
  return vehicleUnit({ ...own, type, ...place, headingDeg: last.headingDeg, skill: skill ?? last.skill ?? 'Average' });
}

/** One more ship: the next one of the layout, or behind the last. */
function newShip(ctx, { country }, { units, meta }, { type, skill, pos, ...own }) {
  const last = units.at(-1),
    { headingDeg } = last,
    { formation, spacingM = USUAL_SHIP_SPACING_M } = meta ?? {};
  const place = pos ?? (formation ? placesOf(formation, units.length + 1, units[0], headingDeg, spacingM).at(-1)
    : offset(last, headingDeg, -spacingM));
  requireShip(ctx, { type, country }, { ...place, headingDeg });
  requireApart(ctx.tables, [...units, { type, ...place }]);
  return shipUnit(ctx.tables, { ...own, type, skill, ...place, headingDeg });
}

/** One more aircraft, like the last one: on the free stand that is closest, or beside it. */
function newAircraft(ctx, { table, category }, view, { type, skill, pos, id, name }) {
  const units = list(get(table, 'units')),
    last = units.at(-1),
    start = pointsOf(table)[0];
  if (type !== view.units[0].type) throw new Refusal('MIXED_FLIGHT', { type: view.units[0].type });
  if (skill !== undefined) requireCrew(ctx.tables, category, type, skill);
  requireSeat(ctx, skill ?? get(last, 'skill'));
  if (get(start, 'helipadId') !== undefined) throw new Refusal('NO_STAND', { airbaseId: null, type, wanted: 1, free: 0 });
  const onStands = isParked(table) && get(units[0], 'parking') !== undefined;
  const place = onStands
    ? onStand(chooseStands(ctx, get(start, 'airdromeId'), category, type, 1, { from: pos ?? view.units.at(-1) })[0])
    : (pos ?? offset(view.units.at(-1), view.headingDeg, -50, 50));
  return assign(last, {
    unitId: id,
    name,
    ...place,
    skill: skill ?? get(last, 'skill'),
    ...(skill !== undefined && seated(ctx, { category, table }, last, skill)),
    onboard_num: String(id).padStart(3, '0').slice(-3),
    callsign: nextCallsign(ctx.state, units),
    datalinks: undefined,
  });
}

export const addUnit = defineOp({
  name: 'add_unit',
  touches: true,
  summary: 'Adds one unit to a group, of the type given or of the last one, in its place in the layout.',
  input: fields({ groupId: ID, 'type?': NAME, 'pos?': POINT, 'skill?': SKILL, 'name?': NAME }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.unknownType,
    REFUSALS.notInCountry,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.nameTaken,
    REFUSALS.notFlyable,
    REFUSALS.playerTaken,
    { code: 'GROUP_FULL', when: '4 aircraft, 99 vehicles, 1 static' },
    { code: 'MIXED_FLIGHT', when: 'a flight has one type of aircraft' },
    { code: 'NO_STAND', when: 'no free stand is left for the flight' },
    { code: 'NO_TERRAIN_DATA', when: 'without a terrain, nobody knows where the stands are' },
    { code: 'TOO_TIGHT', when: 'two ships could touch as they turn' },
  ],
  returns: { unitId: 'id of the unit' },
  run(ctx, { groupId, type, pos, skill, name }) {
    const { state } = ctx,
      placement = findGroup(state, groupId),
      { table, category } = placement,
      view = groupById(state, groupId),
      used = usedNames(state);
    if (view.units.length >= LIMITS[category]) throw new Refusal('GROUP_FULL', { maximum: LIMITS[category] });
    if (name !== undefined) checkName('unit', name, used);
    const own = { id: nextIds(state).unit, name: name ?? freeName(`${view.name}-${view.units.length + 1}`, used.unit) },
      make = isAircraft(category) ? newAircraft : category === 'ship' ? newShip : newVehicle,
      unit = make(ctx, placement, view, { ...own, type: type ?? view.units.at(-1).type, pos, skill });
    const grown = setIn(table, ['units'], append(get(table, 'units'), unit)[0]),
      next = category === 'vehicle' ? withGroundActions(grown, groupId) : grown;
    const saved = saveGroup(state, placement, next),
      isDeck = category === 'ship' && hasDeck(ctx.tables, get(unit, 'type') ?? unit.type);
    return { state: isDeck ? withStock(saved, own.id, placement.side) : saved, changed: [{ kind: 'group', id: groupId }], unitId: own.id };
  },
});
