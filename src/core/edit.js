/**
 * What the operations share to change a mission: finding a group or refusing, putting one in, taking one out, choosing ids and names.
 * Every function gives a new state.
 */
import { append, assign, fromJS, get, isTable, keys, list, relist, removeIn, setIn } from './lua.js';
import { withGroupMeta, withMeta, withOrigin, withRoot } from './state.js';
import { groupById } from './views.js';
import { highestIds, highestOf, indexOf, zoneTables } from './walk.js';
import { mentionedNumbers } from './references.js';
import { translated, withNamesInKeys } from './dictionary.js';
import { countryInfo } from './tables.js';
import { Refusal } from './refusal.js';

export const mission = (state) => state.docs.mission.root;

/** Where a group sits, whatever is in it. Refused: NOT_FOUND; AMBIGUOUS_ID, for two groups with one id cannot be told apart. */
export function locate(state, kind, id) {
  const index = indexOf(mission(state));
  if (index.repeated[kind].has(id)) throw new Refusal('AMBIGUOUS_ID', { kind, id });
  const placement = (kind === 'group' ? index.groups : index.units).get(id);
  if (!placement) throw new Refusal('NOT_FOUND', { kind, id });
  return placement;
}

/** Where a group sits, for an operation that changes it. One that has no unit, no point or no place is kept as it is. */
export function findGroup(state, id) {
  return whole(locate(state, 'group', id), { kind: 'group', id });
}

/** Where the group of a unit sits, in the same way. */
export function findUnit(state, id) {
  return whole(locate(state, 'unit', id), { kind: 'unit', id });
}

function whole(placement, ref) {
  const units = get(placement.table, 'units'),
    points = get(placement.table, 'route', 'points');
  const placed = (table) => Number.isFinite(get(table, 'x')) && Number.isFinite(get(table, 'y'));
  if (![placement.table, get(units, 1), get(points, 1), ...list(units), ...list(points)].every(placed))
    throw new Refusal('KEPT_AS_IS', { ...ref, why: 'incomplete' });
  return placement;
}

/**
 * The table of a trigger zone and its place in the list, or NOT_FOUND. A zone that follows a unit is kept as it is: its position means
 * something else.
 */
export function findZone(state, id) {
  const table = zoneTables(mission(state)).find((zone) => get(zone, 'zoneId') === id);
  if (!table) throw new Refusal('NOT_FOUND', { kind: 'zone', id });
  if (get(table, 'linkUnit') !== undefined) throw new Refusal('KEPT_AS_IS', { kind: 'zone', id, why: 'linked' });
  return table;
}

/** The state with a zone changed, added (`before` null) or taken away (`after` null). */
export function putZone(state, before, after) {
  const all = zoneTables(mission(state)),
    path = ['triggers', 'zones'];
  const next = before ? all.flatMap((zone) => (zone !== before ? [zone] : after ? [after] : [])) : [...all, fromJS(after)];
  const old = get(mission(state), ...path);
  return withRoot(state, 'mission', setIn(mission(state), path, relist(isTable(old) ? old : fromJS({}), next)));
}

/** The state with a group changed by the user: from now on the generator leaves it alone. */
export function saveGroup(state, placement, table) {
  if (table === placement.table) return state;
  const [worded, named] = withNamesInKeys(state, table, placement.table);
  return touch(withRoot(worded, 'mission', setIn(mission(worded), placement.path, named)), originOf(state, placement));
}

/** What a group was before the user changed it for the first time: that is what `restore_group` puts back. */
export function originOf(state, { id, side, country, category, table }) {
  return (
    state.origins?.[id] ?? Object.freeze({ side, country, category, table, name: groupById(state, id).name, meta: state.meta.groups[id] })
  );
}

/** The state with a group marked as changed by the user. */
export function touch(state, origin) {
  const id = get(origin.table, 'groupId');
  return withOrigin(withGroupMeta(state, id, { touched: true }), id, origin);
}

/**
 * The state with its groups marked as they were before. For who puts by batch, as the generator does: a group that it changes is not one
 * that the user has taken in hand. One of the file still gets an entry, so that the checks look at it.
 */
export function asUntouched(before, after) {
  const old = before.meta.groups,
    changed = Object.keys(after.meta.groups).filter((id) => after.meta.groups[id].touched && !old[id]?.touched);
  const asOld = changed.map((id) => {
    const { touched, ...notes } = after.meta.groups[id];
    return [id, Object.freeze(old[id] ? { ...notes, ...(old[id].touched === false && { touched: false }) } : { ...notes, touched: false })];
  });
  const kept = changed.reduce((state, id) => withOrigin(state, id, before.origins?.[id]), after);
  return withMeta(kept, { groups: Object.freeze({ ...after.meta.groups, ...Object.fromEntries(asOld) }) });
}

/**
 * The state with one more group. The country joins its side when no side has it yet; COUNTRY_ON_OTHER_SIDE if the other one does.
 * @param {{ tables: object }} ctx
 * @param {{ side: string, country: string, category: string }} where
 */
export function insertGroup({ tables }, state, { side, country, category }, group, meta) {
  const [joined, table] = withNamesInKeys(joinSide(tables, state, side, country), group),
    root = mission(joined);
  const countries = ['coalition', side, 'country'],
    id = countryInfo(tables, country)?.id;
  const known = get(root, ...countries),
    at = isTable(known) ? keys(known).find((key) => get(known, key, 'id') === id) : undefined;
  const list0 = isTable(known) ? known : fromJS({});
  const [withCountry, key] = at === undefined ? append(list0, { id, name: country }) : [list0, at];
  const place = [key, category, 'group'],
    old = get(withCountry, ...place);
  const [grown] = append(isTable(old) ? old : fromJS({}), table);
  const next = withRoot(joined, 'mission', withCounter(setIn(root, countries, setIn(withCountry, place, grown)), highestWith(root, table)));
  return meta ? withGroupMeta(next, get(table, 'groupId'), meta) : next;
}

/** DCS wants the country of every group in the list of its side, or it asks to share the countries out again when the mission is opened. */
function joinSide(tables, state, side, country) {
  const info = countryInfo(tables, country);
  if (!info) throw new Refusal('UNKNOWN_COUNTRY', { country });
  const other = sideOfCountry(state, info.id);
  if (other === side) return state;
  // a neutral country that has something on the map stays neutral: changing sides would leave its groups on the wrong one
  const standsIn = indexOf(mission(state)).pieces.find(({ where }) => where.countryId === info.id && where.side !== side)?.where.side;
  const taken = other === 'blue' || other === 'red' ? other : standsIn;
  if (taken) throw new Refusal('COUNTRY_ON_OTHER_SIDE', { country, side: taken });
  let root = mission(state);
  if (other)
    root = setIn(
      root,
      ['coalitions', other],
      relist(
        get(root, 'coalitions', other),
        list(get(root, 'coalitions', other)).filter((id) => id !== info.id),
      ),
    );
  const members = get(root, 'coalitions', side);
  return withRoot(state, 'mission', setIn(root, ['coalitions', side], append(isTable(members) ? members : fromJS({}), info.id)[0]));
}

/** The side whose list holds a country, or undefined. */
export function sideOfCountry(state, countryId) {
  return ['blue', 'red', 'neutrals'].find((side) => list(get(mission(state), 'coalitions', side)).includes(countryId));
}

/** The state without a group. What it leaves empty goes with it, as DCS does: the category, then the country. */
export function takeOutGroup(state, { path, table }) {
  const place = path.slice(0, -1),
    root = mission(state),
    rest = list(get(root, ...place)).filter((group) => group !== table);
  const next = rest.length
    ? setIn(root, place, relist(get(root, ...place), rest))
    : withoutEmptyCountry(removeIn(root, place.slice(0, -1)), path.slice(0, 3), path[3]);
  const id = get(table, 'groupId'),
    kept = withOrigin(withRoot(state, 'mission', next), id, undefined),
    { [id]: gone, ...others } = kept.meta.groups;
  return gone ? withMeta(kept, { groups: Object.freeze(others) }) : kept;
}

function withoutEmptyCountry(root, path, key) {
  const country = get(root, ...path, key);
  if (keys(country).some((k) => isTable(get(country, k)))) return root;
  return setIn(
    root,
    path,
    relist(
      get(root, ...path),
      list(get(root, ...path)).filter((c) => c !== country),
    ),
  );
}

/** The highest id of the groups and of the units of a mission, once this group is in it. */
function highestWith(root, table) {
  const { group, unit } = highestIds(root);
  return highestOf([group, unit, get(table, 'groupId'), ...list(get(table, 'units')).map((u) => get(u, 'unitId'))]);
}

/** The counter of the DCS editor stays above our ids. */
function withCounter(root, top) {
  return get(root, 'currentKey') >= top ? root : setIn(root, ['currentKey'], top);
}

/**
 * The first ids that nobody has and that nothing in the file says any more: a trigger that names a group that is gone must not find another
 * in its place. For the units, the first of `units` ids that follow one another.
 */
export function nextIds(state, units = 1) {
  const used = highestIds(mission(state)),
    mentioned = mentionedNumbers(state);
  const next = (kind, count) => {
    let first = Math.max(used[kind], state.floor ?? 0) + 1;
    for (let id = first; id < first + count; id++) if (mentioned.has(id)) first = id + 1;
    return first;
  };
  return { group: next('group', 1), unit: next('unit', units), zone: next('zone', 1) };
}

/** The highest number of anything that operations number. */
export const highestNumber = (state) =>
  highestOf([...Object.values(highestIds(mission(state))), ...state.meta.targets.map(({ id }) => id)]);

/** The names that are taken, in several sets, and those that are being given. */
class Taken {
  constructor(sets) {
    this.sets = [...sets, new Set()];
  }
  has(name) {
    for (const names of this.sets) if (names.has(name)) return true;
    return false;
  }
  add(name) {
    this.sets.at(-1).add(name);
  }
}

const names = new WeakMap(); // by piece

/** The names in a piece of the mission. They may be keys of the dictionary: with another dictionary they are read again. */
function namesIn(state, piece) {
  const known = names.get(piece),
    dictionary = state.docs.dictionary?.root;
  if (known && known.dictionary === dictionary) return known;
  const nameOf = (table) => translated(state, get(table, 'name')),
    units = piece.all.flatMap(({ table }) => list(get(table, 'units')));
  const found = { dictionary, group: new Set(piece.all.map(({ table }) => nameOf(table))), unit: new Set(units.map(nameOf)) };
  names.set(piece, found);
  return found;
}

/** The names of the groups, of the units and of the zones. DCS renames a group whose name is taken, and scripts then lose it. */
export function usedNames(state) {
  const found = indexOf(mission(state)).pieces.map((piece) => namesIn(state, piece));
  return {
    group: new Taken(found.map(({ group }) => group)),
    unit: new Taken(found.map(({ unit }) => unit)),
    zone: new Taken([new Set(zoneTables(mission(state)).map((zone) => translated(state, get(zone, 'name'))))]),
  };
}

/** The name itself if it is free, else the same with a number after it. */
export function freeName(wanted, used) {
  if (!used.has(wanted)) return wanted;
  const [, stem, digits] = /^(.*?)(?:-(\d+))?$/s.exec(wanted);
  let n = Number(digits ?? 0) + 1;
  while (used.has(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}

/** Refuses a name that is taken, and gives one that is free. */
export function checkName(kind, name, used) {
  if (used[kind].has(name)) throw new Refusal('NAME_TAKEN', { kind, name, free: freeName(name, used[kind]) });
}

/** The table of a group with the same fields changed in every unit. `change` gives the new fields of a unit, or null to leave it. */
export function mapUnits(table, change) {
  const units = get(table, 'units');
  return setIn(
    table,
    ['units'],
    relist(
      units,
      list(units).map((unit, i) => {
        const fields = change(unit, i);
        return fields ? assign(unit, fields) : unit;
      }),
    ),
  );
}
