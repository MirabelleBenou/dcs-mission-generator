/**
 * The carriers of the mission, as bases. The draw puts none: one that the author has put counts as an airfield of its side, for the planes
 * that its deck takes. It is read like an airfield without a runway, whose id is that of the ship under zero.
 */
import { deckTakes, shipInfo } from '../core/hulls.js';
import { hasRunwayFor } from '../core/runways.js';
import { standsFor } from '../core/stands.js';
import { roomOnPad } from '../core/starts.js';

/**
 * @typedef {{ id: number, isDeck: true, unitId: number, type: string, name: string, x: number, y: number, side: string,
 *   runways: [] }} Deck
 */

/** The id of the deck of a ship, among those of the airfields; and back. */
export const deckId = (unitId) => -unitId;

/** @param {import('../core/views.js').GroupView[]} groups @returns {Deck[]} */
export const decksIn = (groups, tables) => groups.filter(({ category, dead }) => category === 'ship' && !dead)
  .flatMap(({ units, side }) => units.filter(({ type }) => shipInfo(tables, type)?.planes > 0)
    .map(({ id, type, name, x, y }) => ({ id: deckId(id), isDeck: true, unitId: id, type, name, x, y, side, runways: [] })));

/** Can a flight leave from there and come back? A deck is for planes: a helicopter of the army has nothing to do on it. */
export const canUse = (place, flight, tables) => (place.isDeck
  ? flight.category === 'plane' && deckTakes(tables, place.type, flight.category, flight.type) : hasRunwayFor(place, flight, tables));

/** The airfields of the mission, and the decks that one at least of these flights can use. */
export const fieldsFor = ({ mission, tables }, flights) => [...mission.airfields,
  ...mission.decks.filter((deck) => flights.some((flight) => canUse(deck, flight, tables)))];

/** One of them by its id, or undefined. */
export const fieldById = ({ airfields, decks }, id) => (id < 0 ? decks : airfields).find((one) => one.id === id);

/** How many of its places are free for a type. */
export const placesFor = (world, place, { category, type }) => (place.isDeck ? roomOnPad(world, place.unitId)
  : standsFor(world, place.id, category, type).filter(({ takenBy }) => takenBy === null).length);

/** What ties a point to it, in the words of the core. */
export const tieTo = ({ id, isDeck, unitId }) => (isDeck ? { padId: unitId } : { airbaseId: id });
