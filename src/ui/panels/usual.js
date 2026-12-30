/**
 * What the device remembers of the missions that were made on it, with the small settings of the page: the kind of mission, the side, the
 * period and the length that were chosen last, from which an order starts; and the aircraft that were used last. None of them is chosen for
 * anybody: they come first in the lists.
 *
 * @typedef {{ genre?: string, side?: 'blue' | 'red', period?: 'coldWar' | 'modern', sessionMin?: number, recent?: string[] }} Usual
 */
import { loadTables } from '../../core/tables.js';
import { GENRES } from '../../engine/genres.js';
import { SESSIONS } from './asked.js';

const KEY = 'usual_v1';
/** What the very first order starts from. */
const FIRST = { genre: 'strike', side: 'blue', period: 'coldWar', sessionMin: 90 };
const MOST_RECENT = 5;
/** When the device keeps nothing, it lasts as long as the page. */
let inMemory = null;

/** What another version of the page wrote, and this one does not know, counts for nothing. */
const IS_KNOWN = {
  genre: genre => Object.hasOwn(GENRES, genre),
  side: side => ['blue', 'red'].includes(side),
  period: period => ['coldWar', 'modern'].includes(period),
  sessionMin: minutes => SESSIONS.includes(minutes),
  recent: list => Array.isArray(list) && list.every(type => Boolean(loadTables().aircraft.types[type]?.task)),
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

/** The order that the form shows: what nobody has said yet is what was chosen last, or what the very first one starts from. */
export function withUsual(order) {
  const start = { ...FIRST, ...usual() };
  return { ...order, ...Object.fromEntries(Object.keys(FIRST).map(name => [name, order[name] ?? start[name]])) };
}

/** Keeps what a touch on the form has just chosen, and nothing else: an order that was opened is not a choice. */
export function noteUsual(before, after) {
  const changed = Object.keys(FIRST).filter(name => after[name] !== before[name]);
  if (changed.length) keepUsual(Object.fromEntries(changed.map(name => [name, after[name]])));
}

/** The aircraft that were used last, the last one first. */
export const recentTypes = () => usual().recent ?? [];

/** @param {string[]} types  those that somebody chose, and that are now in a mission */
export function noteTypes(types) {
  if (types.length) keepUsual({ recent: [...new Set([...types, ...recentTypes()])].slice(0, MOST_RECENT) });
}
