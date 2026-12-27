/**
 * Where things sit in the Lua tables of a mission. For the core alone: everybody else reads the views.
 *
 * The groups of a mission are cut in pieces: a few groups that follow one another in one list of the file. What is read of a piece is kept
 * as long as its groups live. An operation makes new tables for what it changes and leaves the others, so the next one, in the same batch
 * or not, reads one piece again and nothing else.
 *
 * @typedef {{ id: number, side: string, country: string, countryId: number, category: string, path: import('./lua.js').LuaScalar[],
 *   table: object }} Placement  a group, and the way to it from the root of the mission
 * @typedef {{ where: object, category: string, all: Placement[], groups: Map<number, Placement>, units: Map<number, Placement>,
 *   repeated: { group: Set<number>, unit: Set<number> }, highest: { group: number, unit: number } }} Piece
 */
import { get, isTable, keys, list } from './lua.js';
import { CATEGORIES, SIDES } from './state.js';

/** The function, with its answer for each object kept as long as that object lives. */
export function memo(read) {
  const kept = new WeakMap();
  return (owner) => {
    if (!kept.has(owner)) kept.set(owner, read(owner));
    return kept.get(owner);
  };
}

/** The highest of these ids, or 0. What is no whole number is no id. */
export function highestOf(ids) {
  let top = 0;
  for (const id of ids) if (Number.isSafeInteger(id) && id > top) top = id;
  return top;
}

/** One piece: the tables of its groups, and their keys in the list. */
function newPiece(where, tables, places) {
  const { side, at, country, countryId, category } = where,
    piece = { where, category, all: [], groups: new Map(), units: new Map(), repeated: { group: new Set(), unit: new Set() } };
  const add = (kind, map, id, placement) => (map.has(id) ? piece.repeated[kind].add(id) : map.set(id, placement));
  tables.forEach((table, i) => {
    const path = ['coalition', side, 'country', at, category, 'group', places[i]],
      placement = { id: get(table, 'groupId'), side, country, countryId, category, table, path };
    piece.all.push(placement);
    add('group', piece.groups, placement.id, placement);
    for (const unit of list(get(table, 'units'))) add('unit', piece.units, get(unit, 'unitId'), placement);
  });
  return { ...piece, highest: { group: highestOf(piece.groups.keys()), unit: highestOf(piece.units.keys()) } };
}

const PIECE = 32; // short enough to be read again for each group that is put, long enough for a big mission to have few of them
const WHERE = ['side', 'at', 'country', 'countryId', 'category'];
const byFirst = new WeakMap(); // the pieces, by the table of their first group
const byList = new WeakMap(); // the pieces of a list, by its table
const samePlace = (a, b) => WHERE.every((key) => a[key] === b[key]);

/** The piece that was read before if it still holds, or a new one. A country may change its place, when one before it goes away. */
function pieceOf(where, tables, places) {
  const known = byFirst.get(tables[0]);
  const holds = (placement, i) => placement.table === tables[i] && placement.path.at(-1) === places[i];
  if (known && samePlace(known.where, where) && known.all.length === tables.length && known.all.every(holds)) return known;
  const piece = newPiece(where, tables, places);
  byFirst.set(tables[0], piece);
  return piece;
}

function piecesOfList(where, groups) {
  const known = byList.get(groups);
  if (known && samePlace(known.where, where)) return known.pieces;
  const places = keys(groups).filter((key) => isTable(get(groups, key))),
    pieces = [];
  for (let from = 0; from < places.length; from += PIECE) {
    const some = places.slice(from, from + PIECE);
    pieces.push(
      pieceOf(
        where,
        some.map((key) => get(groups, key)),
        some,
      ),
    );
  }
  byList.set(groups, { where, pieces });
  return pieces;
}

const bySide = Object.fromEntries(SIDES.map((side) => [side, memo((countries) => piecesOfSide(side, countries))]));

function piecesOfSide(side, countries) {
  return keys(countries).flatMap((at) => {
    const country = get(countries, at),
      where = { side, at, country: get(country, 'name') ?? '', countryId: get(country, 'id') };
    return CATEGORIES.flatMap((category) => {
      const groups = get(country, category, 'group');
      return isTable(groups) ? piecesOfList({ ...where, category }, groups) : [];
    });
  });
}

/** The maps of the pieces as one: the first that knows an id answers, in the order of the file. */
class Across {
  constructor(all, name) {
    this.maps = all.map((piece) => piece[name]);
  }
  get(id) {
    for (const map of this.maps) {
      const found = map.get(id);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  has(id) {
    return this.maps.some((map) => map.has(id));
  }
}

class Index {
  constructor(all) {
    this.pieces = all;
    this.groups = new Across(all, 'groups');
    this.units = new Across(all, 'units');
    const twice = (kind, { maps }) => ({
      has: (id) => all.some((piece) => piece.repeated[kind].has(id)) || maps.reduce((n, map) => n + map.has(id), 0) > 1,
    });
    this.repeated = { group: twice('group', this.groups), unit: twice('unit', this.units) };
    this.placements = null;
  }
  get all() {
    this.placements ??= this.pieces.flatMap((piece) => piece.all);
    return this.placements;
  }
}

/**
 * The groups of a mission: `pieces`, `all` in the order of the file, `groups` by id, `units` by id (the group of each), and in `repeated`
 * the ids seen twice.
 * @param {object} root
 */
export const indexOf = memo((root) => {
  const countriesOf = (side) => get(root, 'coalition', side, 'country');
  return new Index(SIDES.flatMap((side) => (isTable(countriesOf(side)) ? bySide[side](countriesOf(side)) : [])));
});

/** The trigger zones of a mission, as tables. */
export function zoneTables(root) {
  return list(get(root, 'triggers', 'zones')).filter(isTable);
}

/** The ids that a mission uses. */
export function idsOf(root) {
  const { all } = indexOf(root);
  return {
    groupIds: new Set(all.map(({ id }) => id)),
    unitIds: new Set(all.flatMap(({ table }) => list(get(table, 'units')).map((unit) => get(unit, 'unitId')))),
    zoneIds: new Set(zoneTables(root).map((zone) => get(zone, 'zoneId'))),
  };
}

/** The highest id of each kind that a mission uses. */
export function highestIds(root) {
  const { pieces: all } = indexOf(root);
  return {
    group: highestOf(all.map((piece) => piece.highest.group)),
    unit: highestOf(all.map((piece) => piece.highest.unit)),
    zone: highestOf(zoneTables(root).map((zone) => get(zone, 'zoneId'))),
  };
}
