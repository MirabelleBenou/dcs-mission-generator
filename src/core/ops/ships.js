/** What is of ships alone: their radio and their beacons, the helicopter that guards them, their deck into the wind. */
import { assign, fromJS, get, setIn } from '../lua.js';
import { CALM_KMH, openLeg, speedIntoWind, windAtSea } from '../deck-wind.js';
import { asUntouched, findGroup, findUnit, freeName, mapUnits, saveGroup, usedNames } from '../edit.js';
import { deedOf, entriesOf, withEntries } from '../entries.js';
import { offset } from '../geo.js';
import { pointsOf, putRoute, waypoint } from '../route.js';
import { rescueChoicesFor, rescueOf, rescueTypesFor, withStation } from '../rescue.js';
import { BEACONS, BEACON_IDS } from '../ships.js';
import { groupById } from '../views.js';
import { Refusal } from '../refusal.js';
import { FORMS } from './job-forms.js';
import { ID, NAME, REFUSALS, YES_NO, defineOp, fields } from './define.js';
import { addFlight } from './flight.js';
import { deleteObjects } from './remove.js';

const NOT_A_SHIP = { code: 'NOT_A_SHIP', when: 'the unit is no ship' };
const orNone = (schema) => ({ ...schema, type: ['object', 'null'] });

/** The group of a ship. Refused: NOT_FOUND, NOT_A_SHIP. */
function shipOf(state, unitId) {
  const placement = findUnit(state, unitId);
  if (placement.category !== 'ship') throw new Refusal('NOT_A_SHIP', { unitId, category: placement.category });
  return placement;
}

/** The entries of a point where a ship has another beacon of a kind, or none; it keeps its place in the list. */
function withBeacon(entries, kind, unitId, said) {
  const isIt = (entry) => deedOf(entry).id === BEACON_IDS[kind] && (get(deedOf(entry).params, 'unitId') ?? unitId) === unitId,
    at = entries.findIndex(isIt);
  if (said === null) return entries.filter((entry) => !isIt(entry));
  const made = fromJS({ enabled: true, auto: false, number: 1, ...BEACONS[kind](said, unitId) });
  return at < 0 ? [...entries, made] : entries.with(at, setIn(entries[at], ['params'], get(made, 'params')));
}

export const setShip = defineOp({
  name: 'set_ship',
  touches: true,
  summary: 'Sets the radio and the beacons of a ship, one by one; null puts one out, and what is not given stays.',
  input: fields({
    unitId: ID,
    'frequencyMhz?': { type: 'number', minimum: 20, maximum: 400 },
    'tacan?': orNone(FORMS.tacan.params),
    'icls?': orNone(FORMS.icls.params),
    'link4?': orNone(FORMS.link4.params),
    'acls?': orNone(FORMS.acls.params),
  }),
  refuses: [REFUSALS.notFound, NOT_A_SHIP],
  returns: { group: 'the group now, as in `groups(state)`' },
  run(ctx, { unitId, frequencyMhz, ...beacons }) {
    const placement = shipOf(ctx.state, unitId),
      { id, table } = placement;
    const tuned = frequencyMhz === undefined ? table
      : mapUnits(table, (unit) => (get(unit, 'unitId') === unitId ? { frequency: Math.round(frequencyMhz * 1e6) } : null));
    const [start] = pointsOf(tuned),
      told = Object.entries(beacons).reduce((entries, [kind, said]) => withBeacon(entries, kind, unitId, said), entriesOf(start));
    const next = Object.keys(beacons).length ? setIn(tuned, ['route', 'points', 1], withEntries(start, told, id)) : tuned,
      state = saveGroup(ctx.state, placement, next);
    return { state, changed: [{ kind: 'group', id }], group: groupById(state, id) };
  },
});

export const setRescue = defineOp({
  name: 'set_rescue',
  summary:
    'Puts a helicopter in the air beside a ship, to pick up those who fall in the sea, or takes it away. It flies the route of the ship, ' +
    'and goes on doing so when that one changes.',
  input: fields({
    unitId: ID, on: YES_NO, 'type?': NAME, 'name?': NAME, 'byDraw?': YES_NO,
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.outside,
    NOT_A_SHIP,
    { code: 'NO_RESCUE_TYPE', when: 'this country has no such helicopter, or none of that year and none is named; '
      + '`types` gives those that it has' },
  ],
  returns: { groupId: 'id of the helicopter, or null' },
  run(ctx, { unitId, on, type, name = 'Plane guard', byDraw = false }) {
    const { side, country } = shipOf(ctx.state, unitId),
      now = rescueOf(ctx.state, unitId);
    // without a type, one of the year; a later one is for whoever names it
    const types = rescueChoicesFor(ctx.state, ctx.tables, unitId),
      wanted = type ?? rescueTypesFor(ctx.state, ctx.tables, unitId)[0];
    if (on && !types.includes(wanted)) throw new Refusal('NO_RESCUE_TYPE', { country, type: type ?? null, types });
    const same = on && now !== null && (type === undefined || groupById(ctx.state, now).units[0].type === type);
    if (same || (!on && now === null)) return { state: ctx.state, changed: [], groupId: now };
    const without = now === null ? ctx.state
      : deleteObjects.run(ctx, { refs: [{ kind: 'group', id: now }], evenIfReferenced: true }).state;
    if (!on) return { state: without, changed: [{ kind: 'group', id: now }], groupId: null };
    const { x, y } = groupById(without, shipOf(without, unitId).id).units.find(({ id }) => id === unitId),
      beside = offset({ x, y }, 90, 1);
    const flight = addFlight.run({ ...ctx, state: without }, {
      side, country, type: wanted, count: 1, player: false, start: 'air', role: 'transport', pos: { x, y }, route: [{ pos: beside }],
      name: freeName(name, usedNames(without).group), meta: { source: 'placed', role: 'flight', rescueOf: unitId },
    });
    const state = withStation(ctx, flight.state, flight.groupId, unitId),
      gone = now === null ? [] : [{ kind: 'group', id: now }];
    // the helicopter of a draw is not one that the user put by hand
    const changed = [{ kind: 'group', id: flight.groupId }, ...gone];
    return { state: byDraw ? asUntouched(ctx.state, state) : state, changed, warnings: [], groupId: flight.groupId };
  },
});

export const turnIntoWind = defineOp({
  name: 'turn_into_wind',
  touches: true,
  summary:
    'Sends a group of ships into the wind from where it is, fast enough for the deck of its first ship to have some 25 knots of it; ' +
    'straight ahead when there is none. Its route becomes one leg, as long as the water lets it be, and its ships turn with it.',
  input: fields({ groupId: ID }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.badGround,
    { code: 'NOT_A_SHIP', when: 'the group is no group of ships' },
    { code: 'NO_WIND_IN_DYNAMIC', when: 'DCS makes the wind of a dynamic weather as it goes' },
  ],
  returns: { route: 'the points now, as in `GroupView.route`' },
  run(ctx, { groupId }) {
    const placement = findGroup(ctx.state, groupId),
      { table, category } = placement;
    if (category !== 'ship') throw new Refusal('NOT_A_SHIP', { groupId, category });
    const wind = windAtSea(ctx.state),
      [start] = pointsOf(table),
      { x, y, type, headingDeg } = groupById(ctx.state, groupId).units[0];
    if (!wind) throw new Refusal('NO_WIND_IN_DYNAMIC', {});
    const end = openLeg(ctx.terrain, { x, y }, wind.speedKmh < CALM_KMH ? headingDeg : wind.fromDeg);
    if (!end) throw new Refusal('BAD_GROUND', { why: 'land', type, x, y });
    const speedKmh = speedIntoWind(ctx.tables, type, wind.speedKmh),
      point = waypoint(ctx, placement, { pos: end, speedKmh });
    const { table: next } = putRoute(ctx, placement, [assign(start, { speed: get(point, 'speed') }), point], { swing: true });
    const state = saveGroup(ctx.state, placement, next);
    return { state, changed: [{ kind: 'group', id: groupId }], route: groupById(state, groupId).route };
  },
});
