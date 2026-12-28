/** What the sentences of the mission become when a draw takes away what they name. */

import { sentencesOf } from '../core/triggers/ours.js';
import { refsOfValues } from '../core/triggers/recipes.js';
import { groupById } from '../core/views.js';

/**
 * A sentence that was about the objective of the last draw is about that of this one; what else it named of that draw is then what plays
 * the same part now. The others are left as they are: each says itself that what it names is gone.
 *
 * @param {{ before: object, removals: { op: string, input: object }[], tables: object }} drawn the mission before the draw, and what the
 *   draw takes away from it
 * @param {{ groupId?: number|string, targetId?: number|string }} objective that of this draw
 * @param {(slot: string|undefined) => number|string|undefined} placedIn the group that has this part in this draw
 * @returns {{ op: 'set_trigger', input: object }[]}
 */
export function followObjective({ before, removals, tables }, { groupId, targetId }, placedIn) {
  const gone = removals.flatMap(({ input }) => input.refs ?? []), removed = removals.map(({ input }) => input.sentenceId);
  const isGone = ({ kind, id }) => gone.some((ref) => ref.kind === kind && ref.id === id);
  const wasObjective = ({ kind, id }) => id === before.meta.objective?.[kind];
  const objective = groupId !== undefined ? { kind: 'group', id: groupId } : { kind: 'target', id: targetId };
  const nextOf = (ref) => {
    if (wasObjective(ref)) return objective;
    const id = ref.kind === 'group' ? placedIn(groupById(before, ref.id)?.meta?.slot) : undefined;
    return id === undefined ? undefined : { kind: 'group', id };
  };
  return sentencesOf(before, tables).filter(({ id }) => !removed.includes(id)).flatMap(({ id: sentenceId, values }) => {
    const lost = refsOfValues(values).filter(isGone);
    if (!lost.some(wasObjective)) return [];
    const found = lost.map(({ field, ...ref }) => [field, asValue(field, nextOf(ref))]);
    // a sentence that still names something gone is refused by the core: it follows whole, or not at all
    if (found.some(([, value]) => value === undefined)) return [];
    return [{ op: 'set_trigger', input: { sentenceId, values: Object.fromEntries(found) } }];
  });
}

/** A blank that takes a group alone holds its number; the others say what sort of thing it is. */
function asValue(field, ref) {
  if (!field.endsWith('Id')) return ref;
  return ref?.kind === 'group' ? ref.id : undefined;
}
