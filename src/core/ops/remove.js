/** Taking things away, and saying who still names them. */
import { assign, get, list, relist, removeIn, renumber, setIn } from '../lua.js';
import { findUnit, findZone, locate, putZone, saveGroup, takeOutGroup } from '../edit.js';
import { pointsOf, putRoute } from '../route.js';
import { leaveDecks } from '../decks.js';
import { lifeAboard } from '../life-aboard.js';
import { citationsOfStocks, referencesTo } from '../references.js';
import { withMeta, withRoot } from '../state.js';
import { withZonesHeld } from '../links.js';
import { sentencesNaming } from '../triggers/check.js';
import { ownZones } from '../triggers/ours.js';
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

/** The units of the ships that go away. */
const shipsAmong = (state, found) => found.flatMap(({ kind, id }) => {
  const { category, table } = kind === 'group' ? locate(state, 'group', id) : kind === 'unit' ? findUnit(state, id) : {};
  if (category !== 'ship') return [];
  return kind === 'unit' ? [id] : list(get(table, 'units')).map((unit) => get(unit, 'unitId'));
});

/** What gave life to the decks of these ships, but for what goes away already: it goes with them, and nobody is asked. */
const withThem = (state, found) => lifeAboard(state, shipsAmong(state, found))
  .filter((id) => !found.some((ref) => ref.kind === 'group' && ref.id === id)).map((id) => ({ kind: 'group', id }));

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

/**
 * The stock of a depot or a pad goes with it. What the other stocks say of the things that go away goes too, as the DCS editor does: a
 * dynamic spawn that copied the group copies nothing (0), and the depot supplies nobody.
 */
function withoutStocks(state, groupId, unitIds) {
  const root = state.docs.warehouses?.root;
  if (!root) return state;
  const left = unitIds.reduce((t, id) => (get(t, 'warehouses', id) === undefined ? t : removeIn(t, ['warehouses', id])), root);
  const gone = citationsOfStocks(left).filter(({ kind, id }) => (kind === 'group' ? id === groupId : unitIds.includes(id))),
    [models, suppliers] = [gone.filter((c) => c.kind === 'group'), gone.filter((c) => c.kind === 'unit')];
  const next = models.reduce((t, { path }) => setIn(t, path, 0), left);
  return withRoot(
    state,
    'warehouses',
    suppliers.reduceRight((t, { path }) => withoutPlace(t, path), next),
  );
}

/** The table without one entry of a list; those that follow it move up. */
function withoutPlace(root, path) {
  const place = path.slice(0, -1);
  return setIn(root, place, renumber(removeIn(get(root, ...place), path.slice(-1))));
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
  touches: true,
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
  returns: {
    deleted: 'the refs that went away',
    broken: 'the references that led there: those of a stock went away too, a zone that went with it stays, the others now lead nowhere',
  },
  run(ctx, { refs: wanted, evenIfReferenced = false }) {
    const asked = resolveRefs(ctx.state, wanted),
      some = withEmptiedGroups(ctx.state, asked),
      found = [...some, ...withThem(ctx.state, some)];
    const zonesOfTargets = found
      .filter((r) => r.kind === 'target')
      .map((r) => ctx.state.meta.targets.find((t) => t.id === r.id).zoneId)
      .filter(Boolean)
      .map((id) => ({ kind: 'zone', id }));
    const gone = [...found, ...zonesOfTargets],
      own = ownZones(ctx.state, ctx.tables);
    // the zone of a sentence of ours is no reason to refuse: it goes on with the group, or the sentence says that it is gone
    // nor is the Link 16 of the flight that the aircraft leaves: its team is made again
    const leaves = (groupId) => gone.some((r) => r.kind === 'unit' && findUnit(ctx.state, r.id).id === groupId);
    const references = referencesTo(ctx.state, gone).filter(
        ({ by, field }) =>
          (field !== 'linkUnit' || by.kind !== 'zone' || !own.has(by.id)) && (field !== 'missionUnitId' || !leaves(by.id)),
      ),
      broken = references.filter((r) => r.breaks);
    if (broken.length && !evenIfReferenced) throw new Refusal('STILL_REFERENCED', { references });
    // a target takes its own zone with it, so the targets go first
    const drops = { target: dropTarget, group: dropGroup, unit: (state, id) => dropUnit(ctx, state, id), zone: dropZone };
    let { state } = ctx;
    for (const kind of Object.keys(drops)) for (const ref of found.filter((r) => r.kind === kind)) state = drops[kind](state, ref.id);
    state = withZonesHeld(ctx.state, state, own);
    const ashore = leaveDecks(ctx, state, shipsAmong(ctx.state, found));
    ({ state } = ashore);
    const say = (code, { by, field }) => ({ code, params: { by, name: field }, refs: [] }),
      maybe = references.filter((r) => !r.breaks && r.by.kind !== 'target');
    const warnings = [
      ...maybe.map((r) => say(r.by.kind === 'objective' ? 'OBJECTIVE_GONE' : 'NAME_IN_SCRIPT', r)),
      ...sentencesNaming(ctx.state, ctx.tables, gone).map((r) => say('SENTENCE_NAMES_IT', r)),
      ...ashore.left.map(({ groupId, name }) => ({ code: 'DECK_GONE', params: { name }, refs: [{ kind: 'group', id: groupId }] })),
    ];
    return { state, changed: found, warnings, deleted: found, broken };
  },
});
