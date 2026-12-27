/**
 * Where things sit in the Lua tables of a mission. For the core alone: everybody else reads the views.
 *
 * @typedef {{ side: string, country: string, countryId: number, category: string, path: import('./lua.js').LuaScalar[],
 *   table: object }} Placement  a group, and the way to it from the root of the mission
 */
import { get, isTable, keys, list } from './lua.js';
import { CATEGORIES, SIDES } from './state.js';

const indexes = new WeakMap();

function* placements(root) {
  for (const side of SIDES) {
    const countries = get(root, 'coalition', side, 'country');
    if (!isTable(countries)) continue;
    for (const c of keys(countries)) {
      const country = get(countries, c),
        countryId = get(country, 'id'),
        name = get(country, 'name') ?? '';
      for (const category of CATEGORIES) {
        const groups = get(country, category, 'group');
        if (!isTable(groups)) continue;
        for (const g of keys(groups)) {
          const table = get(groups, g);
          if (isTable(table))
            yield { side, country: name, countryId, category, table, path: ['coalition', side, 'country', c, category, 'group', g] };
        }
      }
    }
  }
}

/**
 * All the groups of a mission, once per root: `groups` by id, `units` by id (its group), `all` in the order of the file, and the ids seen
 * twice.
 * @param {object} root
 */
export function indexOf(root) {
  const known = indexes.get(root);
  if (known) return known;
  const index = { all: [...placements(root)], groups: new Map(), units: new Map(), repeated: { group: new Set(), unit: new Set() } };
  const add = (kind, map, id, placement) => (map.has(id) ? index.repeated[kind].add(id) : map.set(id, placement));
  for (const placement of index.all) {
    add('group', index.groups, get(placement.table, 'groupId'), placement);
    for (const unit of list(get(placement.table, 'units'))) add('unit', index.units, get(unit, 'unitId'), placement);
  }
  indexes.set(root, index);
  return index;
}

/** The trigger zones of a mission, as tables. */
export function zoneTables(root) {
  return list(get(root, 'triggers', 'zones')).filter(isTable);
}

/** The ids that a mission uses. */
export function idsOf(root) {
  const { groups, units } = indexOf(root);
  return {
    groupIds: new Set(groups.keys()),
    unitIds: new Set(units.keys()),
    zoneIds: new Set(zoneTables(root).map((z) => get(z, 'zoneId'))),
  };
}
