/** Taking things away, and saying who still names them. */
import { assign, get, isTable, keys, list, relist, removeIn, setIn } from '../lua.js';
import { findUnit, findZone, locate, putZone, saveGroup, takeOutGroup } from '../edit.js';
import { pointsOf, putRoute } from '../route.js';
import { referencesTo } from '../references.js';
import { withMeta, withRoot } from '../state.js';
import { Refusal } from '../refusal.js';
import { REFUSALS, YES_NO, defineOp, fields, refs } from './define.js';
import { groupIdOfUnit, resolveRefs } from './refs.js';

/** The units that go away: whole groups of them, or some of a group. A group is never left empty: it goes with its last unit. */
function withEmptiedGroups(state, found) {
  const gone = new Set(found.filter((r) => r.kind === 'unit').map((r) => r.id));
  const emptied = [...new Set([...gone].map((id) => groupIdOfUnit(state, id)))].filter((id) =>
    list(get(locate(state, 'group', id).table, 'units')).every((unit) => gone.has(get(unit, 'unitId'))),
  );
  const kept = found.filter((r) => r.kind !== 'unit' || !emptied.includes(groupIdOfUnit(state, r.id)));
  return [...kept, ...emptied.map((id) => ({ kind: 'group', id }))];
}

function dropGroup(state, id) {
  const placement = locate(state, 'group', id),
    units = list(get(placement.table, 'units')).map((unit) => get(unit, 'unitId'));
  return withoutStocks(withoutObjective(takeOutGroup(state, placement), { group: id }), id, units);
}

function dropUnit(ctx, state, id) {
  const placement = findUnit(state, id),
    { table, category } = placement,
    units = get(table, 'units');
  const rest = list(units).filter((unit) => get(unit, 'unitId') !== id),
    next = setIn(table, ['units'], relist(units, rest));
  const [start, ...points] = pointsOf(table),
    first = { x: get(rest[0], 'x'), y: get(rest[0], 'y') };
  // the group starts where its first unit is
  const table2 = get(units, 1) === rest[0] ? next : putRoute(ctx, { table: next, category }, [assign(start, first), ...points]).table;
  return withoutStocks(saveGroup(state, placement, table2), null, [id]);
}

/** The stock of a depot or a pad goes with it, and a dynamic spawn that copied the group copies nothing: DCS writes 0 there. */
function withoutStocks(state, groupId, unitIds) {
  const root = state.docs.warehouses?.root;
  if (!root) return state;
  let next = unitIds.reduce((t, id) => (get(t, 'warehouses', id) === undefined ? t : removeIn(t, ['warehouses', id])), root);
  for (const section of groupId === null ? [] : ['airports', 'warehouses']) next = withoutModel(next, section, groupId);
  return withRoot(state, 'warehouses', next);
}

function withoutModel(root, section, groupId) {
  let next = root;
  for (const id of isTable(get(root, section)) ? keys(get(root, section)) : []) {
    for (const family of ['planes', 'helicopters']) {
      const types = get(root, section, id, 'aircrafts', family);
      for (const type of isTable(types) ? keys(types) : []) {
        const path = [section, id, 'aircrafts', family, type, 'linkDynTempl'];
        if (get(root, ...path) === groupId) next = setIn(next, path, 0);
      }
    }
  }
  return next;
}

function withoutObjective(state, gone) {
  const { objective } = state.meta,
    [[kind, id]] = Object.entries(gone);
  return objective?.[kind] === id ? withMeta(state, { objective: null }) : state;
}

function dropZone(state, id) {
  const targets = state.meta.targets.some((t) => t.zoneId === id)
    ? state.meta.targets.map((t) => (t.zoneId === id ? { ...t, zoneId: null } : t))
    : null;
  const next = putZone(state, findZone(state, id), null);
  return targets ? withMeta(next, { targets }) : next;
}

function dropTarget(state, id) {
  const { targets } = state.meta,
    { zoneId } = targets.find((t) => t.id === id);
  const next = withoutObjective(withMeta(state, { targets: targets.filter((t) => t.id !== id) }), { target: id });
  return zoneId ? putZone(next, findZone(next, zoneId), null) : next;
}

export const deleteObjects = defineOp({
  name: 'delete_objects',
  summary: 'Takes things away, and says what still names them.',
  input: fields({ refs: refs(['group', 'unit', 'zone', 'target']), 'evenIfReferenced?': YES_NO }),
  refuses: [
    REFUSALS.notFound,
    {
      code: 'STILL_REFERENCED',
      when: 'a trigger, a task, a link or a stock names it, and `evenIfReferenced` is not given; `references` says which',
    },
    { code: 'KEPT_AS_IS', when: 'a zone that follows a unit' },
  ],
  returns: { deleted: 'the refs that went away', broken: 'the references that now lead nowhere, left as they are' },
  run(ctx, { refs: wanted, evenIfReferenced = false }) {
    const asked = resolveRefs(ctx.state, wanted),
      found = withEmptiedGroups(ctx.state, asked);
    const zonesOfTargets = found
      .filter((r) => r.kind === 'target')
      .map((r) => ctx.state.meta.targets.find((t) => t.id === r.id).zoneId)
      .filter((id) => id && !found.some((r) => r.kind === 'zone' && r.id === id))
      .map((id) => ({ kind: 'zone', id }));
    const references = referencesTo(ctx.state, [...found, ...zonesOfTargets]),
      broken = references.filter((r) => r.breaks);
    if (broken.length && !evenIfReferenced) throw new Refusal('STILL_REFERENCED', { references });
    // a target takes its own zone with it, so the targets go first
    const drops = { target: dropTarget, group: dropGroup, unit: (state, id) => dropUnit(ctx, state, id), zone: dropZone };
    let { state } = ctx;
    for (const kind of Object.keys(drops)) for (const ref of found.filter((r) => r.kind === kind)) state = drops[kind](state, ref.id);
    const maybe = references.filter((r) => !r.breaks && r.by.kind !== 'target');
    const warnings = maybe.map(({ by, field }) => ({
      code: by.kind === 'objective' ? 'OBJECTIVE_GONE' : 'NAME_IN_SCRIPT',
      params: { by, name: field },
      refs: [],
    }));
    return { state, changed: found, warnings, deleted: found, broken };
  },
});
