/**
 * The groups that a trigger brings in or wakes: whoever plays the mission must not read where they are. The triggers of the file count as
 * much as our sentences, and so does a sentence that somebody changed in the DCS editor.
 */
import { get, list } from '../lua.js';
import { rulesOf } from './lists.js';

/** An ambush is there from the start, asleep, and nothing in its group says so: only `a_group_on` does. */
const BRING_IN = ['a_activate_group', 'a_activate_static', 'a_group_on'];

/** @param {import('../state.js').State} state @returns {Set<number>} their ids */
export const surprisesOf = (state) => namedBy(state, BRING_IN);

function namedBy(state, predicates) {
  const actions = rulesOf(state).flatMap((rule) => list(get(rule, 'actions')));
  return new Set(actions.filter((action) => predicates.includes(get(action, 'predicate'))).map((action) => get(action, 'group')));
}

/** The groups that a trigger halts, to let them go later: what sets off then is not told. */
export const heldOf = (state) => namedBy(state, ['a_group_stop']);
