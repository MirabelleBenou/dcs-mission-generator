/** What was said, one thing after the other. Every word of the model, and every name of the mission, is put in the page as text. */
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, message, note } from '../kit.js';
import { spoken } from '../words.js';
import { MOST_TURNS } from './talk.js';
import { byTouch } from './tap.js';

const CENTS = 2, MILLS = 3;

/** « 0,06 »: a cent and less is said with one decimal more. */
export const dollarsText = (dollars) => {
  const atLeast = dollars > 0 ? Math.max(dollars, 0.001) : 0;
  return spoken().number(atLeast, atLeast < 0.1 ? MILLS : CENTS);
};

/**
 * @param {import('./desk.js').Entry} entry
 * @param {{ apply: () => void, drop: () => void, retry: (entry: Object) => void, setup: () => void,
 *   paste: (text: string) => string, again: (entry: { request: string }) => void, takeAgain: (entry: Object) => void,
 *   canTake: (entry: Object) => boolean, isHeld: boolean, isWaiting: boolean }} actions  `isHeld`: he works on what comes next, and the
 *   proposal that he works from stays as it is; `isWaiting`: there is a proposal to answer first
 */
export function entryView(entry, actions) {
  return { ask: askView, answer: answerView, error: errorView, paste: pasteView }[entry.kind](entry, actions);
}

const askView = ({ text }) => el('p', { class: 'mg-a-ask' }, text);

/** What one puts right in the settings: another key, another model. */
const OF_THE_SETTINGS = ['NO_KEY', 'BAD_KEY', 'NOT_ALLOWED', 'NO_MODEL', 'BAD_REQUEST', 'NO_WORKSPACE', 'LIMIT_TOO_LOW'];

function errorText({ code, params }) {
  if (code !== 'LIMIT_TOO_LOW') return t(`assistant.error.${code}`);
  return params.dollars ? t('assistant.error.LIMIT_TOO_LOW', { dollars: dollarsText(params.dollars) }) : t('assistant.error.TOO_LONG');
}

/** Those after which nobody knows what the service has done: what is counted is the most that it can be. */
const CUT_SHORT = ['STOPPED', 'NETWORK', 'NOT_READ'];

const errorView = (entry, { retry, setup }) => el('div', { class: 'mg-a-error', role: 'alert' },
  el('p', {}, errorText(entry), ' ', t('assistant.error.same')), entry.spent && spentNote(entry.spent),
  entry.spent && CUT_SHORT.includes(entry.code) && note(t('assistant.spent.ceiling')),
  el('div', { class: 'mg-a-actions' }, OF_THE_SETTINGS.includes(entry.code)
    && button({ label: t('assistant.settings'), name: 'assistant.setup', onClick: setup }),
  entry.request && button({ label: t('assistant.retry'), name: 'assistant.retry', onClick: () => retry(entry) })));

const spentNote = ({ dollars, tokens }) => note(dollars === null ? t('assistant.spent.noPrice', { tokens })
  : t('assistant.spent', { dollars: dollarsText(dollars), tokens }));

function answerView(entry, { apply, drop, again, takeAgain, canTake, isHeld, isWaiting: isOtherWaiting }) {
  const { say, proposal, status, why, short, spent, request } = entry;
  const words = [say && el('p', { class: 'mg-a-say' }, say),
    short && el('p', { class: 'mg-a-short' }, t(`assistant.short.${short}`, { n: MOST_TURNS }))];
  const cost = spent && spentNote(spent), askAgain = () => el('div', { class: 'mg-a-actions' },
    button({ label: t('assistant.again'), name: 'assistant.again', disabled: isHeld, onClick: () => again({ request }) }));
  if (!say && !short && !proposal && !status) words.push(el('p', { class: 'mg-a-short' }, t('assistant.noWord')), request && askAgain());
  if (!proposal && !status) return el('div', { class: 'mg-a-answer' }, ...words, cost);
  const isWaiting = status === 'waiting';
  return el('section', { class: 'mg-a-card', 'data-status': status ?? 'none', 'aria-label': t('assistant.proposal') },
    el('header', {}, el('h3', {}, t('assistant.proposal')),
      el('span', {}, t(status ? `assistant.proposal.${status}` : 'assistant.nothing'))),
    ...words,
    status === 'lost' && el('p', { class: 'mg-a-short' }, why),
    status === 'lost' && request && askAgain(),
    canTake(entry) && el('div', { class: 'mg-a-actions' }, button({ label: t('assistant.takeAgain'),
      name: 'assistant.takeAgain', disabled: isHeld || isOtherWaiting, onClick: () => takeAgain(entry) })),
    proposal && parts(proposal),
    isWaiting && el('div', { class: 'mg-a-actions' },
      button({ label: t('assistant.drop'), name: 'assistant.drop', disabled: isHeld, onClick: drop }),
      button({ label: t('assistant.apply'), icon: 'check', primary: true, name: 'assistant.apply', disabled: isHeld, onClick: apply })),
    isWaiting && isHeld && note(t('assistant.held.working')),
    cost);
}

/** What is taken out of a file is never in the middle of the rest: it stands apart, every name of it. */
const parts = (proposal) => {
  const { changes, details, fromFile, notDone, refused, checks } = proposal;
  return el('div', { class: 'mg-a-parts' }, part('changes', changes), details.length > 0 && folded(proposal),
    part('fromFile', fromFile, 'mg-a-warns'), part('notDone', notDone), part('refused', refused, 'mg-a-warns'), part('checks', checks));
};

const listOf = (lines) => el('ul', {}, ...lines.map((line) => el('li', {}, line)));
const part = (id, lines, look = '') => lines.length > 0 && el('div', { class: `mg-a-part ${look}`, 'data-part': id },
  el('h4', {}, t(`assistant.${id}`)), listOf(lines));

/** The ones that somebody opened: they stay so, whatever is written again around them. */
const opened = new WeakSet();
/** A card that is written again stays open, or folded, as it was. */
export const stayOpen = (before, after) => {
  if (opened.has(before)) opened.add(after);
};
const folded = (proposal) => el('details', { class: 'mg-a-part', 'data-part': 'details', open: opened.has(proposal),
  ontoggle: ({ target }) => opened[target.open ? 'add' : 'delete'](proposal) },
el('summary', {}, t('assistant.details')), listOf(proposal.details));

/** What he is doing, the last thing at the bottom. */
export const workingView = ({ lines }) => el('div', { class: 'mg-a-working', role: 'status' },
  ...lines.slice(0, -1).map(({ key, params }) => el('p', {}, t(key, params))),
  el('p', { class: 'mg-reading' }, el('i', { 'aria-hidden': 'true' }), lines.length ? t(lines.at(-1).key, lines.at(-1).params)
    : t('assistant.thinking')));

// ---- by copy and paste

function pasteView({ text, isBack }, { paste }) {
  const given = el('textarea', { rows: 3, readonly: true, name: 'assistant.text', 'aria-label': t('assistant.paste.text') });
  given.value = text;
  const answer = el('textarea', { rows: 4, name: 'assistant.answer', placeholder: t('assistant.paste.answer.hint'),
    'aria-label': t('assistant.paste.answer') });
  const refusal = el('p', { class: 'mg-refusal', role: 'alert', hidden: true });
  const read = () => {
    const why = paste(answer.value);
    refusal.hidden = !why;
    refusal.textContent = why;
  };
  return el('section', { class: 'mg-a-card mg-a-paste' },
    isBack && el('p', { class: 'mg-a-short' }, t('assistant.paste.back')),
    !isBack && note(t('assistant.paste.long')),
    el('h4', {}, t('assistant.paste.text')), given,
    button({ label: t('assistant.paste.copy'), icon: 'copy', name: 'assistant.copy', onClick: () => copy(given) }),
    el('h4', {}, t('assistant.paste.answer')), answer, refusal,
    byTouch(button({ label: t('assistant.paste.read'), name: 'assistant.read', onClick: read })));
}

/** Some browsers only let a page copy over https: the text is then selected, and the device copies it. */
async function copy(field) {
  try {
    await navigator.clipboard.writeText(field.value);
    message(t('assistant.paste.copied'), { kind: 'done' });
  } catch {
    field.focus();
    field.select();
    message(t(document.execCommand?.('copy') ? 'assistant.paste.copied' : 'assistant.paste.select'), { kind: 'done' });
  }
}
