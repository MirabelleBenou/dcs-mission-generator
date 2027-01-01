/** « Nouveau déclencheur… »: our sentences by what one wants to happen, each as it would read in this mission. One touch puts it. */
import { CALLING } from '../../../core/triggers/starts.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { note, openWindow } from '../../kit.js';
import { nameOf, partsOf, titleOfRecipe } from './words.js';
import { frameSentence, showZone } from './on_map.js';
import { add, listed, opened, start } from './write.js';

/** What one wants to happen, and the sentences that do it. */
const INTENTS = {
  surprise: ['ambush', 'playerNear'],
  arrive: ['reinforceAtTime', 'reinforceMaybe', 'convoyLeaves', 'fightWaits'],
  react: ['reactToLosses', 'groupDestroyed', 'threatSwitchedOff'],
  carry: ['troopsCarried', 'loadDelivered', 'troopsArrived'],
  say: ['messageAtStart', 'radioCommand', 'flightLanded'],
  end: ['endMission'],
};

/** What the sentence says, its blanks in bold. */
export const readOnly = (state, sentence) => partsOf(state, sentence).map(({ field, text }) => (field ? el('em', {}, text) : text));

/**
 * @param {import('../../app.js').App} app
 * @param {{ calls?: number }} [options]  `calls`: a group; only the sentences that make it appear are then offered
 */
export function openNew(app, { calls } = {}) {
  const { state } = app.store, isOffered = recipe => !calls || CALLING.includes(recipe);
  const lineOf = recipe => line(state, recipe, startOrNot(app, recipe, calls && { calls }), values => {
    close();
    put(app, { recipe, values });
  });
  const parts = Object.entries(INTENTS).map(([intent, recipes]) => [t(`triggers.intent.${intent}`), recipes.filter(isOffered)]);
  const title = calls ? t('triggers.calls.title', { name: nameOf(state, { kind: 'group', id: calls }) }) : t('triggers.new');
  const { close } = openWindow({ wide: true, title, body: [note(t('triggers.new.text')),
    ...parts.filter(([, recipes]) => recipes.length).flatMap(([intent, recipes]) => [el('h3', {}, intent), ...recipes.map(lineOf)])] });
}

/** One that cannot be worked out here leaves the others to choose from. */
function startOrNot(app, recipe, more) {
  try {
    return start(app, recipe, more);
  } catch (error) {
    console.error(error);
    return { lacks: 'other' };
  }
}

/** A sentence as it would read here; without what it needs, what is lacking. */
function line(state, recipe, { values, lacks }, onClick) {
  const title = el('b', {}, titleOfRecipe(recipe));
  if (!values) return el('div', { class: 'mg-recipe' }, title, el('span', {}, t(`triggers.lacks.${lacks}`)));
  return el('button', { type: 'button', class: 'mg-recipe', name: `new.${recipe}`, onclick: () => onClick(values) }, title,
    el('span', {}, ...readOnly(state, { recipe, values })));
}

/** Writes it, and opens it in the list: its words can be changed at once. */
function put(app, sentence) {
  if (!add(app, sentence)) return;
  const added = listed(app).sentences.find(({ id }) => id === opened.id);
  showZone(app, added);
  frameSentence(app, added);
  app.show('triggers');
  document.querySelector('.mg-said[data-open]')?.scrollIntoView({ block: 'nearest' });
}
