/** What another draw does to the sentences that are in the mission: whoever draws again has to be told. */
import { distance } from '../geo.js';
import { objectivePlace } from '../player-checks.js';
import { groupById } from '../views.js';
import { problemsOf } from './check.js';
import { awayFromWay } from './hours.js';
import { sentencesOf } from './ours.js';
import { refsOfValues } from './recipes.js';
import { AROUND_M } from './starts.js';

/**
 * @typedef {{ id: number, recipe: string, name: string, fate: 'follows' | 'gone' | 'left', fields: string[] }} Touched
 *   `follows`: it names the new objective in place of the old one; `gone`: something that it names is no longer there, and it does nothing
 *   until somebody chooses another; `left`: the group that it makes appear stayed around the old objective, far from the new one.
 *   `fields`: the blanks that this is about
 */

/**
 * The sentences that a draw touched, in the order of the list; those that still hold as they stood are not there.
 * @param {object} before  the state before the draw
 * @param {object} after  the state once it is written
 * @param {object} tables
 * @returns {Touched[]}
 */
export function sentencesAfterDraw(before, after, tables) {
  const then = new Map(sentencesOf(before, tables).map((sentence) => [sentence.id, sentence]));
  const [from, to] = [objectivePlace(before), objectivePlace(after)],
    ofDraw = smokeOf(after);
  return sentencesOf(after, tables).flatMap((sentence) => {
    const { id, recipe, name, values } = sentence,
      old = then.get(id);
    if (!old || ofDraw.has(id)) return [];
    const wasGone = goneIn(before, old),
      gone = goneIn(after, sentence).filter((field) => !wasGone.includes(field));
    if (gone.length) return [{ id, recipe, name, fate: 'gone', fields: gone }];
    const called = values.spawnId === old.values.spawnId && groupById(after, values.spawnId);
    if (called && from && to && nearestM(called, to) > AROUND_M && nearestM(called, from) <= AROUND_M)
      return [{ id, recipe, name, fate: 'left', fields: ['spawnId'] }];
    const changed = refsOfValues(values).filter(({ field, ...ref }) => !isSame(old.values, field, ref));
    // the groups of a draw are new ones each time: it is only worth saying when the objective has gone elsewhere
    const fields = [...new Set(changed.map(({ field }) => field))];
    return fields.length && from && to && distance(from, to) > 0 ? [{ id, recipe, name, fate: 'follows', fields }] : [];
  });
}

/** The smoke that a draw puts on the radio is its own: another draw takes it away and puts another. */
function smokeOf({ meta: { generator } }) {
  const signals = generator?.summary?.signals;
  return new Set(Array.isArray(signals) ? signals.map((signal) => signal?.sentenceId) : []);
}

function goneIn(state, sentence) {
  const gone = problemsOf(state, sentence).filter(({ code }) => code === 'REFERENCE_GONE');
  return [...new Set(gone.map(({ params }) => params.field))];
}

const isSame = (values, field, { kind, id }) =>
  refsOfValues(values).some((old) => old.field === field && old.kind === kind && old.id === id);

const nearestM = (group, place) => Math.min(distance(group, place), awayFromWay(group, place));
