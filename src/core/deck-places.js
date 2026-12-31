/**
 * The places on the deck of a ship, and what DCS put there when it was tried (`tables.decks`). Helicopters and planes do not have the same
 * ones, nor the same numbers: place 1 of a Tarawa is at the bow for a helicopter, near the stern for a Harrier. A mission writes the number
 * of a few of them; DCS puts those that have none on the next places, in order.
 */
import { typeInfo } from './tables.js';

/** The plan of the deck of such a ship, or null. */
export const planOfDeck = ({ decks }, shipType) => decks.plans.find(({ types }) => types.includes(shipType)) ?? null;

/** How many of a type stood on such a ship, of how many that a mission had put there; null when nobody tried it. */
export function triedOn({ decks }, shipType, type) {
  const [placed, asked] = decks.tried[shipType]?.[type] ?? [];
  return asked === undefined ? null : { placed, asked };
}

/** Did DCS put none of them there? */
export const neverStood = (tables, shipType, type) => triedOn(tables, shipType, type)?.placed === 0;

/** Did DCS put some of them there? */
export const hasStood = (tables, shipType, type) => (triedOn(tables, shipType, type)?.placed ?? 0) > 0;

/**
 * What a deck holds of a sort of aircraft.
 * @param {'plane' | 'helicopter'} category
 * @returns {{ numbers: string[], most: number, isAtLeast: boolean }}  `numbers`: those that a mission may write; `most`: how many it holds,
 *   as seen in DCS with any type of the sort, else the places that we know of; `isAtLeast`: nobody tried more, there may be room for others
 */
export function placesOnDeck(tables, shipType, category) {
  const plan = planOfDeck(tables, shipType), { places = 0 } = typeInfo(tables, 'ship', shipType) ?? {};
  const numbers = plan ? plan[category].flatMap(([, , , number]) => (number === null ? [] : [String(number)]))
    : Array.from({ length: places }, (_, i) => String(i + 1));
  const seen = Object.keys(tables.decks.tried[shipType] ?? {}).filter((type) => typeInfo(tables, category, type))
    .map((type) => triedOn(tables, shipType, type)).filter(({ placed }) => placed > 0).sort((a, b) => b.placed - a.placed);
  if (seen.length) return { numbers, most: seen[0].placed, isAtLeast: seen[0].placed === seen[0].asked };
  return { numbers, most: plan ? plan[category].length : places, isAtLeast: false };
}
