/** How a sentence is written and changed, and which one is open. What is to be known of it is said under it: no message at the foot. */
import { proposalsFor } from '../../../core/triggers/proposals.js';
import { startOf } from '../../../core/triggers/starts.js';
import { loadTables } from '../../../core/tables.js';
import { language } from '../../i18n.js';
import { message } from '../../kit.js';
import { refusalText } from '../../refusals.js';
import { groupTitle, sideOfPlayers } from '../../titles.js';
import { titleOfRecipe } from './words.js';

/** The sentence that is open, and the blank whose choice is open in it. */
export const opened = { id: null, field: null };

/** @returns {string} the reason of the refusal, or '' */
function run({ store }, op, input, label) {
  const result = store.run(op, input, label);
  return result.ok ? '' : refusalText(result.error);
}

/** Puts something else in a blank; null empties it. @returns {string} the reason of a refusal, or '' */
export const change = (app, { id }, field, value) => run(app, 'set_trigger', { sentenceId: id, values: { [field]: value } }, 'op.trigger');

/** Writes a sentence again as it stands: its zone goes back around what it names. */
export const writeAgain = (app, { id }) => say(run(app, 'set_trigger', { sentenceId: id }, 'op.trigger'));

/** A place that has no name yet: a small zone is put there, and the sentence speaks of it. @returns {string} */
export function changeToSpot(app, { id }, field, { name, pos, radiusM }) {
  return run(app, 'apply_batch', { label: 'op.trigger', operations: [
    { op: 'add_zone', input: { name, shape: 'circle', pos, radiusM } },
    { op: 'set_trigger', input: { sentenceId: id, values: { [field]: { kind: 'zone', id: '$0.zoneId' } } } },
  ] }, 'op.trigger');
}

/** @returns {boolean} was it written? */
export function add(app, { recipe, values }, { open = true } = {}) {
  const result = app.store.run('add_trigger', { recipe, name: titleOfRecipe(recipe), values }, 'op.addTrigger');
  if (!result.ok) return say(refusalText(result.error));
  if (open) Object.assign(opened, { id: result.sentenceId, field: null });
  return true;
}

export function removeSentence(app, { id }) {
  if (opened.id === id) Object.assign(opened, { id: null, field: null });
  say(run(app, 'delete_trigger', { sentenceId: id }, 'op.removeTrigger'));
}

function say(why) {
  if (why) message(why, { kind: 'error' });
  return !why;
}

const wishOf = (app, more) => ({ side: sideOfPlayers(app) ?? 'blue', language: language(), nameOf: groupTitle, ...more });
const contextOf = ({ store: { state } }) => ({ state, tables: loadTables() });

/** What a new sentence would say here. @param {{ calls?: number }} [more] @returns {import('../../../core/triggers/starts.js').Start} */
export const start = (app, recipe, more) => startOf(contextOf(app), recipe, wishOf(app, more));

/** What suits the mission that was drawn, and is not in it yet. */
export const proposals = app => proposalsFor(contextOf(app), wishOf(app));

/** Every trigger of the mission: ours, those of the file, the scripts. */
export const listed = ({ store }) => store.run('list_triggers', {});
