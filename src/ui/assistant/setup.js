/** Who answers, and with what: the key, the model, the limit; or a text to copy. It says what goes out, where to, and what it costs. */
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, message, note, segmented, select, tick } from '../kit.js';
import { spoken } from '../words.js';
import { LIMITS, MOST_TOKENS, WAYS } from './choices.js';
import { KEY_PAGE, MODELS, modelOf } from './claude.js';
import { leastLimit, turnsWithin } from './purse.js';
import { MOST_TURNS } from './talk.js';
import { dollarsText } from './thread.js';

/**
 * @param {{ keyring: ReturnType<typeof import('./key.js').createKeyring>, choices: Object, spentInAll: { dollars: number, tokens: number },
 *   onChange: () => void, onWay: () => void }} desk  `onWay`: another way was chosen
 */
export function setupSection({ keyring, choices, spentInAll, letters, onChange, onWay }) {
  const now = choices.get(), set = (changes) => {
    choices.set(changes);
    onChange();
  };
  const isKey = now.way === 'key';
  return el('section', { class: 'mg-a-setup' },
    segmented({ label: t('assistant.how'), name: 'assistant.how', value: now.way, onChange(way) {
      choices.set({ way });
      onWay();
    },
      options: WAYS.map((way) => ({ value: way, label: t(`assistant.how.${way}`) })) }),
    note(t(`assistant.how.${now.way}.text`)),
    note(t('assistant.sends')),
    isKey && (keyring.has() ? keyInPlace(keyring, onChange) : keyField(keyring, onChange)),
    ...(isKey ? [
      select({ label: t('assistant.model'), name: 'assistant.model', value: now.model, onChange: (model) => set({ model }),
        options: MODELS.map(({ id, name }) => ({ value: id, label: name })) }), note(priceText(modelOf(now.model))),
      ...limitOf(now, set, letters),
      spentInAll.dollars > 0 && note(t('assistant.spent.all', { dollars: dollarsText(spentInAll.dollars) })),
      spentInAll.tokens > 0 && note(t('assistant.spent.unpriced', { tokens: spentInAll.tokens }))] : []));
}

const amount = (dollars) => spoken().number(dollars, Number.isInteger(dollars) ? 0 : 2);
const pricesText = (key, { input, output, tokens }) => t(key, { input: amount(input), output: amount(output), tokens });
const priceText = ({ price }) => (price ? [pricesText('assistant.model.price', price),
  price.beyond && pricesText('assistant.model.beyond', price.beyond)].filter(Boolean).join(' ') : t('assistant.model.noPrice'));

/** What so many turns are enough for, from the fewest. */
const ENOUGH = [[1, 'none'], [4, 'touch'], [8, 'simple'], [12, 'whole'], [Infinity, 'long']];
/** « 0,10 $ : une petite retouche ». */
function limitText(model, dollars, letters) {
  const turns = turnsWithin(model, dollars, letters), [, name] = ENOUGH.find(([below]) => turns < below);
  return t('assistant.limit.for', { dollars: amount(dollars), what: t(`assistant.limit.for.${name}`) });
}

const limitOf = ({ model, limit }, set, letters) => (modelOf(model).price ? [
  select({ label: t('assistant.limit'), name: 'assistant.limit', value: String(limit), onChange: (value) => set({ limit: Number(value) }),
    options: LIMITS.map((dollars) => ({ value: String(dollars), label: limitText(model, dollars, letters) })) }),
  note(t('assistant.limit.text', { turns: MOST_TURNS })),
  limit < leastLimit(model, letters) && el('p', { class: 'mg-a-short' },
    t('assistant.limit.low', { dollars: amount(leastLimit(model, letters)) }))]
  : [note(t('assistant.limit.tokens', { n: MOST_TOKENS, turns: MOST_TURNS }))]);

const keyInPlace = (keyring, onChange) => el('div', { class: 'mg-a-key' },
  el('p', {}, t(keyring.isKept() ? 'assistant.key.kept' : 'assistant.key.there')),
  button({ label: t('assistant.key.forget'), icon: 'trash', name: 'assistant.key.forget', onClick() {
    keyring.forget();
    message(t('assistant.key.forgotten'), { kind: 'done' });
    onChange();
  } }));

/** The field is emptied as soon as the key is taken: it is no longer anywhere in the page. */
function keyField(keyring, onChange) {
  const typed = el('input', { type: 'password', name: 'assistant.key', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off',
    'aria-label': t('assistant.key'), placeholder: 'sk-ant-…', 'data-1p-ignore': true, 'data-lpignore': 'true' });
  const refusal = el('p', { class: 'mg-refusal', role: 'alert', hidden: true }), keep = tick({ label: t('assistant.key.keep'), value: false,
    name: 'assistant.key.keep', onChange() {} });
  const take = () => {
    const isTaken = keyring.take(typed.value, keep.querySelector('input').checked);
    typed.value = '';
    refusal.hidden = isTaken;
    refusal.textContent = isTaken ? '' : t('assistant.key.wrong');
    if (isTaken) onChange();
  };
  typed.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    take();
  });
  return el('div', { class: 'mg-a-key' },
    el('div', { class: 'mg-field' }, el('span', { class: 'mg-label' }, t('assistant.key')), typed, refusal), keep,
    el('div', { class: 'mg-row' }, button({ label: t('assistant.key.use'), name: 'assistant.key.use', onClick: take }),
      el('a', { href: KEY_PAGE, target: '_blank', rel: 'noopener noreferrer' }, t('assistant.key.get'))),
    note(t('assistant.key.paid')), note(t('assistant.key.where')));
}
