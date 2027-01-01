/** Flights that come back to a ship under way: where it is at an hour, and the point that tells them where to look for it. */
import { distance } from './geo.js';
import { KMH } from './kinds.js';
import { groups } from './views.js';

/** The ship has moved on while one flies to where it was going to be: that is settled after so many looks. */
const LOOKS = 5;

/** Where a deck will be so many seconds after the start: its group goes from point to point at their hours, and stops at the last one. */
export function whereAt({ x, y, route }, seconds) {
  const next = route.findIndex(({ etaS }) => etaS > seconds), [start] = route;
  const [from, to] = next > 0 ? [route[next - 1], route[next]] : [route.at(-1) ?? { x, y }, null];
  const share = to ? (seconds - from.etaS) / (to.etaS - from.etaS) : 0;
  const at = next === 0 ? start : { x: from.x + (to ? to.x - from.x : 0) * share, y: from.y + (to ? to.y - from.y : 0) * share };
  return start ? { x: x + at.x - start.x, y: y + at.y - start.y } : { x, y };
}

/**
 * Where a ship is when a flight is back to it, and when that is.
 * @param {object} state
 * @param {number} deckId the unit that it lands on
 * @param {{ x: number, y: number, etaS: number, speedKmh: number, waitS: number }} from the last point of its way before that, at its hour;
 *   `waitS`: what it does besides flying, over the objective
 * @returns {{ x: number, y: number, atS: number } | null} null when there is no such ship
 */
export function shipThen(state, deckId, { etaS, speedKmh, waitS, ...from }) {
  const ship = groups(state).find(({ units }) => units.some(({ id }) => id === deckId));
  if (!ship) return null;
  const { x, y } = ship.units.find(({ id }) => id === deckId), deck = { x, y, route: ship.route };
  let found = { ...whereAt(deck, etaS + waitS), atS: etaS + waitS };
  for (let i = 0; i < LOOKS; i++) {
    const atS = Math.ceil(etaS + waitS + (distance(from, found) / speedKmh) * KMH);
    found = { ...whereAt(deck, atS), atS };
  }
  return found;
}
