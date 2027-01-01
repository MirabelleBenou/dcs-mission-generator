/**
 * The ships of the mission that something can leave from, as bases. The draw puts none: one that the author has put counts as an airfield
 * of its side, for what its deck takes, planes or helicopters. It is read like an airfield without a runway, whose id is that of the ship
 * under zero. A ship moves: whoever comes back to it finds it further on.
 */
import { distance } from '../core/geo.js';
import { hasStood } from '../core/deck-places.js';
import { deckTakes, hasDeck, shipInfo } from '../core/hulls.js';
import { hasRunwayFor } from '../core/runways.js';
import { standsFor } from '../core/stands.js';
import { roomOnPad } from '../core/starts.js';

/**
 * @typedef {{ id: number, isDeck: true, unitId: number, type: string, name: string, x: number, y: number, side: string,
 *   runways: [], isForRotors: boolean, route: object[], isDrawn: boolean }} Deck  `isForRotors`: made for helicopters, and not only able
 *   to take one; `route`: that of its group; `isDrawn`: a draw put it there
 */

/** Alone, the draw sends helicopters from a ship to what is this near: past it, they would fly over the sea for most of the session. */
const NEAR_SHIP_M = 60000;

/** The id of the deck of a ship, among those of the airfields; and back. */
export const deckId = (unitId) => -unitId;

/** @param {import('../core/views.js').GroupView[]} groups @returns {Deck[]} */
export const decksIn = (groups, tables) => groups.filter(({ category, dead }) => category === 'ship' && !dead)
  .flatMap(({ units, side, route, meta }) => units.filter(({ type }) => hasDeck(tables, type)).map(({ id, type, name, x, y }) => {
    const { family, deck } = shipInfo(tables, type);
    const isForRotors = family === 'amphibious' || (family === 'aircraftCarrier' && deck === 'flat');
    return { id: deckId(id), isDeck: true, unitId: id, type, name, x, y, side, runways: [], isForRotors, route,
      isDrawn: meta?.source === 'generated' };
  }));

/** Can a flight leave from there and come back? */
export const canUse = (place, flight, tables) => (place.isDeck ? deckTakes(tables, place.type, flight.category, flight.type)
  : hasRunwayFor(place, flight, tables));

/**
 * Would the draw send it there by itself? Planes, from any deck that takes them; helicopters, from a ship that is made for them and where
 * their type was seen in DCS, as long as nobody else uses it nor any plane of the order can. Whoever wants another ship chooses it.
 */
function isOffered({ mission, tables, players }, deck, flight) {
  if (!canUse(deck, flight, tables)) return false;
  if (flight.category === 'plane') return true;
  const isOnIt = ({ id, category, route }) => ['plane', 'helicopter'].includes(category) && route[0]?.padUnitId === deck.unitId
    && !flightsOf(players).some(({ group }) => group?.id === id);
  return deck.isForRotors && hasStood(tables, deck.type, flight.type) && !mission.groups.some(isOnIt)
    && !flightsOf(players).some((one) => one.category === 'plane' && canUse(deck, one, tables));
}
const flightsOf = (players) => [...(players?.flights ?? []), ...(players?.others ?? [])];

/** Is this base near enough to a place, for whoever leaves from a ship by the choice of the draw? */
export const isNearEnough = (base, { category }, place) => !base.isDeck || category === 'plane' || distance(base, place) <= NEAR_SHIP_M;

/** Is a place as far from the ship that the draw has put as this ship was put for? Any other base has no such window. */
export function isInWindow({ order: { fleet } }, point, airfield) {
  if (!fleet || airfield?.unitId !== fleet.unitId) return true;
  const metres = distance(airfield, point), [least, most] = fleet.reachM;
  return metres >= least && metres <= most;
}

/** The ship of the draw is there for those who leave from it: no objective is further from it than it was put for, whoever starts where. */
export function isByShip({ order: { fleet }, mission }, point) {
  const deck = fleet && mission.decks.find(({ unitId }) => unitId === fleet.unitId);
  return !deck || distance(deck, point) <= fleet.reachM[1];
}

/** The airfields of the mission that were seen on the map, and the decks that the draw offers to one at least of these flights. */
export const fieldsFor = (world, flights) => [...world.mission.airfields.filter((airfield) => !airfield.isUnseen),
  ...world.mission.decks.filter((deck) => flights.some((flight) => isOffered(world, deck, flight)))];

/** One of them by its id, or undefined. */
export const fieldById = ({ airfields, decks }, id) => (id < 0 ? decks : airfields).find((one) => one.id === id);

/** How many of its places are free for a type. */
export const placesFor = (world, place, { category, type }) => (place.isDeck ? roomOnPad(world, place.unitId, { category })
  : standsFor(world, place.id, category, type).filter(({ takenBy }) => takenBy === null).length);

/** What ties a point to it, in the words of the core. */
export const tieTo = ({ id, isDeck, unitId }) => (isDeck ? { padId: unitId } : { airbaseId: id });

/** Where a deck will be so many seconds after the start: its group goes from point to point at their hours, and stops at the last one. */
export function whereAt({ x, y, route }, seconds) {
  const next = route.findIndex(({ etaS }) => etaS > seconds), [start] = route;
  const [from, to] = next > 0 ? [route[next - 1], route[next]] : [route.at(-1) ?? { x, y }, null];
  const share = to ? (seconds - from.etaS) / (to.etaS - from.etaS) : 0;
  const at = next === 0 ? start : { x: from.x + (to ? to.x - from.x : 0) * share, y: from.y + (to ? to.y - from.y : 0) * share };
  return start ? { x: x + at.x - start.x, y: y + at.y - start.y } : { x, y };
}
