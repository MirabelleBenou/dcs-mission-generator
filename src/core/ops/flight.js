/** Putting a flight in the mission: on its stands, on a runway, on the ground or in the air. */
import { fromJS } from '../lua.js';
import { insertGroup, nextIds } from '../edit.js';
import { aircraftUnit, flightGroup } from '../build.js';
import { callsignsOfFlight } from '../callsigns.js';
import { requireAircraft } from '../fitness.js';
import { USUAL, newPoint, pointFields } from '../route.js';
import { requireGround, requireInside } from '../ground.js';
import { befriend, chooseStands, findAirfield, onStand } from '../stands.js';
import { headingTo, offset } from '../geo.js';
import { KMH } from '../kinds.js';
import { typeInfo } from '../tables.js';
import { ROLES, automaticActions } from '../tasks.js';
import { assignment } from '../loadouts.js';
import { clock } from '../views.js';
import { Refusal } from '../refusal.js';
import { DEGREES, ID, META, NAME, POINT, REFUSALS, SIDE, WAYPOINT, YES_NO, defineOp, fields } from './define.js';
import { newNames, routed } from './add.js';

const MAX_FLIGHT = 4;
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
const FROM_GROUND = ['groundCold', 'groundHot'];
const ON_THE_GROUND = { alt: 0, alt_type: 'BARO', speed: 0 };

/** Plane or helicopter? Refused: UNKNOWN_TYPE. */
export function aircraftCategory(tables, type) {
  const category = ['plane', 'helicopter'].find((c) => typeInfo(tables, c, type));
  if (!category) throw new Refusal('UNKNOWN_TYPE', { type });
  return category;
}

/** Refuses a start that lacks what it needs, or that is given what it would not follow. */
function requireStart({ start, airbaseId, stands, pos, count, route, headingDeg }) {
  if (FROM_BASE.includes(start) && airbaseId === undefined) throw new Refusal('NEED_AIRBASE', { start });
  if (!FROM_BASE.includes(start) && !pos) throw new Refusal('NEED_POSITION', { start });
  if (stands && stands.length !== count) throw new Refusal('BAD_VALUE', { field: 'stands', minItems: count, maxItems: count });
  if (start === 'air' && !route.length) throw new Refusal('FEW_POINTS', { minimum: 1 });
  if (headingDeg !== undefined && route.length && !FROM_GROUND.includes(start)) throw new Refusal('HEADING_FROM_ROUTE', { start });
}

/** The height and the speed at the start: those of the first leg, for a flight that starts in the air. */
function levelAtStart(ctx, { category, start, route }) {
  if (start !== 'air') return ON_THE_GROUND;
  const { altM, altRef, speedKmh } = { ...USUAL[category], ...given(route[0], ['altM', 'altRef', 'speedKmh']) },
    { alt, alt_type } = pointFields(ctx, category, { altM, altRef });
  return { alt, alt_type, speed: speedKmh / KMH };
}

const given = (from, names) => Object.fromEntries(names.filter((name) => from[name] !== undefined).map((name) => [name, from[name]]));

/** Where each aircraft of a flight starts: `{ x, y }`, with the fields of its stand if it has one. */
function placesOf(ctx, { category, type, count, start, airbaseId, stands, pos, headingDeg }) {
  if (start === 'runway') {
    const { x, y } = findAirfield(ctx.terrain, airbaseId);
    return Array(count).fill({ x, y });
  }
  if (FROM_BASE.includes(start)) return chooseStands(ctx, airbaseId, category, type, count, { names: stands }).map(onStand);
  const air = start === 'air',
    beside = air ? AIR_GAP_M : (typeInfo(ctx.tables, category, type).sizeM?.[1] ?? 0) + GROUND_GAP_M;
  const places = Array.from({ length: count }, (_, i) => offset(pos, headingDeg, air ? -i * AIR_GAP_M : 0, i * beside));
  for (const place of places) {
    if (air) requireInside(ctx.terrain, place);
    else requireGround(ctx.terrain, 'static', place, { aircraft: true }, { type });
  }
  return places;
}

/** The aircraft of a new flight and its first point, as the tables that `flightGroup` takes. */
function buildFlight(ctx, flight, places) {
  const { state, tables } = ctx,
    { category, type, country, count, start, airbaseId, headingDeg, skill, name, callsign, task, loadout } = flight;
  const firstId = nextIds(state, count).unit,
    level = levelAtStart(ctx, flight),
    called = callsignsOfFlight(tables, state, flight, callsign);
  const made = called[0].name?.slice(0, -1) ?? typeInfo(tables, category, type).name ?? type,
    names = newNames(state, name, made, Array(count).fill(undefined));
  const units = places.map((place, i) => {
    const id = firstId + i,
      onboard = String(id).padStart(3, '0').slice(-3);
    const own = { id, name: names.units[i], type, category, country, headingDeg, skill, onboard, callsign: called[i], loadout };
    return aircraftUnit(tables, { ...own, x: place.x, y: place.y, place: { ...place, ...level } });
  });
  const { x, y } = places[0],
    base = FROM_BASE.includes(start) ? { airdromeId: airbaseId } : {},
    orders = { id: 'ComboTask', params: { tasks: automaticActions(ctx, { category, type, country, task }) } };
  return { name: names.name, units, start: newPoint({ x, y, ...level, ...STARTS[start], ETA_locked: true, ...base, task: orders }) };
}

/**
 * What a flight is for: `{ role, task, loadout, warnings }`. Without a `role`, the `usual` one, else that of the type. Said: a role
 * that the type cannot take, and a type for which we have no weapon.
 */
export function missionOf({ state, tables }, { category, type, role, usual }, ref) {
  const year = Number(clock(state).date.slice(0, 4)),
    given = assignment(tables, { category, type, role: role ?? usual, year });
  const say = (code, params) => ({ code, params: { type, ...params }, refs: [ref] });
  return {
    ...given,
    warnings: [
      ...(role !== undefined && given.role !== role ? [say('OTHER_ROLE', { wanted: role, role: given.role })] : []),
      ...(given.loadout === null ? [say('NO_LOADOUT', { role: given.role })] : []),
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
    'role?': { enum: ROLES },
    'name?': NAME,
    'callsign?': NAME,
    'lateActivation?': YES_NO,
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
    REFUSALS.notFlyable,
    REFUSALS.wrongStand,
    { code: 'NEED_AIRBASE', when: 'a start from a stand or a runway, or a point that lands, without `airbaseId`' },
    { code: 'NEED_POSITION', when: 'a start on the ground or in the air, without `pos`' },
    { code: 'NO_TERRAIN_DATA', when: 'without a terrain, nobody knows where the stands are' },
    { code: 'NO_STAND', when: 'not enough free stands that fit' },
    { code: 'STAND_TAKEN', when: 'an aircraft is on this stand' },
    { code: 'AIRBASE_NOT_FRIENDLY', when: 'the airfield belongs to the other side' },
    { code: 'FEW_POINTS', when: 'a start in the air without a second point to fly to' },
    { code: 'HEADING_FROM_ROUTE', when: 'a heading and a route: only a flight that starts on the ground keeps its own heading' },
    { code: 'BAD_CALLSIGN', when: 'the flights of this country do not have such a callsign' },
  ],
  returns: {
    groupId: 'id of the group',
    unitIds: 'ids of its units',
    stands: 'the names of the stands, or null',
    role: 'the role it has',
    loadout: 'the id of its loadout, or null',
  },
  run(ctx, input) {
    const { side, country, type, player, start, airbaseId, route = [], pos, lateActivation, meta } = input;
    const { tables, state } = ctx,
      category = aircraftCategory(tables, type),
      flight = { ...input, category, route, skill: player ? 'Client' : 'High' };
    requireStart(flight);
    requireAircraft(ctx, flight);
    const base = FROM_BASE.includes(start) ? befriend(state, airbaseId, side) : { state, joined: false };
    const ref = { kind: 'group', id: nextIds(state).group },
      usual = player ? 'strike' : undefined,
      { role, task, loadout, warnings } = missionOf(ctx, { category, type, role: input.role, usual }, ref);
    const headingDeg = input.headingDeg ?? (route.length && pos ? headingTo(pos, route[0].pos) : 0),
      ready = { ...flight, headingDeg, task, loadout },
      { name, units, start: first } = buildFlight(ctx, ready, placesOf(ctx, ready)),
      group = flightGroup(tables, { id: ref.id, name, category, type, task, units, start: first, lateActivation });
    const table = routed(ctx, category, fromJS(group), route),
      notes = { source: 'placed', role: 'placed', ...meta };
    return {
      state: insertGroup(ctx, base.state, { side, country, category }, table, notes),
      groupId: ref.id,
      unitIds: units.map((unit) => unit.unitId),
      stands: units[0].parking_id === undefined ? null : units.map((unit) => unit.parking_id),
      role,
      loadout: loadout?.id ?? null,
      changed: [ref],
      warnings: [
        ...(base.joined ? [{ code: 'AIRBASE_JOINED_SIDE', params: { airbaseId, side }, refs: [{ kind: 'airbase', id: airbaseId }] }] : []),
        ...warnings,
      ],
    };
  },
});
