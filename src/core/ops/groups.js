/** The settings of a group. */
import { assign, get } from '../lua.js';
import { checkName, findGroup, mapUnits, originOf, saveGroup, touch, usedNames } from '../edit.js';
import { setText } from '../dictionary.js';
import { requireFrequency } from '../fitness.js';
import { withOrders } from '../orders.js';
import { followed } from '../radios.js';
import { referencesTo } from '../references.js';
import { isOnlyLocked } from '../locks.js';
import { groupById } from '../views.js';
import { withGroupMeta, withMeta } from '../state.js';
import { indexOf } from '../walk.js';
import { Refusal } from '../refusal.js';
import { ID, NAME, ORDERS, REFUSALS, YES_NO, defineOp, fields } from './define.js';

/** The fields of a group in the Lua table, by their name here, and the categories they mean something for. */
export const GROUP_KEYS = {
  lateActivation: { key: 'lateActivation', for: ['vehicle', 'plane', 'helicopter', 'ship'] },
  visibleBefore: { key: 'visible', for: ['vehicle', 'ship'] },
  uncontrolled: { key: 'uncontrolled', for: ['plane', 'helicopter'] },
  hiddenOnMap: { key: 'hidden' },
  hiddenOnMfd: { key: 'hiddenOnMFD' },
  hiddenOnPlanner: { key: 'hiddenOnPlanner' },
  spawnChancePct: { key: 'probability', for: ['vehicle', 'plane', 'helicopter', 'ship'] },
  frequencyMhz: { key: 'frequency', for: ['plane', 'helicopter'] },
  modulation: { key: 'modulation', for: ['plane', 'helicopter'], value: (name) => ['AM', 'FM'].indexOf(name) },
};

/** A new name in the place of the old one, with a word when a script knew the old one. */
export function rename(state, path, kind, ref, old, name) {
  if (name === undefined || name === old) return { state, warnings: [] };
  checkName(kind, name, usedNames(state));
  const files = referencesTo(state, [ref]).filter((r) => !r.breaks && r.field === old);
  return {
    state: setText(state, [...path, 'name'], name),
    warnings: files.map(({ by }) => ({ code: 'NAME_IN_SCRIPT', params: { by, name: old }, refs: [ref] })),
  };
}

/** The flight with the channels that follow its frequency, which was another. */
const retuned = ({ tables }, table, from) =>
  mapUnits(table, (unit) => {
    const next = followed(tables, unit, { from: from ?? null, to: get(table, 'frequency') });
    return next === unit ? null : { Radio: get(next, 'Radio') };
  });

export const setGroup = defineOp({
  name: 'set_group',
  touches: true,
  summary:
    'Changes the settings of a group; what is not given stays. The channel that DCS ties to the frequency of a flight follows it, unless ' +
    'somebody set it to another.',
  input: fields({
    groupId: ID,
    'name?': NAME,
    'frequencyMhz?': { type: 'number', minimum: 0.1, maximum: 1000 },
    'modulation?': { enum: ['AM', 'FM'] },
    'lateActivation?': YES_NO,
    'visibleBefore?': YES_NO,
    'uncontrolled?': YES_NO,
    'hiddenOnMap?': YES_NO,
    'hiddenOnMfd?': YES_NO,
    'hiddenOnPlanner?': YES_NO,
    'spawnChancePct?': { type: 'number', minimum: 0, maximum: 100 },
    'orders?': ORDERS,
    'locked?': YES_NO,
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.nameTaken,
    REFUSALS.notForCategory,
    { code: 'BAD_FREQUENCY', when: 'no radio of this aircraft has it; `bandsMhz` gives those it has' },
  ],
  returns: { group: 'the group now, as in `groups(state)`' },
  run(ctx, { groupId, name, locked, orders = {}, ...wanted }) {
    const placement = findGroup(ctx.state, groupId),
      { table, category, path } = placement,
      ref = { kind: 'group', id: groupId };
    const wrong = Object.keys(wanted).find((field) => GROUP_KEYS[field].for && !GROUP_KEYS[field].for.includes(category));
    if (wrong) throw new Refusal('NOT_FOR_CATEGORY', { field: wrong, category });
    if (wanted.frequencyMhz !== undefined) requireFrequency(ctx.tables, category, get(table, 'units', 1, 'type'), wanted.frequencyMhz);
    const changes = Object.entries(wanted).map(([field, value]) => [GROUP_KEYS[field].key, GROUP_KEYS[field].value?.(value) ?? value]);
    const ordered = assign(withOrders(placement, orders), Object.fromEntries(changes)),
      saved = saveGroup(ctx.state, placement, wanted.frequencyMhz === undefined ? ordered : retuned(ctx, ordered, get(table, 'frequency')));
    const { state: named, warnings } = rename(saved, path, 'group', ref, groupById(ctx.state, groupId).name, name);
    const renamed = named === saved ? named : touch(named, originOf(ctx.state, placement));
    const state = locked === undefined ? renamed : withGroupMeta(renamed, groupId, { locked });
    return { state, changed: [ref], warnings, group: groupById(state, groupId) };
  },
});

export const lockGroups = defineOp({
  name: 'lock_groups',
  summary:
    'Locks groups, or frees them: the next draw keeps a locked group where it is, and no operation moves it or takes it away. ' +
    'Those of a draw may be given back to it (`toDraw`): it draws them again, whatever somebody changed. Nothing for DCS.',
  input: fields({ groupIds: { type: 'array', minItems: 1, items: ID }, locked: YES_NO, 'toDraw?': YES_NO }),
  refuses: [REFUSALS.notFound],
  run({ state }, { groupIds, locked, toDraw = false }) {
    const { groups: there } = indexOf(state.docs.mission.root);
    for (const id of groupIds) if (!there.has(id)) findGroup(state, id);
    const { groups } = state.meta,
      isGivenBack = (id) => toDraw && !locked && groups[id]?.source === 'generated' && Boolean(groups[id].touched),
      others = groupIds.filter((id) => Boolean(groups[id]?.locked) !== locked || isGivenBack(id));
    if (!others.length) return { state };
    const next = { ...groups };
    for (const id of others) {
      const { touched, ...own } = groups[id] ?? {},
        notes = { ...own, ...(touched !== undefined && !isGivenBack(id) && { touched }), locked };
      // one of the file that is free again has nothing of ours left
      if (locked || !isOnlyLocked(notes)) next[id] = Object.freeze(notes);
      else delete next[id];
    }
    const changed = others.map((id) => ({ kind: 'group', id }));
    return { state: withMeta(state, { groups: Object.freeze(next) }), changed };
  },
});
