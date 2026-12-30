/**
 * What the user flew last, on which side and when, kept on the device with the small settings of the page: an order and the « Flight »
 * tool start from it. The first time there is nothing, and the page asks.
 *
 * @typedef {{ flight?: { type: string, count: number, role?: string }, side?: 'blue' | 'red', period?: 'coldWar' | 'modern',
 *   kind?: 'helicopter' | 'plane' }} Usual
 */
import { FLIGHT_ROLES } from '../../core/roles.js';
import { loadTables } from '../../core/tables.js';
import { withFoes } from './cover.js';
import { yoursOf } from './presets.js';

const KEY = 'usual_v1';
/** When the device keeps nothing, it lasts as long as the page. */
let inMemory = null;

/** What another version of the page wrote, and this one does not know, counts for nothing. */
const IS_KNOWN = {
  flight: ({ type, count, role }) => Boolean(loadTables().aircraft.types[type]?.task) && [1, 2, 3, 4].includes(count)
    && (role === undefined || FLIGHT_ROLES.includes(role)),
  side: side => ['blue', 'red'].includes(side),
  period: period => ['coldWar', 'modern'].includes(period),
  kind: kind => ['helicopter', 'plane'].includes(kind),
};

function read() {
  if (inMemory) return inMemory;
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch {
    return {};
  }
}

/** @returns {Usual} */
export function usual() {
  const all = read();
  return Object.fromEntries(Object.keys(IS_KNOWN).filter(name => all[name] && IS_KNOWN[name](all[name])).map(name => [name, all[name]]));
}

/** @param {Usual} changes */
export function keepUsual(changes) {
  const all = { ...usual(), ...changes };
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
    inMemory = null;
  } catch {
    inMemory = all;
  }
}

/** An order, with what was chosen last where it says nothing yet: as if it had just been touched. @param {Object} [state] */
export function withUsual(state, order) {
  const { flight, side = null, period = null, kind = null } = usual(), [first, ...others] = order.flights;
  const next = { ...order, side: order.side ?? side, period: order.period ?? period, kind: order.kind ?? kind };
  return first.type || !flight ? next : { ...next, ...withFoes(state, next, { flights: [{ ...first, ...flight }, ...others] }) };
}

const flightOf = ({ flights }) => (({ type, count, role }) => ({ type, count, role }))(yoursOf(flights));
const isSame = (one, other) => JSON.stringify(one) === JSON.stringify(other);

/** Keeps what a touch on the form has just chosen, and nothing else: an order that was opened is not a choice. */
export function noteUsual(before, after) {
  const changes = Object.fromEntries(['side', 'period', 'kind'].filter(name => after[name] && after[name] !== before[name])
    .map(name => [name, after[name]]));
  const flight = flightOf(after);
  if (flight.type && !isSame(flight, flightOf(before))) changes.flight = flight;
  if (Object.keys(changes).length) keepUsual(changes);
}
