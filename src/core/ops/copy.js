/** Copying things, and giving a group to another country. */
import { assign, get, isTable, list, relist, removeIn, setIn } from '../lua.js';
import {
  findGroup,
  findZone,
  freeName,
  insertGroup,
  mapUnits,
  nextIds,
  originOf,
  putZone,
  sideOfCountry,
  takeOutGroup,
  touch,
  usedNames,
} from '../edit.js';
import { callsignNames, callsignsOfFlight } from '../callsigns.js';
import { withNamesInFull } from '../dictionary.js';
import { isParked, pointsOf, putRoute, shiftGroup } from '../route.js';
import { citationsOfGroup } from '../references.js';
import { airbaseSides, groupById } from '../views.js';
import { chooseStands, onStand } from '../stands.js';
import { countryHas, countryInfo } from '../tables.js';
import { defaultLivery } from '../liveries.js';
import { withGroupMeta, withRoot } from '../state.js';
import { isAircraft, placeOf } from '../kinds.js';
import { Refusal } from '../refusal.js';
import { ID, METRES, NAME, POINT, REFUSALS, defineOp, fields, refs } from './define.js';
import { ROOM, anchorOf, eachWithRoom, requireStands, withRoom } from './place.js';
import { resolveRefs } from './refs.js';

const USUAL_GAP_M = 100;

/** The table with new callsigns for all its units, in the form of a country. */
function recalled(ctx, state, table, { country, category }) {
  const all = list(get(table, 'units'));
  const called = callsignsOfFlight(ctx.tables, state, { country, type: get(all[0], 'type'), category, count: all.length });
  return mapUnits(table, (unit, i) => ({ callsign: called[i] }));
}

/** The table with another stand for each unit, on the same airfield. A pad has no second stand, and neither has a carrier. */
function onOtherStands(ctx, state, table, category) {
  const airbaseId = get(pointsOf(table)[0], 'airdromeId'),
    all = list(get(table, 'units'));
  if (airbaseId === undefined || !ctx.terrain) throw new Refusal('NO_FREE_STAND', { airbaseId: airbaseId ?? null });
  const stands = chooseStands({ ...ctx, state }, airbaseId, category, get(all[0], 'type'), all.length, {
    from: { x: get(all[0], 'x'), y: get(all[0], 'y') },
  });
  const [start, ...rest] = pointsOf(table),
    placed = mapUnits(table, (unit, i) => onStand(stands[i]));
  // another start is another first leg: its hour and the headings follow
  return putRoute(ctx, { table: placed, category }, [assign(start, placeOf(get(placed, 'units', 1))), ...rest]).table;
}

/** The table of a copy that starts from the same base: on other stands, or on the same runway, where flights wait for one another. */
function besideParked(ctx, state, { table, category }) {
  return get(pointsOf(table)[0], 'action') === 'From Runway' ? table : onOtherStands(ctx, state, table, category);
}

/** One copy of a group. `unitIds`: the ids of its units, the old and the new, so that the copies cite each other and not the originals. */
function copyGroup(ctx, state, id, by, nearbyM) {
  const placement = findGroup(state, id),
    { side, country, category } = placement,
    view = groupById(state, id);
  if (view.units.some((unit) => unit.linkedTo !== null) && category === 'static')
    throw new Refusal('KEPT_AS_IS', { kind: 'group', id, why: 'linked' });
  const parked = isParked(placement.table),
    next = nextIds(state, view.units.length),
    used = usedNames(state),
    name = freeName(view.name, used.group);
  const { put: moved, asideM } = parked
    ? { put: besideParked(ctx, state, placement), asideM: 0 }
    : withRoom(by, nearbyM, (shift) => {
        const { table } = shiftGroup(ctx, placement, shift);
        requireStands(ctx, table, category);
        return table;
      });
  const unitIds = view.units.map((unit, i) => [unit.id, next.unit + i]);
  const renamed = mapUnits(moved, (unit, i) => {
    const unitName = freeName(view.units[i].name === view.name ? name : `${name}-${i + 1}`, used.unit);
    used.unit.add(unitName);
    return { unitId: next.unit + i, name: unitName };
  });
  const named = withNamesInFull(state, assign(renamed, { groupId: next.group, name }));
  let table = removeIn(named, ['dynSpawnTemplate']);
  if (isAircraft(category)) table = recalled(ctx, state, table, { country, category });
  const { formation, spacingM } = view.meta ?? {},
    notes = { source: 'placed', role: 'placed', ...(formation && { formation, spacingM }) };
  const added = insertGroup(ctx, state, { side, country, category }, table, notes);
  return { state: copyStocks(added, view.units, next.unit), id: next.group, unitIds, asideM };
}

/** A depot and a pad come with their stock. */
function copyStocks(state, units, firstId) {
  const root = state.docs.warehouses?.root;
  const next = units.reduce((t, unit, i) => {
    const stock = get(t, 'warehouses', unit.id);
    return isTable(stock) ? setIn(t, ['warehouses', firstId + i], stock) : t;
  }, root);
  return root ? withRoot(state, 'warehouses', next) : state;
}

/** What the copies cite among the things that were copied too becomes the copy. */
function follow(state, ids) {
  let next = state;
  for (const id of ids.group.values()) {
    const { path, table } = findGroup(next, id);
    const own = citationsOfGroup(table)
      .filter((c) => ids[c.kind]?.has(c.id))
      .reduce((t, c) => setIn(t, c.path, ids[c.kind].get(c.id)), table);
    next = withRoot(next, 'mission', setIn(next.docs.mission.root, path, own));
  }
  return withTemplates(next, ids.group);
}

/** A template that was copied whole is one still: its groups say so, as those they come from. */
function withTemplates(state, copies) {
  let next = state;
  for (const [id, copy] of copies) {
    const { template, level, threatPoints, set } = state.meta.groups[id] ?? {};
    if (!template || (set && !copies.has(set))) continue;
    next = withGroupMeta(next, copy, { template, level, threatPoints, ...(set && { set: copies.get(set) }) });
  }
  return next;
}

function copyZone(state, id, by) {
  const zone = findZone(state, id),
    used = usedNames(state).zone,
    zoneId = nextIds(state).zone,
    corners = get(zone, 'verticies');
  const shift = (t) => assign(t, { x: get(t, 'x') + by.x, y: get(t, 'y') + by.y });
  const copy = assign(shift(zone), { zoneId, name: freeName(String(get(zone, 'name')), used) });
  return {
    state: putZone(state, null, corners ? setIn(copy, ['verticies'], relist(corners, list(corners).map(shift))) : copy),
    id: zoneId,
  };
}

export const duplicateObjects = defineOp({
  name: 'duplicate_objects',
  summary: 'Copies groups and zones somewhere else, with all their settings.',
  input: fields({
    refs: refs(['group', 'zone']),
    to: POINT,
    'count?': { type: 'integer', minimum: 1, maximum: 50 },
    'offsetM?': METRES,
    'nearbyM?': METRES,
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.noTime,
    { code: 'NO_STAND', when: 'no other stand is free for a flight that is on its own' },
    { code: 'NO_FREE_STAND', when: 'a flight on a pad or on a ship, or an airfield that we do not know' },
    { code: 'KEPT_AS_IS', when: 'a zone or a static that follows a unit' },
  ],
  returns: { created: 'the refs of the copies, in the order they were asked for', ...ROOM },
  run(ctx, { refs: wanted, to, count = 1, offsetM = USUAL_GAP_M, nearbyM = 0 }) {
    const found = resolveRefs(ctx.state, wanted),
      from = anchorOf(ctx.state, found[0]),
      created = [],
      aside = [],
      left = [];
    let { state } = ctx;
    for (let copy = 0; copy < count; copy++) {
      const by = { x: to.x - from.x, y: to.y - from.y + copy * offsetM },
        ids = { group: new Map(), unit: new Map(), zone: new Map() };
      const copied = eachWithRoom(state, found, nearbyM, (now, { kind, id }) =>
        kind === 'group' ? copyGroup(ctx, now, id, by, nearbyM) : copyZone(now, id, by),
      );
      for (const { ref, step } of copied.done) {
        ids[ref.kind].set(ref.id, step.id);
        step.unitIds?.forEach(([old, now]) => ids.unit.set(old, now));
        created.push({ kind: ref.kind, id: step.id });
        if (step.asideM) aside.push({ groupId: step.id, byDistanceM: step.asideM });
      }
      left.push(...copied.left);
      state = follow(copied.state, ids);
    }
    return { state, changed: created, created, aside, left };
  },
});

export const changeSide = defineOp({
  name: 'change_side',
  touches: true,
  summary: 'Gives a group to another country, and to the side of that country.',
  input: fields({ groupId: ID, country: NAME }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.unknownCountry,
    REFUSALS.notInCountry,
    { code: 'COUNTRY_WITHOUT_SIDE', when: 'the country is neutral, or on no side' },
  ],
  returns: { side: 'the side of the group now' },
  run(ctx, { groupId, country }) {
    const { state, tables } = ctx,
      placement = findGroup(state, groupId),
      { table, category } = placement,
      info = countryInfo(tables, country);
    if (!info) throw new Refusal('UNKNOWN_COUNTRY', { country });
    const side = sideOfCountry(state, info.id);
    if (side !== 'blue' && side !== 'red') throw new Refusal('COUNTRY_WITHOUT_SIDE', { country });
    if (placement.countryId === info.id && placement.side === side) return { side };
    const strange = list(get(table, 'units'))
      .map((unit) => get(unit, 'type'))
      .find((type) => !countryHas(tables, country, category, type));
    if (strange) throw new Refusal('TYPE_NOT_IN_COUNTRY', { country, type: strange });
    const notes = state.meta.groups[groupId],
      without = takeOutGroup(state, placement),
      warnings = [],
      ref = { kind: 'group', id: groupId };
    let moved = repainted(tables, table, placement, { country, side });
    if (isAircraft(category) && !fitsForm(tables, table, country, category)) {
      moved = recalled(ctx, without, moved, { country, category });
      warnings.push({ code: 'CALLSIGNS_CHANGED', params: { country }, refs: [ref] });
    }
    const airbaseId = get(pointsOf(table)[0], 'airdromeId'),
      sideOfBase = airbaseSides(state)[airbaseId];
    if (sideOfBase && sideOfBase !== side)
      warnings.push({ code: 'AIRBASE_NOT_FRIENDLY', params: { airbaseId, side: sideOfBase }, refs: [ref] });
    const next = touch(insertGroup(ctx, without, { side, country, category }, moved, notes), originOf(state, placement));
    return { state: withStockSide(next, table, side), changed: [ref], warnings, side };
  },
});

/** An aircraft that wore the usual colours of its country takes those of the other; a livery that was chosen stays. */
function repainted(tables, table, from, to) {
  const isUsual = (unit) => get(unit, 'livery_id') && get(unit, 'livery_id') === defaultLivery(tables, get(unit, 'type'), from);
  if (!list(get(table, 'units')).some(isUsual)) return table;
  return mapUnits(table, (unit) => (isUsual(unit) ? { livery_id: defaultLivery(tables, get(unit, 'type'), to) } : null));
}

/** Are the callsigns already in the form of this country: numbers, or names it uses? */
function fitsForm(tables, table, country, category) {
  const names = callsignNames(tables, country, category, get(table, 'units', 1, 'type'));
  return list(get(table, 'units')).every((unit) =>
    names ? names.some((n) => String(get(unit, 'callsign', 'name')).startsWith(n)) : typeof get(unit, 'callsign') === 'number',
  );
}

/** The stock of a depot or a pad changes hands with it. */
function withStockSide(state, table, side) {
  const root = state.docs.warehouses?.root;
  if (!root) return state;
  const ids = list(get(table, 'units'))
    .map((unit) => get(unit, 'unitId'))
    .filter((id) => isTable(get(root, 'warehouses', id)));
  return withRoot(
    state,
    'warehouses',
    ids.reduce((t, id) => setIn(t, ['warehouses', id, 'coalition'], side), root),
  );
}
