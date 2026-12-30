/**
 * What follows when an order changes: who flies what the AI is asked for, and the fighters that those who keep the sky are there to meet. A
 * role ticks the box, and the draw obeys the box.
 */
import { loadTables } from '../../core/tables.js';
import { roleOf } from '../../core/tasks.js';
import { flightsThere, settingOf } from './asked.js';
import { recast, roleFor } from './cast.js';

const COVER = ['cap', 'escort'];

/** Those of the flights to come, or of those that are already in the mission. @returns {('cap' | 'escort')[]} */
export function coversIn(state, order) {
  const there = state ? flightsThere(state, order.side) : [], setting = settingOf(state, order), tables = loadTables();
  const roles = there.length ? there.map(({ task }) => roleOf(task)) : order.flights.map(card => roleFor(card, setting, tables));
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

/**
 * The changes of an order whose kind, side, period, number or flights change: what the AI flies is cast again. Another number leaves the
 * flights once they were drawn, since one draw after the other is made of the same ones.
 */
export function withCast(state, order, changes) {
  const next = { ...order, ...changes }, isDrawn = order.flights.some(({ placed }) => placed !== undefined);
  if ('seed' in changes && isDrawn) return changes;
  const [before, after] = [order, next].map(one => ({ flights: one.flights, setting: settingOf(state, one) }));
  return withFoes(state, order, { ...changes, flights: recast(before, after, loadTables()) });
}
