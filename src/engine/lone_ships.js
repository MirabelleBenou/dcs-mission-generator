/**
 * The ships that no flotilla is led by, and where a helicopter was seen to stand: the draw may put one alone. Each is told as a flotilla
 * of one ship, so that what puts a flotilla puts it too.
 */
import { hasStood, triedOn } from '../core/deck-places.js';
import { deckTakes, shipInfo } from '../core/hulls.js';
import { countryHas } from '../core/tables.js';
import { inUse } from './templates.js';

const LONE = 'ship:';
const PACE_KMH = 33;
/** DCS gives it every ship of every side: what it has says nothing of a navy. */
const HAS_ALL = 'USAF Aggressors';
/** A country that the table does not list may have everything, such as a joint force: it has no navy of its own either. */
const hasNavy = (tables, country) => country !== HAS_ALL && Object.hasOwn(tables.ships.countries, country);

/** The countries of a side that have this ship, those of a new mission first. */
const ownersOf = (tables, side, type) => [...new Set(Object.values(tables.countries.sides).flatMap(period => period[side]))]
  .filter(country => hasNavy(tables, country) && countryHas(tables, country, 'ship', type));

/** The country that a lone ship goes by: that of the draw when it has it, else the first of its side that does. */
export const countryOfShip = (tables, side, type, usual) => (
  countryHas(tables, usual, 'ship', type) ? usual : ownersOf(tables, side, type)[0] ?? usual);

const flotillaOf = (tables, type) => {
  const { name, family, years, maxKmh } = shipInfo(tables, type);
  return { id: `${LONE}${type}`, name, family, faces: 'route', fixed: false, years, eras: [], rescue: true, lone: type,
    speedKmh: Math.min(PACE_KMH, maxKmh), levels: { normal: { alarm: 0, dispersalS: 0 } },
    layouts: [{ id: 'A', name, moving: false, units: [[0, type, 0, 0, 0, 'ship']] }] };
};

/** Ships of the same hull are of one class: one of them is enough. */
const classOf = (tables, type) => {
  const { family, sizeM } = shipInfo(tables, type);
  return `${family} ${sizeM.join(' ')}`;
};

/** The one of a wished id, or null. */
export const loneShip = (tables, id) => (
  id.startsWith(LONE) && shipInfo(tables, id.slice(LONE.length)) ? flotillaOf(tables, id.slice(LONE.length)) : null);

/**
 * Those of a side in a year: one ship of each class that no flotilla already leads, the latest of the class.
 * @param {{ side: string, year: number }} setting
 * @param {string[]} led  the ships that lead the flotillas of that side in that year
 */
export function loneShips({ side, year }, led, tables) {
  const taken = new Set(led.map(type => classOf(tables, type))), found = new Map();
  const seen = Object.entries(tables.decks.tried).filter(([type, tried]) => shipInfo(tables, type)?.deck
    && Object.keys(tried).some(one => tables.aircraft.types[one]?.helicopter && hasStood(tables, type, one)));
  for (const [type] of seen) {
    const { years } = shipInfo(tables, type), one = flotillaOf(tables, type), key = classOf(tables, type);
    if (taken.has(key) || !inUse(one, year) || !ownersOf(tables, side, type).length) continue;
    if (!found.has(key) || shipInfo(tables, found.get(key).lone).years[0] < years[0]) found.set(key, one);
  }
  return [...found.values()];
}

/** Does any country have it, in the editor of DCS? */
export const isOfAnyone = (tables, type) => Object.keys(tables.ships.countries)
  .some(country => hasNavy(tables, country) && countryHas(tables, country, 'ship', type));

/** Does a country of this side have such a ship? */
export const isOfSide = (tables, side, type) => ownersOf(tables, side, type).length > 0;

/**
 * Every ship where this aircraft was seen to stand, of any year and of any side, the oldest first; for a type that nobody tried on it,
 * where another of its sort was.
 * @param {{ type: string | null, category: string }} flight
 */
export function shipsThatHeld({ type, category }, tables) {
  const isOfSort = (one) => tables.aircraft.types[one]?.helicopter === (category === 'helicopter');
  const held = (ship) => Object.keys(tables.decks.tried[ship]).some((one) => isOfSort(one) && hasStood(tables, ship, one));
  const isGood = (ship) => shipInfo(tables, ship)?.deck && (type === null ? held(ship)
    : deckTakes(tables, ship, category, type) && (triedOn(tables, ship, type) ? hasStood(tables, ship, type) : held(ship)));
  return Object.keys(tables.decks.tried).filter(isGood).map((ship) => flotillaOf(tables, ship))
    .sort((a, b) => a.years[0] - b.years[0] || a.name.en.localeCompare(b.name.en));
}
