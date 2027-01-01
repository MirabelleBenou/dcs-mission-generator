/** How a sentence is written and changed, and which one is open. What is to be known of it is said under it: no message at the foot. */
import { proposalsFor } from '../../../core/triggers/proposals.js';
import { startOf, writingOf } from '../../../core/triggers/starts.js';
import { loadTables } from '../../../core/tables.js';
import { language } from '../../i18n.js';
import { message } from '../../kit.js';
import { refusalText } from '../../refusals.js';
import { sideOfPlayers } from '../../titles.js';
import { toldAs, untoldIn } from '../../told.js';
import { titleOfRecipe } from './words.js';

/** The sentence that is open, and the blank whose choice is open in it, in the mission `work`: another one has the same numbers. */
export const opened = { work: null, id: null, field: null };

/** Opens a sentence or one of its blanks; nothing, without an `id`. */
export const setOpen = ({ work }, id = null, field = null) => Object.assign(opened, { work: work.id, id, field });

/** @returns {string} the reason of the refusal, or '' */
function run({ store }, op, input, label) {
  const result = store.run(op, input, label);
  return result.ok ? '' : refusalText(result.error);
}

const write = ({ state }, op, input, label) => ['apply_batch', { label, operations: writingOf(state, op, input) }, label];

/** Puts something else in a blank; null empties it, and a `Spot` becomes a zone. @returns {string} the reason of a refusal, or '' */
export const change = (app, sentence, field, value) => changeAll(app, sentence, { [field]: value });

/** The same for several blanks at once. @returns {string} */
export const changeAll = (app, { id }, values) => run(app, ...write(app.store, 'set_trigger', { sentenceId: id, values }, 'op.trigger'));

/** Writes a sentence again as it stands: its zone goes back around what it names. */
export const writeAgain = (app, { id }) => say(run(app, 'set_trigger', { sentenceId: id }, 'op.trigger'));

/** A group that somebody made start with the mission waits again for the sentence that calls it. */
export const holdAgain = (app, { values: { spawnId } }) => say(run(app, 'set_group', { groupId: spawnId, lateActivation: true },
  'op.trigger'));

const written = (app, { recipe, values }) =>
  app.store.run(...write(app.store, 'add_trigger', { recipe, name: titleOfRecipe(recipe), values }, 'op.addTrigger'));

/** @returns {boolean} was it written? */
export function add(app, sentence, { open = true } = {}) {
  const result = written(app, sentence);
  if (!result.ok) return say(refusalText(result.error));
  if (open) setOpen(app, result.results.at(-1).sentenceId);
  return true;
}

/** Writes a sentence from elsewhere than its tab, where it stays closed. @returns {string} the reason of a refusal, or '' */
export function whyNotAdded(app, sentence) {
  const result = written(app, sentence);
  return result.ok ? '' : refusalText(result.error);
}

export function removeSentence(app, { id }) {
  if (opened.id === id) setOpen(app);
  say(run(app, 'delete_trigger', { sentenceId: id }, 'op.removeTrigger'));
}

function say(why) {
  if (why) message(why, { kind: 'error' });
  return !why;
}

const wishOf = (app, more) => ({ side: sideOfPlayers(app) ?? 'blue', language: language(), toldAs: group => toldAs(app, group), ...more });
const contextOf = ({ store: { state }, terrain }) => ({ state, tables: loadTables(), terrain });

/** What a new sentence would say here. @param {{ calls?: number }} [more] @returns {import('../../../core/triggers/starts.js').Start} */
export const start = (app, recipe, more) => startOf(contextOf(app), recipe, wishOf(app, more));

/** What suits the mission that was drawn, and is not in it yet. */
export const proposals = app => proposalsFor(contextOf(app), wishOf(app));

/** Every trigger of the mission: ours, those of the file, the scripts. */
export function listed(app) {
  const untold = untoldIn(app);
  return app.store.run('list_triggers', untold ? { untold } : {});
}
