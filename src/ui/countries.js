/** Which country a thing belongs to. DCS wants one for everything; the screen asks for a side. */
import { isLife } from '../core/life.js';
import { countryHas } from '../core/tables.js';
import { countriesOfSides, groups } from '../core/views.js';

/**
 * The country of a side that takes a new group: the one that has the most groups there and owns these types; if there is none, the first
 * of the usual countries of the side.
 * @param {import('../core/state.js').State} state
 * @param {Object} tables
 * @param {{ side: 'blue'|'red'|'neutrals', category: string, types: string[] }} wanted
 * @returns {string|null}  null when no country of this side has them all
 */
export function countryFor(state, tables, { side, category, types }) {
  const ids = new Set(countriesOfSides(state)[side]), { countries, sides } = tables.countries;
  const usual = sides.coldWar[side] ?? [], names = Object.keys(countries).filter(name => ids.has(countries[name].id));
  const present = new Map();
  // what gives life to a base is in the colours of somebody who may have nothing else there
  for (const group of groups(state).filter(one => one.side === side && !isLife(one))) {
    present.set(group.country, (present.get(group.country) ?? 0) + 1);
  }
  const rank = name => (usual.includes(name) ? usual.indexOf(name) : usual.length);
  return names.filter(name => types.every(type => countryHas(tables, name, category, type)))
    .sort((a, b) => (present.get(b) ?? 0) - (present.get(a) ?? 0) || rank(a) - rank(b))[0] ?? null;
}
