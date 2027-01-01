/** Another start for a flight that is there: another airfield, other stands, a pad, the engines, the air. */
import { assign, get, relist, setIn } from '../lua.js';
import { findGroup, mapUnits, saveGroup } from '../edit.js';
import { isAircraft, placeOf } from '../kinds.js';
import { LANDS_ANYWHERE, NO_BASE, pointsOf, putRoute, withHeading } from '../route.js';
import { endsAt, keptForLanding, landsOn } from '../landing-stands.js';
import { befriend, chooseStands } from '../stands.js';
import {
  NOT_ON_STAND, STARTS, START_REFUSALS, deckWarnings, isShip, lateWarnings, levelAtStart, placesOf, requireStart, tieOf,
} from '../starts.js';
import { groupById } from '../views.js';
import { Refusal } from '../refusal.js';
import { DEGREES, ID, NAME, POINT, REFUSALS, SECONDS, defineOp, fields } from './define.js';

const PARKS = ['parkingCold', 'parkingHot'],
  ON_GROUND = ['groundCold', 'groundHot'];

/** Does the flight stay where it is, and change only its engines? */
function staysThere(view, { start, airbaseId, padId, stands, pos, headingDeg }) {
  const [now] = view.route;
  if (headingDeg !== undefined || stands || pos) return false;
  if (ON_GROUND.includes(start)) return ON_GROUND.includes(now.type);
  const same = (asked, has) => asked === undefined || asked === has;
  return PARKS.includes(start) && PARKS.includes(now.type) && same(airbaseId, now.airbaseId) && same(padId, now.padUnitId);
}

/** What the flight keeps of its start when it is not told: its base, or its place when it leaves the base. */
function kept(state, view, { start, airbaseId, padId, pos }) {
  const [now] = view.route,
    [{ x, y }] = view.units,
    parks = PARKS.includes(start);
  if (!parks && start !== 'runway') return { pos: pos ?? { x, y } };
  if (airbaseId !== undefined || padId !== undefined) return {};
  const keepsPad = now.padUnitId !== null && (parks || isShip(state, now.padUnitId));
  return keepsPad ? { padId: now.padUnitId } : { airbaseId: now.airbaseId ?? undefined };
}

export const setStart = defineOp({
  name: 'set_start',
  touches: true,
  summary: 'Changes where, how and when a flight starts: airfield, stands, pad, engines, in the air, hour. Its route follows.',
  input: fields({
    groupId: ID,
    start: { enum: Object.keys(STARTS) },
    'airbaseId?': ID,
    'padId?': ID,
    'stands?': { type: 'array', minItems: 1, items: NAME },
    'pos?': POINT,
    'headingDeg?': DEGREES,
    'startS?': SECONDS,
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.notForCategory,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.noTime,
    REFUSALS.wrongStand,
    ...START_REFUSALS.filter(({ code }) => code !== 'NEED_POSITION'), // without one, the flight starts where it is
  ],
  returns: { stands: 'the names of the stands, or the places on the pad, or null', route: 'the points now, as in `GroupView.route`' },
  run(ctx, { groupId, start, headingDeg, startS, ...wanted }) {
    const placement = findGroup(ctx.state, groupId),
      { table, category, side } = placement;
    if (!isAircraft(category)) throw new Refusal('NOT_FOR_CATEGORY', { field: 'start', category });
    const view = groupById(ctx.state, groupId),
      ways = ['route', 'points'],
      hour = startS === undefined ? {} : { ETA: startS },
      late = lateWarnings(startS, view.players, { kind: 'group', id: groupId });
    if (startS && view.lateActivation) throw new Refusal('BAD_VALUE', { field: 'startS', with: 'lateActivation' });
    if (staysThere(view, { start, headingDeg, ...wanted })) {
      const [first, ...rest] = pointsOf(table),
        started = [assign(first, { ...STARTS[start], ...hour }), ...rest];
      const next =
        startS === undefined ? setIn(table, ways, relist(get(table, ...ways), started)) : putRoute(ctx, placement, started).table;
      return answer(saveGroup(ctx.state, placement, next), groupId, late);
    }
    const [, next] = view.route,
      count = view.units.length,
      asked = { start, ...wanted, ...kept(ctx.state, view, { start, ...wanted }) };
    requireStart({ ...asked, count, legs: view.route.length - 1, headingDeg });
    const flight = { ...asked, side, category, count, groupId, type: view.units[0].type, headingDeg: headingDeg ?? view.headingDeg },
      { airdromeId: airbaseId } = tieOf(asked);
    const base = airbaseId === undefined ? { state: ctx.state, joined: false } : befriend(ctx.state, airbaseId, side),
      level = levelAtStart(ctx, { category, start, level: next && { altM: next.altM, altRef: next.altRef, speedKmh: next.speedKmh } }),
      places = placesOf(ctx, flight);
    const parked = mapUnits(table, (unit, i) => ({ ...NOT_ON_STAND, ...places[i], ...level })),
      placed = headingDeg === undefined ? parked : withHeading(parked, category, () => headingDeg),
      [first, ...rest] = pointsOf(table);
    const tied = { ...NO_BASE, grassAirfieldId: undefined, ...tieOf(asked) },
      at = assign(first, { ...placeOf(get(placed, 'units', 1)), ...level, ...STARTS[start], ...tied, ...hour, ETA_locked: true }),
      { table: routed } = putRoute(ctx, { table: placed, category }, [at, ...rest]);
    const joined = { code: 'AIRBASE_JOINED_SIDE', params: { airbaseId, side }, refs: [{ kind: 'airbase', id: airbaseId }] };
    return answer(saveGroup(base.state, placement, routed), groupId, [
      ...(base.joined ? [joined] : []),
      ...late,
      ...deckWarnings(ctx, flight, { kind: 'group', id: groupId }),
    ]);
  },
});

export const setLandingStands = defineOp({
  name: 'set_landing_stands',
  touches: true,
  summary:
    'Says where each aircraft of a flight parks once it has landed, on the airfield where its route ends; null leaves it to DCS. Another ' +
    'airfield at the end of the route, or another type, takes it away.',
  input: fields({ groupId: ID, stands: { type: ['array', 'null'], minItems: 1, items: NAME } }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.notForCategory,
    REFUSALS.wrongStand,
    { code: 'NEED_AIRBASE', when: 'the route does not end on an airfield' },
    { code: 'NO_TERRAIN_DATA', when: 'without a terrain, nobody knows where the stands are' },
    { code: 'STAND_TAKEN', when: 'an aircraft is on this stand as the mission starts, or another flight lands there' },
    { code: 'BAD_VALUE', when: 'not one stand for each aircraft' },
  ],
  returns: { stands: 'the names of the stands, or null' },
  run(ctx, { groupId, stands }) {
    const placement = findGroup(ctx.state, groupId),
      { table, category } = placement,
      view = groupById(ctx.state, groupId);
    if (!isAircraft(category)) throw new Refusal('NOT_FOR_CATEGORY', { field: 'stands', category });
    const done = (fieldsOf) => ({ state: saveGroup(ctx.state, placement, mapUnits(table, fieldsOf)),
      changed: [{ kind: 'group', id: groupId }] });
    if (!stands) return { ...done(() => LANDS_ANYWHERE), stands: null };
    const airbaseId = endsAt(view),
      { type } = view.units[0],
      count = view.units.length;
    if (airbaseId === null) throw new Refusal('NEED_AIRBASE', { type: 'land' });
    if (stands.length !== count) throw new Refusal('BAD_VALUE', { field: 'stands', minItems: count, maxItems: count });
    const chosen = chooseStands(ctx, airbaseId, category, type, count, { names: stands, movingId: groupId }),
      kept = keptForLanding(ctx.state, airbaseId, groupId),
      taken = chosen.find(({ id }) => kept.has(String(id)));
    if (taken) throw new Refusal('STAND_TAKEN', { stand: taken.name, groupId: kept.get(String(taken.id)) });
    return { ...done((unit, i) => landsOn(chosen[i])), stands: chosen.map(({ name }) => name) };
  },
});

function answer(state, groupId, warnings = []) {
  const { units, route } = groupById(state, groupId),
    parks = PARKS.includes(route[0].type);
  return { state, changed: [{ kind: 'group', id: groupId }], stands: parks ? units.map((unit) => unit.stand) : null, route, warnings };
}
