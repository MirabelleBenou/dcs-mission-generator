/**
 * One letter for each flight, that no other has, and one pattern for the line of its way: the same flight is found again on the map, in the
 * lists, on the timeline and on the map of the briefing. The colour stays that of the side, for the map shows both. The files for Mission
 * Plan hold the flights in this order, so that they get the same letters there. Pure.
 *
 * @typedef {{ letter: string, dash: string }} FlightMark  `dash`: the pattern, for a line of 2.5 pixels
 */
import { isAircraft } from './kinds.js';

const LETTERS = 26;
/** In this order: dashes, dash-dot, dots, long dash, double dash, dash and two dots, short dashes, long dash and two dots. */
const DASHES = ['10 6', '14 5 3 5', '3 5', '24 7', '9 3 9 10', '8 4 3 3 3 4', '5 4', '22 5 3 4 3 5'];

/** A, B… Z, then AA, AB…: a letter never comes twice, while the patterns begin again after the eighth. @returns {FlightMark} */
export function markAt(place) {
  const last = String.fromCharCode(65 + (place % LETTERS)),
    before = Math.floor(place / LETTERS);
  return { letter: before ? `${markAt(before - 1).letter}${last}` : last, dash: DASHES[place % DASHES.length] };
}

/** The order of the letters: the flights of players of the side, those that the AI flies for it, then the other side, by their number. */
const rankFor = (side) => (group) => (group.side !== side ? 2 : group.players > 0 ? 0 : 1);

const placeInOrder = ({ meta }) => Number(/^flight(\d+)$/.exec(meta?.slot ?? '')?.[1] ?? NaN);
/**
 * Those of a draw go among themselves as its order lists them, whatever the one that was placed first.
 * @param {import('./views.js').GroupView[]} flights  of one side, players or not, by their number
 */
export function asListed(flights) {
  const isListed = (group) => placeInOrder(group) > 0,
    listed = flights.filter(isListed).sort((a, b) => placeInOrder(a) - placeInOrder(b));
  return flights.map((group) => (isListed(group) ? listed.shift() : group));
}

/**
 * @param {import('./views.js').GroupView[]} all  the groups of the mission: those that do not fly have no letter
 * @param {string | undefined} side  that of the players, which comes first
 * @returns {Map<number, FlightMark>}  by the number of the group
 */
export function lettersOf(all, side = 'blue') {
  const rank = rankFor(side),
    known = all.filter(({ category }) => isAircraft(category)).sort((a, b) => a.id - b.id),
    flights = [0, 1, 2].flatMap((one) => asListed(known.filter((group) => rank(group) === one)));
  return new Map(flights.map(({ id }, place) => [id, markAt(place)]));
}

/** « A · FLT-01 ». A thing without a letter has its name alone. @param {FlightMark | undefined} mark @param {string} name */
export const withLetter = (mark, name) => (mark ? `${mark.letter} · ${name}` : name);
