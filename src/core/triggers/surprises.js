/**
 * The groups that a trigger brings in or wakes: whoever plays the mission must not read where they are. The triggers of the file count as
 * much as our sentences, and so does a sentence that somebody changed in the DCS editor.
 */
import { get, list } from '../lua.js';
import { groupById } from '../views.js';
import { rulesOf } from './lists.js';

/** An ambush is there from the start, asleep, and nothing in its group says so: only `a_group_on` does. */
const WAKE = 'a_group_on',
  BRING_IN = ['a_activate_group', 'a_activate_static', WAKE];

/**
 * Two forces that one trigger wakes against each other surprise nobody: that fight is what the players come for.
 * @param {import('../state.js').State} state @returns {Set<number>} their ids
 */
export const surprisesOf = (state) => namedBy(state, BRING_IN, (actions) => {
  const woken = actions.filter((action) => get(action, 'predicate') === WAKE).map((action) => groupById(state, get(action, 'group'))?.side);
  return new Set(woken.filter(Boolean)).size > 1;
});

function namedBy(state, predicates, isApart = () => false) {
  const actions = rulesOf(state).map((rule) => list(get(rule, 'actions'))).filter((some) => !isApart(some)).flat();
  return new Set(actions.filter((action) => predicates.includes(get(action, 'predicate'))).map((action) => get(action, 'group')));
}

/** The groups that a trigger halts, to let them go later: what sets off then is not told. */
export const heldOf = (state) => namedBy(state, ['a_group_stop']);
