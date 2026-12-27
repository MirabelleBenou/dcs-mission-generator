/** Before something goes away: the sentences of the assistant that speak of it, and whether they go with it. */
import { el } from './dom.js';
import { t } from './i18n.js';
import { button, openWindow } from './kit.js';
import { textOf } from './panels/triggers/words.js';

const keyOf = ({ kind, id }) => `${kind} ${id}`;
const refsIn = values => Object.entries(values).map(([field, value]) => (field.endsWith('Id') ? { kind: 'group', id: value } : value))
  .filter(value => value?.kind);

/**
 * @param {Object} store
 * @param {{ kind: string, id: number }[]} refs  what goes away
 * @returns {Promise<{ before: { op: string, input: Object }[], isKnown: (reference: Object) => boolean } | null>}  `before`: what to do
 *   first; `isKnown`: the user was already told of this reference; null when the user gives up
 */
export async function askSentences(store, refs) {
  const gone = new Set(refs.map(keyOf)), { sentences } = store.run('list_triggers', {});
  const said = sentences.filter(({ values }) => refsIn(values).some(ref => gone.has(keyOf(ref))));
  if (!said.length) return { before: [], isKnown: () => false };
  const together = await ask(store.state, said);
  if (together === null) return null;
  const places = new Set(said.flatMap(sentence => sentence.places));
  return { before: together ? said.map(({ id }) => ({ op: 'delete_trigger', input: { sentenceId: id } })) : [],
    isKnown: ({ by }) => by.kind === 'trigger' && places.has(by.id) };
}

/** @returns {Promise<boolean | null>}  true: the sentences go as well; null: nothing goes */
const ask = (state, said) => new Promise(answer => {
  const n = said.length, choice = (key, value, primary) => button({ label: t(key, { n }), primary, onClick: () => {
    answer(value);
    close();
  } });
  const { close } = openWindow({ title: t('delete.spoken.title', { n }), onClose: () => answer(null), body: [
    el('p', {}, t('delete.spoken.text', { n })), el('ul', { class: 'mg-spoken' }, ...said.map(one => el('li', {}, textOf(state, one))))],
  actions: [choice('delete.spoken.alone', false), choice('delete.spoken.together', true, true)] });
});
