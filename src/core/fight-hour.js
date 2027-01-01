/** The hour from which the planes of a drawn close support wake the fight is H: it goes with it when somebody moves it. */
import { withMeta } from './state.js';
import { sentencesOf, writeSentence } from './triggers/ours.js';

/**
 * The state where this hour has moved as H did, in the sentence and in what the draw noted. One that somebody chose stays his.
 * @param {object} ctx
 * @param {object} before
 * @param {number} byS by how much H moved, in seconds
 * @returns {{ state: object, changed: { kind: string, id: number }[] }}
 */
export function moveFight(ctx, before, byS) {
  const { generator } = before.meta, { contact, signals } = generator?.summary ?? {}, { later } = contact?.waits ?? {};
  const same = { state: before, changed: [] };
  if (!byS || !Number.isFinite(later?.afterS) || !Array.isArray(signals)) return same;
  const ours = signals.filter((one) => one?.waits).map(({ sentenceId }) => sentenceId);
  const sentence = sentencesOf(before, ctx.tables).find(({ id, values }) => ours.includes(id) && values.othersAfterS === later.afterS);
  if (!sentence) return same;
  const afterS = Math.max(1, later.afterS + byS);
  const next = { ...sentence, values: { ...sentence.values, othersAfterS: afterS } };
  const { state } = writeSentence({ ...ctx, state: before }, before, next, sentence);
  const waits = { ...contact.waits, later: { ...later, afterS } }, { summary } = state.meta.generator;
  return {
    state: withMeta(state, { generator: { ...state.meta.generator, summary: { ...summary, contact: { ...contact, waits } } } }),
    changed: [{ kind: 'sentence', id: sentence.id }],
  };
}
