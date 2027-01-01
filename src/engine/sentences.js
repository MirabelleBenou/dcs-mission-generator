/** What the sentences of the mission become when a draw takes away what they name. */

import { runOperation } from '../core/ops/registry.js';
import { problemsOf } from '../core/triggers/check.js';
import { sentencesOf } from '../core/triggers/ours.js';
import { refsOfValues } from '../core/triggers/recipes.js';
import { startOf } from '../core/triggers/starts.js';
import { isInfantry } from '../core/transport.js';
import { groupById } from '../core/views.js';

/** Where the operation that places something says its first group. */
const FIRST_GROUP = { place_template: 'groupIds.0', add_group: 'groupId', add_flight: 'groupId' };

/** The groups that a sentence cannot do without: whom it calls, whom it carries, and who carries them. */
const NEEDED = ['spawnId', 'troops'];
const needs = ({ recipe }, field) => NEEDED.includes(field) || (recipe === 'troopsCarried' && field === 'flightId');

/** Can what an operation places stand for a group in this blank? Only infantry climbs aboard, and only a helicopter takes it. */
function mayStand(tables, { op, input }, field, recipe) {
  const units = input.units ?? input.groups?.[0]?.units ?? [];
  if (field === 'troops') return op !== 'add_flight' && units.length > 0 && isInfantry(tables, { category: 'vehicle', units });
  return recipe !== 'troopsCarried' || field !== 'flightId' || tables.aircraft.types[input.type]?.helicopter === true;
}

/**
 * A sentence that was about the objective of the last draw is about that of this one, and one that makes a group of that draw appear calls
 * its equivalent; whatever else it named of that draw is replaced in the same way. The others are left as they are: each says itself that
 * what it names is gone.
 *
 * @param {{ before: object, removals: { op: string, input: object }[], tables: object }} drawn the mission before the draw, and what the
 *   draw takes away from it
 * @param {{ groupId?: number|string, targetId?: number|string }} objective that of this draw
 * @param {{ op: string, input: object }[]} operations all that this draw places
 * @returns {{ op: 'set_trigger', input: object }[]}
 */
export function followDraw({ before, removals, tables }, { groupId, targetId }, operations) {
  const away = removals.flatMap(({ input }) => input.refs ?? []), removed = removals.map(({ input }) => input.sentenceId);
  const isGone = ({ kind, id }) => away.some((ref) => ref.kind === kind && ref.id === id);
  const wasObjective = ({ kind, id }) => id === before.meta.objective?.[kind];
  const sentences = sentencesOf(before, tables).filter(({ id }) => !removed.includes(id))
    .map(({ id, recipe, values }) => ({ id, recipe, values, lost: refsOfValues(values).filter(isGone) }))
    .filter((sentence) => sentence.lost.some((ref) => needs(sentence, ref.field) || wasObjective(ref)));
  const named = sentences.flatMap(({ lost }) => lost).filter((ref) => ref.kind === 'group' && !wasObjective(ref));
  const equivalents = equivalentsOf([...new Set(named.map(({ id }) => id))].map((id) => groupById(before, id)), operations);
  const standIn = (ref, recipe) => {
    const found = equivalents.get(ref.id), at = Number(/^\$(\d+)/.exec(found)?.[1]);
    return found && mayStand(tables, operations[at], ref.field, recipe) ? found : undefined;
  };
  const objective = groupId !== undefined ? { kind: 'group', id: groupId } : { kind: 'target', id: targetId };
  const nextOf = (ref, recipe) => (wasObjective(ref) && ref.field !== 'troops' ? objective : { kind: 'group', id: standIn(ref, recipe) });
  return sentences.flatMap(({ id: sentenceId, recipe, values, lost }) => {
    const found = lost.filter(({ field }) => field !== 'troops').map((ref) => [ref.field, asValue(ref.field, nextOf(ref, recipe))]);
    const gone = new Map(lost.filter(({ field }) => field === 'troops').map((ref) => [ref.id, nextOf(ref, recipe).id]));
    if (gone.size) {
      // those who have nobody in their place are carried no more, as long as somebody is
      const troops = values.troops.flatMap((id) => (gone.has(id) ? gone.get(id) ?? [] : [id]));
      found.push(['troops', troops.length ? troops : undefined]);
    }
    // a sentence that still names something gone is refused by the core: it follows whole, or not at all
    if (found.some(([, value]) => value === undefined)) return [];
    return [{ op: 'set_trigger', input: { sentenceId, values: Object.fromEntries(found) } }];
  });
}

/**
 * For each group, the one of this draw that has its slot and its role, else its role alone; never the same one for two of them.
 * @returns {Map<number, string>} what the batch calls it, by the group that is gone
 */
function equivalentsOf(gone, operations) {
  const placed = operations.flatMap(({ op, input: { meta } }, i) => (
    FIRST_GROUP[op] && meta ? [{ ...meta, ref: `$${i}.${FIRST_GROUP[op]}` }] : []));
  const found = new Map();
  for (const isLike of [(one, { slot, role }) => one.slot === slot && one.role === role, (one, { role }) => one.role === role]) {
    for (const { id, meta } of gone.filter((group) => !found.has(group.id))) {
      const at = placed.findIndex((one) => isLike(one, meta));
      if (at >= 0) found.set(id, placed.splice(at, 1)[0].ref);
    }
  }
  return found;
}

/** A blank that takes a group alone holds its number; the others say what sort of thing it is. */
function asValue(field, ref) {
  if (ref.id === undefined) return undefined;
  if (!field.endsWith('Id')) return ref;
  return ref.kind === 'group' ? ref.id : undefined;
}

/**
 * A sentence that waits until the hour that the routes of the last draw gave it waits until that of the new ones: the end of the mission,
 * and what comes « at an hour ». An hour that somebody typed is his.
 *
 * @param {{ op: string, input: object }[]} operations the whole batch, with the notes of the draw
 * @param {{ state: object, terrain: object, tables: object }} context the mission before the draw
 * @param {{ side: string, lang: string }} order
 * @returns {{ op: 'set_trigger', input: object }[]}
 */
export function followHours(operations, { state, terrain, tables }, { side, lang }) {
  const lastSide = state.meta.generator?.order?.side ?? side;
  const hourIn = (now, ofSide, { recipe, values: { spawnId } }, fromTab) => (
    startOf({ state: now, terrain, tables }, recipe, { side: ofSide, language: lang, calls: spawnId, fromTab }).values?.afterS);
  // from the settings of a group, the hour may be another than from the tab: it stays what it was worked out as
  const worked = sentencesOf(state, tables).filter(({ values }) => values.afterS !== undefined).flatMap((sentence) => {
    const fromTab = [true, false].find((way) => hourIn(state, lastSide, sentence, way) === sentence.values.afterS);
    return fromTab === undefined ? [] : [[sentence.id, fromTab]];
  });
  if (!worked.length) return [];
  const { state: after } = runOperation({ state, terrain, tables }, 'apply_batch', { label: 'draw', operations });
  return worked.flatMap(([sentenceId, fromTab]) => {
    const sentence = sentencesOf(after, tables).find(({ id }) => id === sentenceId);
    if (!sentence || problemsOf(after, sentence).some(({ code }) => code === 'REFERENCE_GONE')) return [];
    const afterS = hourIn(after, side, sentence, fromTab);
    const isSame = afterS === undefined || afterS === sentence.values.afterS;
    return isSame ? [] : [{ op: 'set_trigger', input: { sentenceId, values: { afterS } } }];
  });
}
