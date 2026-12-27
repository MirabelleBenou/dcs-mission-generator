/** What can be done to a chosen thing, from the bar under the map as from the panel. */
import { groupById, groupOfUnit } from '../core/views.js';
import { offset } from '../core/geo.js';
import { t } from './i18n.js';
import { confirmLoss } from './kit.js';
import { sayRefusal } from './refusals.js';

const BESIDE_M = [500, 1000, 2000];

/** Takes a thing away. If a trigger, a task or a link still names it, asks first. @param {import('./session.js').Session} session */
export const remove = (session, { kind, id }) => removeAnd(session, { kind, id }, 'op.delete');

async function removeAnd(session, ref, label, after = []) {
  const run = evenIfReferenced => session.store.run('apply_batch',
    { label, operations: [{ op: 'delete_objects', input: { refs: [ref], evenIfReferenced } }, ...after] }, label);
  const result = run(false);
  if (result.ok) return;
  const { code, params } = result.error.params;
  if (code !== 'STILL_REFERENCED') return void sayRefusal(result.error);
  const n = params.references.filter(({ breaks }) => breaks).length;
  if (await confirmLoss({ title: t('delete.named.title'), text: t('delete.named.text', { n }), verb: t('delete.named.verb') })) run(true);
}

/** Puts a copy of a group beside it, where the ground takes it, and chooses the copy. */
export function duplicate(session, id) {
  const { store } = session, group = groupById(store.state, id), refs = [{ kind: 'group', id }];
  const places = BESIDE_M.flatMap(far => [90, 135, 45, 180, 0, 225, 315, 270].map(way => offset(group, way, far)));
  let result = null;
  for (const to of places) {
    result = store.run('duplicate_objects', { refs, to }, 'op.duplicate');
    if (result.ok || !['BAD_GROUND', 'OUTSIDE_THEATRE'].includes(result.error.code)) break;
  }
  if (result.ok) session.selection.set(result.created[0]);
  else sayRefusal(result.error);
}

/** One unit more, like the chosen one or the last; or one less, the chosen one or the last. */
export function changeCount(session, way) {
  const { store, selection } = session, { state } = store, chosen = selection.get();
  const group = chosen.kind === 'unit' ? groupOfUnit(state, chosen.id) : groupById(state, chosen.id);
  const unit = group.units.find(({ id }) => id === chosen.id && chosen.kind === 'unit') ?? group.units.at(-1);
  if (way > 0) session.run('add_unit', { groupId: group.id, type: unit.type }, 'op.addUnit');
  else if (group.units.length > 1) takeOut(session, group, unit);
}

/** The others close up when the group stands in a formation. */
function takeOut(session, { id: groupId, meta, units }, unit) {
  const inOrder = meta?.formation && unit !== units.at(-1);
  const closeUp = inOrder ? [{ op: 'arrange_units', input: { groupId, layout: meta.formation } }] : [];
  removeAnd(session, { kind: 'unit', id: unit.id }, 'op.removeUnit', closeUp);
}
