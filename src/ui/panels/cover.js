/**
 * What follows when an order changes: the flights that come with the first one, and the fighters that those who keep the sky are there to
 * meet. A role ticks the box, and the draw obeys the box.
 */
import { flightRole, roleOptions } from '../../core/roles.js';
import { loadTables } from '../../core/tables.js';
import { roleOf } from '../../core/tasks.js';
import { flightsThere, yearFor } from './asked.js';
import { flightsFor } from './presets.js';

const COVER = ['cap', 'escort'];

/** What a card does in the sky: 'cap', 'escort', or undefined. One without a role covers the others when its type can do nothing else. */
function coverOf(flight, year) {
  const tables = loadTables(), role = flightRole(flight, year, tables);
  if (role) return COVER.find(name => name === role);
  const possible = roleOptions(flight.type, year, tables).filter(({ why }) => !why);
  return possible.length && possible.every(option => COVER.includes(option.role)) ? possible[0].role : undefined;
}

/** Those of the flights to come, or of those that are already in the mission. @returns {('cap' | 'escort')[]} */
export function coversIn(state, { side, period, withFlights, flights }) {
  const there = state ? flightsThere(state, side) : [], year = yearFor(state, period);
  const cards = withFlights ? flights.filter(({ type }) => type) : [];
  const roles = there.length ? there.map(({ task }) => roleOf(task)) : cards.map(flight => coverOf(flight, year));
  return roles.filter(role => COVER.includes(role));
}

/**
 * The changes of an order whose flights change: one more to keep the sky calls the fighters. When the last one goes, those that it had
 * called go with it; those that the user asked for stay.
 */
export function withFoes(state, order, changes) {
  if ('fighters' in changes) return changes;
  const [before, after] = [order, { ...order, ...changes }].map(one => coversIn(state, one).length);
  if (after > before && !order.fighters) return { ...changes, fighters: true, isCalled: true };
  return !after && order.isCalled ? { ...changes, fighters: false, isCalled: false } : changes;
}

/** What the aircraft of a set are cast for. @returns {import('./presets.js').Setting} */
export const settingOf = (state, { side, period, seed }) => ({ side, year: yearFor(state, period), seed });

/**
 * The changes of an order whose side, period, number or first flight changes: those who come with it are cast again. Another number leaves
 * them once they were drawn, since one draw after the other is made of the same flights.
 */
export function withCast(state, order, changes) {
  const next = { ...order, ...changes }, isDrawn = order.flights.slice(1).some(({ placed }) => placed !== undefined);
  if ('seed' in changes && isDrawn) return changes;
  const [before, after] = [order, next].map(one => ({ flights: one.flights, preset: one.preset, setting: settingOf(state, one) }));
  return withFoes(state, order, { ...changes, flights: flightsFor(before, after, loadTables()) });
}
