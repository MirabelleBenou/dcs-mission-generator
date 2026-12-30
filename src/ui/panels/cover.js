/** The flights that keep the sky, and the fighters that they are there to meet: a role ticks the box, and the draw obeys the box. */
import { flightRole, roleOptions } from '../../core/roles.js';
import { loadTables } from '../../core/tables.js';
import { roleOf } from '../../core/tasks.js';
import { flightsThere, yearFor } from './asked.js';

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
  const roles = there.length ? there.map(({ task }) => roleOf(task)) : withFlights ? flights.map(flight => coverOf(flight, year)) : [];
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
