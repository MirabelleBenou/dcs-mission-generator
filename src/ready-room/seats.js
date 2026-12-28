/** From who is coming to the flights to put: a number of seats for each type, that the user corrects. Nobody is given a seat. */
import { aircraftOf } from './wing.js';

const FULL = 4;

/**
 * @param {import('./context.js').Pilot[]} pilots
 * @param {{ isFlown: (type: string) => boolean, wing?: import('./wing.js').Wing | null, mostFlights: number }} known   `isFlown`: is it an
 *   aircraft that the page can put?
 * @returns {{ flights: { type: string, count: number }[], seated: number, unseated: string[], maybe: number, left: number }}
 *   `unseated`: who is coming without an aircraft that we know; `left`: the seats that do not fit in the flights
 */
export function seatsFor(pilots, { isFlown, wing = null, mostFlights }) {
  const coming = pilots.filter(({ isComing }) => isComing);
  const flownBy = ({ types, squadron }) => (types.length ? types : aircraftOf(wing, squadron?.callsign));
  const choices = coming.map(pilot => [...new Set(flownBy(pilot))].filter(isFlown));
  const votes = new Map();
  for (const type of choices.flat()) votes.set(type, (votes.get(type) ?? 0) + 1);
  // one code of a Ready Room stands for several types: a pilot goes where most of the others can go as well
  const seats = new Map();
  for (const types of choices.filter(({ length }) => length)) {
    const type = types.reduce((best, one) => (votes.get(one) > votes.get(best) ? one : best));
    seats.set(type, (seats.get(type) ?? 0) + 1);
  }
  const all = [...seats].sort(([, a], [, b]) => b - a).flatMap(([type, seated]) => inFlights(seated).map(count => ({ type, count })));
  const flights = all.slice(0, mostFlights);
  return {
    flights,
    seated: flights.reduce((sum, { count }) => sum + count, 0),
    unseated: coming.filter((pilot, i) => !choices[i].length).map(({ name }) => name),
    maybe: pilots.length - coming.length,
    left: all.slice(mostFlights).reduce((sum, { count }) => sum + count, 0),
  };
}

/** Flights of four, and nobody alone as long as somebody else can come along: 5 makes 3 and 2. */
function inFlights(seated) {
  const flights = Array.from({ length: Math.ceil(seated / FULL) }, (_, i) => Math.min(FULL, seated - i * FULL));
  if (flights.length > 1 && flights.at(-1) === 1) flights.splice(-2, 2, FULL - 1, 2);
  return flights;
}

/** The longest session that the generator knows and that fits in the evening; the shortest when none does. @param {number[]} known */
export const sessionFor = (durationMin, known) => (durationMin === null ? null
  : known.filter(minutes => minutes <= durationMin).at(-1) ?? known[0]);
