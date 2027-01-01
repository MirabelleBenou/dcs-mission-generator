/** Putting a flight in the mission: on its stands, on a runway, on the ground or in the air. */
import { fromJS } from '../lua.js';
import { option } from '../entries.js';
import { insertGroup, nextIds } from '../edit.js';
import { aircraftUnit, flightGroup } from '../build.js';
import { callsignsOfFlight } from '../callsigns.js';
import { requireAircraft, requireSeat } from '../fitness.js';
import { newPoint } from '../route.js';
import { befriend } from '../stands.js';
import { STARTS, START_REFUSALS, deckWarnings, lateWarnings, levelAtStart, placesOf, requireStart, tieOf } from '../starts.js';
import { headingTo } from '../geo.js';
import { PLAYER_SKILLS } from '../kinds.js';
import { typeInfo } from '../tables.js';
import { ROLES, automaticActions } from '../tasks.js';
import { assignment } from '../loadouts.js';
import { defaultLivery, liveryWarnings } from '../liveries.js';
import { clock } from '../views.js';
import { Refusal } from '../refusal.js';
import { DEGREES, ID, META, NAME, POINT, REFUSALS, SECONDS, SIDE, TEXT, WAYPOINT, YES_NO, defineOp, fields } from './define.js';
import { newNames, routed } from './add.js';

const MAX_FLIGHT = 4;

/** Plane or helicopter? Refused: UNKNOWN_TYPE. */
export function aircraftCategory(tables, type) {
  const category = ['plane', 'helicopter'].find((c) => typeInfo(tables, c, type));
  if (!category) throw new Refusal('UNKNOWN_TYPE', { type });
  return category;
}

/** What DCS calls a flight that has nothing to do but go its way, and what it is told then: no shot, no swerve, no radar. */
const NOTHING_TO_DO = { role: null, task: 'Nothing', loadout: null, warnings: [] },
  PEACEFUL = [option(0, 4), option(1, 0), option(3, 0)].map((one, i) => ({ number: i + 1, auto: false, enabled: true, ...one }));

const given = (from, names) => Object.fromEntries(names.filter((name) => from?.[name] !== undefined).map((name) => [name, from[name]]));

/** The aircraft of a new flight and its first point, as the tables that `flightGroup` takes. */
function buildFlight(ctx, flight, places) {
  const { state, tables } = ctx,
    { category, type, country, count, start, headingDeg, skills, name, callsign, task, loadout } = flight,
    livery = flight.livery ?? defaultLivery(tables, type, flight);
  const firstId = nextIds(state, count).unit,
    level = levelAtStart(ctx, { ...flight, level: given(flight.route[0], ['altM', 'altRef', 'speedKmh']) }),
    called = callsignsOfFlight(tables, state, flight, callsign);
  const made = called[0].name?.slice(0, -1) ?? typeInfo(tables, category, type).name ?? type,
    names = newNames(state, name, made, Array(count).fill(undefined));
  const units = places.map((place, i) => {
    const id = firstId + i,
      onboard = String(id).padStart(3, '0').slice(-3);
    const own = {
      id,
      name: names.units[i],
      type,
      category,
      country,
      headingDeg,
      skill: skills[i],
      onboard,
      callsign: called[i],
      loadout,
      livery,
    };
    const unit = aircraftUnit(tables, { ...own, x: place.x, y: place.y, place: { ...place, ...level } });
    return flight.peaceful ? { ...unit, payload: { ...unit.payload, gun: 0 } } : unit;
  });
  const { x, y } = places[0],
    actions = flight.peaceful ? PEACEFUL : automaticActions(ctx, { category, type, country, task }),
    orders = { id: 'ComboTask', params: { tasks: actions } };
  return {
    name: names.name,
    units,
    start: newPoint({ x, y, ...level, ...STARTS[start], ETA: flight.startS ?? 0, ETA_locked: true, ...tieOf(flight), task: orders }),
  };
}

/**
 * What a flight is for: `{ role, task, loadout, warnings }`. Without a `role`, the `usual` one, else that of the type. Said: a role that
 * the type cannot take, and a type for which we have no weapon.
 */
export function missionOf({ state, tables }, { category, type, role, usual, anyYear }, ref) {
  const year = Number(clock(state).date.slice(0, 4)),
    given = assignment(tables, { category, type, role: role ?? usual, year, anyYear });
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
    'seat?': { enum: PLAYER_SKILLS },
    start: { enum: Object.keys(STARTS) },
    'airbaseId?': ID,
    'padId?': ID,
    'stands?': { type: 'array', minItems: 1, items: NAME },
    'pos?': POINT,
    'headingDeg?': DEGREES,
    'startS?': SECONDS,
    'route?': { type: 'array', items: WAYPOINT },
    'role?': { enum: ROLES },
    'anyYear?': YES_NO, // the role stands although its weapons are of a later year
    'peaceful?': YES_NO, // it goes its way: no weapon, no task, no radar, and it does not swerve
    'name?': NAME,
    'callsign?': NAME,
    'livery?': TEXT,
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
    REFUSALS.playerTaken,
    ...START_REFUSALS,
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
    const { side, country, type, count, player, seat = 'Client', airbaseId, route = [], pos, livery, lateActivation, meta } = input;
    const { tables, state } = ctx,
      category = aircraftCategory(tables, type),
      crew = (i) => (player && (seat === 'Client' || i === 0) ? seat : 'High'),
      skills = Array.from({ length: count }, (_, i) => crew(i)),
      flight = { ...input, category, route, legs: route.length, skills };
    if (input.startS && lateActivation) throw new Refusal('BAD_VALUE', { field: 'startS', with: 'lateActivation' });
    if (input.seat && !player) throw new Refusal('BAD_VALUE', { field: 'seat', player });
    if (input.peaceful && (player || input.role)) throw new Refusal('BAD_VALUE', { field: 'peaceful', with: player ? 'player' : 'role' });
    requireStart(flight);
    requireAircraft(ctx, { ...flight, skill: skills[0] });
    requireSeat(ctx, skills[0]);
    const base = airbaseId === undefined ? { state, joined: false } : befriend(state, airbaseId, side);
    const ref = { kind: 'group', id: nextIds(state).group },
      usual = player ? 'strike' : undefined,
      { role, task, loadout, warnings } = input.peaceful ? NOTHING_TO_DO
        : missionOf(ctx, { category, type, role: input.role, usual, anyYear: input.anyYear }, ref);
    const headingDeg = input.headingDeg ?? (route.length && pos ? headingTo(pos, route[0].pos) : 0),
      ready = { ...flight, headingDeg, task, loadout },
      { name, units, start: first } = buildFlight(ctx, ready, placesOf(ctx, ready)),
      group = flightGroup(tables, { id: ref.id, name, category, type, task, units, start: first, lateActivation });
    const table = routed(ctx, { category, side }, fromJS(group), route),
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
        ...deckWarnings(ctx, flight, ref),
        ...lateWarnings(input.startS, player, ref),
        ...liveryWarnings(tables, type, livery, ref),
      ],
    };
  },
});
