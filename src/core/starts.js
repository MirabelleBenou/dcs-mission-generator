/** Where and how a flight starts: from a stand, a runway or a pad, on the ground or in the air. */
import { get, list } from './lua.js';
import { placesOnDeck, planOfDeck } from './deck-places.js';
import { offset } from './geo.js';
import { requireGround, requireInside } from './ground.js';
import { KMH, placeOf } from './kinds.js';
import { onPad, placesOfPad, requirePad } from './pads.js';
import { USUAL, pointFields } from './route.js';
import { chooseStands, findAirfield, onStand } from './stands.js';
import { typeInfo } from './tables.js';
import { indexOf } from './walk.js';
import { Refusal } from './refusal.js';

const AIR_GAP_M = 50; // between two aircraft that start in the air
const GROUND_GAP_M = 10; // between the tips of two that start on the ground
export const STARTS = {
  parkingCold: { type: 'TakeOffParking', action: 'From Parking Area' },
  parkingHot: { type: 'TakeOffParkingHot', action: 'From Parking Area Hot' },
  runway: { type: 'TakeOff', action: 'From Runway' },
  groundCold: { type: 'TakeOffGround', action: 'From Ground Area' },
  groundHot: { type: 'TakeOffGroundHot', action: 'From Ground Area Hot' },
  air: { type: 'Turning Point', action: 'Turning Point' },
};
/** The fields of an aircraft that has left its stand. */
export const NOT_ON_STAND = { parking: undefined, parking_id: undefined };
/** In `stands`, on a deck: this aircraft has no number, and DCS puts it on the next place. */
export const NO_NUMBER = 'none';
const FROM_BASE = ['parkingCold', 'parkingHot', 'runway'],
  FROM_GROUND = ['groundCold', 'groundHot'];
const ON_THE_GROUND = { alt: 0, alt_type: 'BARO', speed: 0 };

export const START_REFUSALS = [
  { code: 'NEED_AIRBASE', when: 'a start from a stand or a runway, or a point that lands, without `airbaseId`' },
  { code: 'NEED_POSITION', when: 'a start on the ground or in the air, without `pos`' },
  { code: 'NO_TERRAIN_DATA', when: 'without a terrain, nobody knows where the stands are' },
  { code: 'NO_STAND', when: 'not enough free stands that fit' },
  { code: 'STAND_TAKEN', when: 'an aircraft is on this stand' },
  { code: 'AIRBASE_NOT_FRIENDLY', when: 'the airfield belongs to the other side' },
  { code: 'FEW_POINTS', when: 'a start in the air without a second point to fly to' },
  { code: 'HEADING_FROM_ROUTE', when: 'a heading and a route: only a flight that starts on the ground keeps its own heading' },
  { code: 'WRONG_PAD', when: 'a pad of another side, a plane on a pad, no pad at all, or a deck that is not for this type: see `why`' },
  { code: 'NO_ROOM_ON_PAD', when: 'the pad has not enough room; `room` says how much it has left' },
];

/**
 * What a flight leaves from, as `startUpMinOf` takes it: a ship, or its airfield with its runways; null for a pad, and for an airfield that
 * nobody has the ground of.
 * @param {{ state: object, terrain: object | null }} ctx
 * @param {import('./views.js').PointView} point its first one
 */
export function leftFrom({ state, terrain }, { airbaseId, padUnitId }) {
  const { units } = indexOf(state.docs.mission.root);
  if (padUnitId !== null && padUnitId !== undefined) return units.get(padUnitId)?.category === 'ship' ? { isDeck: true } : null;
  return terrain?.airfields.find(({ id }) => id === airbaseId) ?? null;
}

/**
 * Refuses a start that lacks what it needs, or that is given what it would not follow. `legs`: how many points come after the start.
 * @param {{ start: string, airbaseId?: number, padId?: number, stands?: string[], pos?: object, count: number, legs: number,
 *   headingDeg?: number }} asked
 */
export function requireStart({ start, airbaseId, padId, stands, pos, count, legs, headingDeg }) {
  const parksOnPad = padId !== undefined;
  if (parksOnPad && !FROM_BASE.includes(start)) throw new Refusal('BAD_VALUE', { field: 'padId', start });
  if (parksOnPad && airbaseId !== undefined) throw new Refusal('BAD_VALUE', { field: 'airbaseId', with: 'padId' });
  if (FROM_BASE.includes(start) && airbaseId === undefined && !parksOnPad) throw new Refusal('NEED_AIRBASE', { start });
  if (!FROM_BASE.includes(start) && !pos) throw new Refusal('NEED_POSITION', { start });
  if (stands && stands.length !== count) throw new Refusal('BAD_VALUE', { field: 'stands', minItems: count, maxItems: count });
  if (start === 'air' && !legs) throw new Refusal('FEW_POINTS', { minimum: 1 });
  if (headingDeg !== undefined && legs && !FROM_GROUND.includes(start)) throw new Refusal('HEADING_FROM_ROUTE', { start });
}

/**
 * What a start later than the mission means: DCS puts the flight there at that hour, not before. A player who takes his seat before is told
 * to wait.
 */
export function lateWarnings(startS, players, ref) {
  return startS > 0 && players ? [{ code: 'PLAYERS_WAIT', params: { startS }, refs: [ref] }] : [];
}

/** The height and the speed at the start: `level`, those of the first leg, for a flight that starts in the air. */
export function levelAtStart(ctx, { category, start, level = {} }) {
  if (start !== 'air') return ON_THE_GROUND;
  const { altM, altRef, speedKmh } = { ...USUAL[category], ...level },
    { alt, alt_type } = pointFields(ctx, { category }, { altM, altRef });
  return { alt, alt_type, speed: speedKmh / KMH };
}

/** The fields of the first point that tie it to its base, beside its type and its action. */
export function tieOf({ start, airbaseId, padId }) {
  if (padId !== undefined) return onPad(padId);
  return FROM_BASE.includes(start) ? { airdromeId: airbaseId } : {};
}

/**
 * The aircraft that start from a pad or a deck, but for those of one flight. On a deck, helicopters and planes have places of their own:
 * those of the other sort are not among them.
 */
function aboard(state, padId, { category, groupId }) {
  const { all, units } = indexOf(state.docs.mission.root),
    isDeck = units.get(padId).category === 'ship';
  return all
    .filter(({ id, table, category: its }) =>
      id !== groupId && get(table, 'route', 'points', 1, 'helipadId') === padId && (!isDeck || its === category))
    .flatMap(({ table }) => list(get(table, 'units')));
}

const typeOf = (state, padId) =>
  get(list(get(indexOf(state.docs.mission.root).units.get(padId).table, 'units')).find((unit) => get(unit, 'unitId') === padId), 'type');

/** The numbered places of a pad, or of a deck for this category, that no other flight has. */
export function freeOnPad({ state, tables }, padId, flight) {
  const type = typeOf(state, padId),
    numbers = isShip(state, padId) ? placesOnDeck(tables, type, flight.category).numbers
      : Array.from({ length: placesOfPad(type) }, (_, i) => String(i + 1)),
    taken = aboard(state, padId, flight).map((one) => String(get(one, 'parking')));
  return numbers.filter((place) => !taken.includes(place));
}

/**
 * How many aircraft of a category a pad or a deck of the mission has room for, beside those of the other flights; on a deck, those that
 * DCS puts there without a number count.
 * @param {{ state: object, tables: object }} ctx
 * @param {{ category: string, groupId?: number }} flight
 */
export function roomOnPad(ctx, padId, flight) {
  if (!isShip(ctx.state, padId)) return freeOnPad(ctx, padId, flight).length;
  const { most } = placesOnDeck(ctx.tables, typeOf(ctx.state, padId), flight.category);
  return Math.max(0, most - aboard(ctx.state, padId, flight).length);
}

/**
 * The places on a pad: DCS numbers them from 1, puts every helicopter in its middle and spreads them itself. Those that another flight has
 * are left out. A deck takes more aircraft than it has numbers: as in the DCS editor, those that come after have none, and DCS puts them on
 * the next places. Refused: NOT_FOUND, WRONG_PAD, NO_ROOM_ON_PAD, STAND_TAKEN, and BAD_VALUE for a pad, that has no runway and no number to
 * choose.
 */
function placesOnPad(ctx, { padId, count, groupId, start, stands, ...flight }) {
  const unit = requirePad(ctx, padId, flight),
    free = freeOnPad(ctx, padId, { ...flight, groupId });
  if (isShip(ctx.state, padId)) {
    requireRoomOnPlatform(ctx, padId, count, { ...flight, groupId });
    const numbers = stands ? chosenOnDeck(stands, free, padId) : free;
    return Array.from({ length: count }, (_, i) => ({ ...placeOf(unit), ...ON_THE_GROUND, ...(numbers[i] && placed(numbers[i])) }));
  }
  if (stands) throw new Refusal('BAD_VALUE', { field: 'stands', with: 'padId' });
  if (start === 'runway') throw new Refusal('BAD_VALUE', { field: 'padId', start });
  if (free.length < count) throw new Refusal('NO_ROOM_ON_PAD', { padId, wanted: count, room: free.length });
  return free.slice(0, count).map((place) => ({ ...placeOf(unit), ...ON_THE_GROUND, ...placed(place) }));
}
/**
 * A ship without a plan has a single platform: unlike a deck, it takes no more than it holds, on it or aboard.
 */
function requireRoomOnPlatform(ctx, padId, count, flight) {
  const type = typeOf(ctx.state, padId);
  if (planOfDeck(ctx.tables, type)) return;
  const held = typeInfo(ctx.tables, 'ship', type)?.[flight.category === 'plane' ? 'planes' : 'helicopters'] ?? 0,
    { most } = placesOnDeck(ctx.tables, type, flight.category),
    room = Math.max(0, Math.max(most, held) - aboard(ctx.state, padId, flight).length);
  if (count > room) throw new Refusal('NO_ROOM_ON_PAD', { padId, wanted: count, room, why: 'ship' });
}
const placed = (place) => ({ parking: place, parking_id: place });

/** The numbers that somebody chose, each once and free; null for an aircraft without one. */
function chosenOnDeck(stands, free, padId) {
  const numbers = stands.map((stand) => (stand === NO_NUMBER ? null : stand));
  const lost = numbers.find((one, i) => one !== null && (!free.includes(one) || numbers.indexOf(one) !== i));
  if (lost !== undefined) throw new Refusal('STAND_TAKEN', { padId, stand: lost });
  return numbers;
}

/** Is this unit a ship of the mission? */
export const isShip = (state, unitId) => indexOf(state.docs.mission.root).units.get(unitId)?.category === 'ship';

/**
 * What there is to say of a flight on a deck: more aircraft than it has numbers left, or more than DCS put there when it was tried. `most`:
 * how many that was, `aboard`: with those of the other flights; `why`: DCS left the others out (`seen`), or nobody tried more (`untried`).
 */
export function deckWarnings(ctx, { padId, count, groupId, category }, ref) {
  if (padId === undefined || !isShip(ctx.state, padId)) return [];
  const flight = { category, groupId },
    { most, isAtLeast } = placesOnDeck(ctx.tables, typeOf(ctx.state, padId), category),
    all = count + aboard(ctx.state, padId, flight).length,
    room = freeOnPad(ctx, padId, flight).length;
  if (all > most) return [{ code: 'DECK_FULL', params: { padId, aboard: all, most, why: isAtLeast ? 'untried' : 'seen' }, refs: [ref] }];
  return room < count ? [{ code: 'DECK_CROWDED', params: { padId, wanted: count, room }, refs: [ref] }] : [];
}

/**
 * Where each aircraft of a flight starts: `{ x, y }`, with the fields of its stand if it has one. `groupId` is that of a flight that is in
 * the mission already: the stands it is on are free for it.
 */
export function placesOf(ctx, flight) {
  const { category, type, count, start, airbaseId, padId, stands, pos, headingDeg, groupId } = flight;
  if (padId !== undefined) return placesOnPad(ctx, flight);
  if (start === 'runway') return Array(count).fill(placeOfField(ctx, airbaseId));
  if (FROM_BASE.includes(start))
    return chooseStands(ctx, airbaseId, category, type, count, { names: stands, movingId: groupId }).map(onStand);
  const air = start === 'air',
    beside = air ? AIR_GAP_M : (typeInfo(ctx.tables, category, type)?.sizeM?.[1] ?? 0) + GROUND_GAP_M;
  const places = Array.from({ length: count }, (_, i) => offset(pos, headingDeg, air ? -i * AIR_GAP_M : 0, i * beside));
  for (const place of places) {
    if (air) requireInside(ctx.terrain, place);
    else requireGround(ctx.terrain, 'static', place, { aircraft: true }, { type });
  }
  return places;
}

function placeOfField({ terrain }, airbaseId) {
  const { x, y } = findAirfield(terrain, airbaseId);
  return { x, y };
}
