/** The lines of the briefing: each is corrected, taken away or put back where it is, and others are added at the end of their section. */
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, note } from '../../kit.js';
import { act, tryTo } from '../run.js';

const STEP = 'op.correct';
const LETTERS_A_ROW = 45;
/** Writes the text of a line; null gives ours back, and an empty one takes the line away. */
const write = (app, key, text, from = '') => act(app, 'set_briefing_line', { key, text, from }, STEP);

/** @param {import('../../app.js').App} app @param {import('../../../export/briefing.js').Briefing['sections'][number]} section */
export function linesSection(app, { id, title, lines, newKey }) {
  const place = el('div', {}), add = button({ label: t('briefing.add'), icon: 'plus', quiet: true, name: `add.${id}`, onClick: () => {
    place.replaceChildren(editor({ label: t('briefing.newLine'), save: t('briefing.addIt'), text: '', giveUp: () => {
      place.replaceChildren(add);
      add.focus();
    }, onSave: text => tryTo(app, 'set_briefing_line', { key: newKey, text, from: '' }, STEP) }));
    place.querySelector('textarea').focus();
  } });
  place.append(add);
  return el('section', {}, el('h3', {}, title), ...lines.map(line => lineOf(app, line, newKey)), place);
}

function lineOf(app, line, newKey) {
  const { key, text } = line, giveUp = () => write(app, key, null);
  if (line.removed) return unread(line, 'removed', [['putBack', giveUp]]);
  if (line.gone) return unread(line, 'gone', [['keep', () => act(app, 'apply_batch', { label: 'briefing', operations: [
    { op: 'set_briefing_line', input: { key: newKey, text } }, { op: 'set_briefing_line', input: { key, text: null } }] }, STEP)],
  ['forget', giveUp]]);
  return editable(app, line);
}

/** One that is in no file: it stays here, struck, for whoever took it away or wrote it. */
function unread({ key, text }, why, actions) {
  return el('div', { class: 'mg-corrected' }, el('p', { class: 'mg-unread' }, el('s', {}, text)), el('div', { class: 'mg-row' },
    note(t(`briefing.${why}`)), ...actions.map(([name, onClick]) => button({ label: t(`briefing.${name}`), quiet: true,
      name: `${name}.${key}`, onClick }))));
}

/** A line is text until it is touched, then a field. */
function editable(app, line) {
  const { key, text, written, corrected, stale, added } = line;
  const close = () => {
    box.replaceChildren(shown, ...marks);
    shown.focus();
  };
  const correct = next => tryTo(app, 'set_briefing_line', { key, text: next === written ? null : next, from: written }, STEP);
  const shown = el('button', { type: 'button', class: 'mg-line', name: `line.${key}`, title: t('briefing.correct'), onclick: () => {
    box.replaceChildren(editor({ label: t('briefing.correct'), save: t('briefing.save'), text, giveUp: close,
      onRemove: () => write(app, key, added ? null : '', written), onSave: correct }));
    box.querySelector('textarea').focus();
  } }, text);
  const giveBack = !added && button({ label: t('briefing.giveBack'), quiet: true, name: `back.${key}`,
    onClick: () => write(app, key, null) });
  const marks = !corrected ? [] : [el('div', { class: 'mg-row' },
    note(t(added ? 'briefing.added' : stale ? 'briefing.stale' : 'briefing.corrected')), giveBack),
  stale && note(t('briefing.now', { text: written }))].filter(Boolean);
  const box = el('div', { class: corrected ? 'mg-corrected' : '' }, shown, ...marks);
  return box;
}

/** The field, with what can be done of it. Left empty, it changes nothing: a line goes away by its own button. */
function editor({ label, save, text, giveUp, onSave, onRemove }) {
  const field = el('textarea', { rows: Math.max(2, Math.ceil(text.length / LETTERS_A_ROW)), 'aria-label': label, onkeydown: event => {
    if (event.key === 'Escape') giveUp();
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) done();
  } });
  field.value = text;
  const done = () => {
    const next = field.value.trim();
    if (!next || next === text) giveUp();
    else onSave(next);
  };
  return el('div', { class: 'mg-field' }, field, el('div', { class: 'mg-row' }, button({ label: t('briefing.cancel'), onClick: giveUp }),
    button({ label: save, onClick: done }), onRemove && button({ label: t('briefing.remove'), quiet: true, onClick: onRemove })));
}
