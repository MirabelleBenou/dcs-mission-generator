/** Putting a flight in the mission: on its stands, on a runway, on the ground or in the air. */
import { fromJS, get } from '../lua.js';
import { insertGroup, nextIds } from '../edit.js';
import { aircraftUnit, callsigns, flightGroup } from '../build.js';
import { USUAL, newPoint, pointFields } from '../route.js';
import { requireGround, requireInside } from '../ground.js';
import { befriend, chooseStands, findAirfield, onStand } from '../stands.js';
import { headingTo, offset } from '../geo.js';
import { typeInfo } from '../tables.js';
import { ROLES, automaticActions } from '../tasks.js';
import { assignment } from '../loadouts.js';
import { clock } from '../views.js';
import { Refusal } from '../refusal.js';
import { DEGREES, ID, META, NAME, POINT, REFUSALS, SIDE, WAYPOINT, YES_NO, defineOp, fields } from './define.js';
import { newNames, requireType, routed } from './add.js';

const MAX_FLIGHT = 4;
const KMH = 3.6;
const AIR_GAP_M = 50; // between two aircraft that start in the air
const GROUND_GAP_M = 10; // between the tips of two that start on the ground
const STARTS = {
  parkingCold: { type: 'TakeOffParking', action: 'From Parking Area' },
  parkingHot: { type: 'TakeOffParkingHot', action: 'From Parking Area Hot' },
  runway: { type: 'TakeOff', action: 'From Runway' },
  groundCold: { type: 'TakeOffGround', action: 'From Ground Area' },
  groundHot: { type: 'TakeOffGroundHot', action: 'From Ground Area Hot' },
  air: { type: 'Turning Point', action: 'Turning Point' },
};
const FROM_BASE = ['parkingCold', 'parkingHot', 'runway'];

/** Plane or helicopter? Refused: UNKNOWN_TYPE. */
export function aircraftCategory(tables, type) {
  const category = ['plane', 'helicopter'].find((c) => typeInfo(tables, c, type));
  if (!category) throw new Refusal('UNKNOWN_TYPE', { type });
  return category;
}

/** Where each aircraft of a flight starts, and the first point of the route. */
function startOf(ctx, category, { type, count, start, airbaseId, stands, pos, headingDeg, route }) {
  const onBase = FROM_BASE.includes(start),
    field = onBase ? findAirfield(ctx.terrain, airbaseId) : null;
  if (start === 'runway')
    return { places: Array(count).fill({ x: field.x, y: field.y, alt: 0, alt_type: 'BARO', speed: 0 }), tie: { airdromeId: field.id } };
  if (onBase)
    return { places: chooseStands(ctx, airbaseId, category, type, count, { names: stands }).map(onStand), tie: { airdromeId: field.id } };
  const { altM, altRef, speedKmh } = USUAL[category],
    air = start === 'air';
  const level = air
    ? { alt: altM, alt_type: altRef === 'AGL' ? 'RADIO' : 'BARO', speed: speedKmh / KMH }
    : { alt: 0, alt_type: 'BARO', speed: 0 };
  const beside = (typeInfo(ctx.tables, category, type).sizeM?.[1] ?? 0) + GROUND_GAP_M;
  const places = Array.from({ length: count }, (_, i) => ({
    ...offset(pos, headingDeg, air ? -i * AIR_GAP_M : 0, i * (air ? AIR_GAP_M : beside)),
    ...level,
  }));
  for (const place of places) {
    if (air) requireInside(ctx.terrain, place);
    else requireGround(ctx.terrain, 'static', place, { aircraft: true }, { type });
  }
  return { places, tie: air && route.length ? pointFields(ctx, category, levelOf(route[0])) : {} };
}

/** A flight that starts in the air starts at the height and the speed of its first leg. */
function levelOf({ altM, altRef, speedKmh }) {
  return { ...(altM !== undefined && { altM }), ...(altRef && { altRef }), ...(speedKmh !== undefined && { speedKmh }) };
}

function requireStart({ start, airbaseId, stands, pos, count, route }) {
  if (FROM_BASE.includes(start) && airbaseId === undefined) throw new Refusal('NEED_AIRBASE', { start });
  if (!FROM_BASE.includes(start) && !pos) throw new Refusal('NEED_POSITION', { start });
  if (stands && (stands.length !== count || new Set(stands).size !== count))
    throw new Refusal('BAD_VALUE', { field: 'stands', minItems: count, maxItems: count });
  if (start === 'air' && !route.length) throw new Refusal('FEW_POINTS', { minimum: 1 });
}

/** The units of a new flight, its name and its first point. */
function aircraft(ctx, category, input) {
  const { country, type, count, player, start, pos, route, name, callsign, task, loadout } = input,
    { state, tables } = ctx;
  const headingDeg = input.headingDeg ?? (route.length && pos ? headingTo(pos, route[0].pos) : 0);
  const { places, tie } = startOf(ctx, category, { ...input, headingDeg }),
    firstId = nextIds(state).unit;
  const called = callsigns(tables, state, { country, type, category, count }, callsign);
  const made = called[0].name?.slice(0, -1) ?? typeInfo(tables, category, type).name ?? type;
  const names = newNames(state, name, made, Array(count).fill(undefined)),
    { x, y, alt, alt_type, speed } = places[0];
  const orders = { id: 'ComboTask', params: { tasks: automaticActions(ctx, { category, type, country, task }) } };
  const first = newPoint({ x, y, alt, alt_type, speed, ...STARTS[start], ETA_locked: true, ...tie, task: orders });
  const level = { alt: get(first, 'alt'), alt_type: get(first, 'alt_type'), speed: get(first, 'speed') };
  const units = places.map((place, i) => {
    const id = firstId + i,
      onboard = String(id).padStart(3, '0').slice(-3),
      skill = player ? 'Client' : 'High';
    const own = { id, name: names.units[i], type, category, headingDeg, skill, onboard, callsign: called[i], loadout };
    return aircraftUnit(tables, { ...own, x: place.x, y: place.y, place: { ...place, ...level } });
  });
  return { name: names.name, units, first };
}

/**
 * What a new flight is for: `{ role, task, loadout, warnings }`. Players go on a strike unless it is said otherwise, the others do what
 * their type usually does. Said: a role that the type cannot take, and a type for which we have no weapon.
 */
function missionOf({ state, tables }, category, { type, player, role }, ref) {
  const year = Number(clock(state).date.slice(0, 4)),
    given = assignment(tables, { category, type, role: role ?? (player ? 'strike' : undefined), year });
  const said = (code, params) => ({ code, params: { type, ...params }, refs: [ref] });
  return {
    ...given,
    warnings: [
      ...(role !== undefined && given.role !== role ? [said('OTHER_ROLE', { wanted: role, role: given.role })] : []),
      ...(given.loadout === null ? [said('NO_LOADOUT', { role: given.role })] : []),
    ],
  };
}

export const addFlight = defineOp({
  name: 'add_flight',
  summary: 'Puts a flight on the map, of players or not, with the weapons and the orders of its role.',
  input: fields({
    side: SIDE,
    country: NAME,
    type: NAME,
    count: { type: 'integer', minimum: 1, maximum: MAX_FLIGHT },
    player: YES_NO,
    start: { enum: Object.keys(STARTS) },
    'airbaseId?': ID,
    'stands?': { type: 'array', minItems: 1, items: NAME },
    'pos?': POINT,
    'headingDeg?': DEGREES,
    'route?': { type: 'array', items: WAYPOINT },
    'name?': NAME,
    'callsign?': NAME,
    'lateActivation?': YES_NO,
    'role?': { enum: ROLES },
    'meta?': META,
  }),
  refuses: [
    REFUSALS.unknownType,
    REFUSALS.unknownCountry,
    REFUSALS.notInCountry,
    REFUSALS.otherSide,
    REFUSALS.nameTaken,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.noTime,
    REFUSALS.speedAndTime,
    REFUSALS.notFound,
    { code: 'NOT_FLYABLE', when: 'no player can fly this type' },
    { code: 'NEED_AIRBASE', when: 'a start from a stand or a runway, without `airbaseId`' },
    { code: 'NEED_POSITION', when: 'a start on the ground or in the air, without `pos`' },
    { code: 'NO_TERRAIN_DATA', when: 'without a terrain, nobody knows where the stands are' },
    { code: 'NO_STAND', when: 'not enough free stands that fit' },
    { code: 'STAND_TAKEN', when: 'an aircraft is on this stand' },
    { code: 'WRONG_STAND', when: 'the stand is for another kind of aircraft, or too small' },
    { code: 'AIRBASE_NOT_FRIENDLY', when: 'the airfield belongs to the other side' },
    { code: 'FEW_POINTS', when: 'a start in the air without a second point to fly to' },
    { code: 'BAD_CALLSIGN', when: 'the flights of this country do not have such a callsign' },
    { code: 'NO_FREE_CALLSIGN', when: 'every callsign of this country is taken' },
  ],
  returns: {
    groupId: 'id of the group',
    unitIds: 'ids of its units',
    stands: 'the names of the stands, or null',
    role: 'the role it has',
    loadout: 'the id of its loadout, or null',
  },
  run(ctx, input) {
    const { side, country, type, player, start, airbaseId, route = [], lateActivation, meta } = input;
    const { tables, state } = ctx,
      category = aircraftCategory(tables, type),
      ref = { kind: 'group', id: nextIds(state).group };
    requireType(tables, category, type, country);
    if (player && !typeInfo(tables, category, type).task) throw new Refusal('NOT_FLYABLE', { type });
    requireStart({ ...input, route });
    const base = FROM_BASE.includes(start) ? befriend(state, airbaseId, side) : { state, joined: false };
    const { role, task, loadout, warnings } = missionOf(ctx, category, input, ref);
    const { name, units, first } = aircraft(ctx, category, { ...input, route, task, loadout });
    const group = flightGroup(tables, { id: ref.id, name, category, type, task, units, start: first, lateActivation });
    const table = routed(ctx, category, fromJS(group), route),
      stands = units.map((unit) => unit.parking_id);
    const refs = [{ kind: 'airbase', id: airbaseId }];
    return {
      state: insertGroup(ctx, base.state, { side, country, category }, table, { source: 'placed', role: 'placed', ...meta }),
      groupId: ref.id,
      unitIds: units.map((unit) => unit.unitId),
      stands: stands[0] === undefined ? null : stands,
      role,
      loadout: loadout?.id ?? null,
      changed: [ref],
      warnings: [...(base.joined ? [{ code: 'AIRBASE_JOINED_SIDE', params: { airbaseId, side }, refs }] : []), ...warnings],
    };
  },
});
