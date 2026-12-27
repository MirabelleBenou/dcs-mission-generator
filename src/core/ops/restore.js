/** A group as it was before the user changed it. */
import { assign, get, list, relist, setIn } from '../lua.js';
import { checkName, findGroup, insertGroup, mission, nextIds, saveGroup, setText, takeOutGroup, usedNames } from '../edit.js';
import { withMeta } from '../state.js';
import { indexOf } from '../walk.js';
import { groupById } from '../views.js';
import { Refusal } from '../refusal.js';
import { ID, REFUSALS, defineOp, fields } from './define.js';

/** Can `restore_group` do something for this group? What was put by hand has nothing to go back to. */
export function canRestore(state, groupId) {
  const { meta } = groupById(state, groupId) ?? {};
  return Boolean(meta?.touched && meta.source !== 'placed' && state.origins?.[groupId]);
}

/** The units that went away since may have left their ids to others: they come back under new ones. */
function withFreeIds(state, table, groupId) {
  const { units } = indexOf(mission(state)),
    first = nextIds(state).unit,
    all = list(get(table, 'units'));
  const isTaken = (unit) => units.has(get(unit, 'unitId')) && get(units.get(get(unit, 'unitId')).table, 'groupId') !== groupId;
  if (!all.some(isTaken)) return table;
  return setIn(
    table,
    ['units'],
    relist(
      get(table, 'units'),
      all.map((unit, i) => (isTaken(unit) ? assign(unit, { unitId: first + i }) : unit)),
    ),
  );
}

export const restoreGroup = defineOp({
  name: 'restore_group',
  summary: 'Puts a group back as it came, from the file or from the generator: its place, its units, its route, its settings.',
  input: fields({ groupId: ID }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.nameTaken,
    { code: 'NOTHING_TO_RESTORE', when: 'the group was put by hand, or nobody changed it since the mission was opened' },
  ],
  run(ctx, { groupId }) {
    const { state } = ctx,
      placement = findGroup(state, groupId);
    if (!canRestore(state, groupId)) throw new Refusal('NOTHING_TO_RESTORE', { kind: 'group', id: groupId });
    const { side, country, category, table, name, meta } = state.origins[groupId],
      now = groupById(state, groupId).name;
    if (name !== now) checkName('group', name, usedNames(state));
    const origin = withFreeIds(state, table, groupId);
    const next =
      placement.side === side && placement.country === country
        ? saveGroup(state, placement, origin)
        : insertGroup(ctx, takeOutGroup(state, placement), { side, country, category }, origin, meta);
    const named = groupById(next, groupId).name === name ? next : setText(next, [...findGroup(next, groupId).path, 'name'], name);
    const { [groupId]: touched, ...others } = named.meta.groups,
      { [groupId]: origins, ...kept } = named.origins ?? {};
    const groups = Object.freeze(meta ? { ...others, [groupId]: meta } : others);
    return { state: Object.freeze({ ...withMeta(named, { groups }), origins: Object.freeze(kept) }),
      changed: [{ kind: 'group', id: groupId }] };
  },
});
