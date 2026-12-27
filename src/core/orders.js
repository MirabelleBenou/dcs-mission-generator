/**
 * The orders of a group: what its crews are told at the first point of the route. One table for who writes them and for who reads them.
 * The other tasks of that point are not ours: they keep their place and their text.
 */
import { get, setIn } from './lua.js';
import { command, deedOf, entriesOf, withEntries, withParams } from './entries.js';
import { optionsOf, withOption } from './options.js';
import { Refusal } from './refusal.js';

const GROUND = ['vehicle', 'ship'],
  MOVING = [...GROUND, 'plane', 'helicopter'];
/**
 * Each order by its name in the API: the option it is, with the word for each of its numbers (those of the scripts of DCS), or its command;
 * and who can be given it. An aircraft has other rules of engagement: they are given with the options.
 */
const KNOWN = {
  roe: { words: { 2: 'free', 3: 'returnFire', 4: 'hold' }, for: GROUND },
  dispersalS: { for: ['vehicle'] },
  alarm: { words: { 0: 'automatic', 1: 'green', 2: 'red' }, for: GROUND },
  immortal: { command: 'SetImmortal', for: MOVING },
  invisible: { command: 'SetInvisible', for: MOVING },
};
const names = Object.keys(KNOWN);
const numberOf = ({ words }, value) => (words ? Number(Object.keys(words).find((n) => words[n] === value) ?? NaN) : value);

/** The last entry of the point that gives this command and is not switched off: its place in the list, or -1. */
const placeOf = (point, name) =>
  entriesOf(point).findLastIndex((entry) => deedOf(entry).id === KNOWN[name].command && get(entry, 'enabled') !== false);

/** The orders that a point gives: `{ roe, alarm, dispersalS, immortal, invisible }`, without those it does not give. */
export function ordersOf(point, category) {
  const options = optionsOf(point, category),
    said = {};
  for (const name of names) {
    const row = KNOWN[name],
      at = row.command ? placeOf(point, name) : -1;
    const value = row.command ? get(entriesOf(point)[at], 'params', 'action', 'params', 'value') : numberOf(row, options[name]);
    if (value !== undefined && value !== null && !Number.isNaN(value) && row.for.includes(category)) said[name] = value;
  }
  return Object.freeze(said);
}

/** The point with one order. A group is neither immortal nor invisible until it is told so: saying no then takes no task. */
function withOrder(point, name, value, category, groupId) {
  const row = KNOWN[name];
  if (!row.command) return withOption(point, name, row.words ? row.words[value] : value, category, groupId);
  const at = placeOf(point, name),
    entries = entriesOf(point);
  if (at >= 0) return withEntries(point, entries.with(at, withParams(entries[at], { value })), groupId);
  return value
    ? withEntries(point, [...entries, { number: 0, auto: false, enabled: true, ...command(row.command, { value }) }], groupId)
    : point;
}

/** The point with these orders. One that is there changes its value and nothing else; one that is not comes after the last task. */
export function pointWithOrders(point, orders = {}, category, groupId) {
  return names.filter((name) => orders[name] !== undefined).reduce((p, name) => withOrder(p, name, orders[name], category, groupId), point);
}

/** The table of a group with some of its orders changed, at the first point of its route. Refused: NOT_FOR_CATEGORY, KEPT_AS_IS. */
export function withOrders({ id, table, category }, orders) {
  const wrong = names.find((name) => orders[name] !== undefined && !KNOWN[name].for.includes(category));
  if (wrong) throw new Refusal('NOT_FOR_CATEGORY', { field: wrong, category });
  const start = ['route', 'points', 1];
  return setIn(table, start, pointWithOrders(get(table, ...start), orders, category, id));
}
