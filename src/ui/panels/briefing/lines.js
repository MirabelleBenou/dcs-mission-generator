/** The lines of the briefing: each is corrected, taken away or put back where it is, and others are added at the end of their section. */
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, note } from '../../kit.js';
import { sideName } from '../../words.js';
import { act, tryTo } from '../run.js';
import { threatsTable } from './threats.js';

const STEP = 'op.correct';
const LETTERS_A_ROW = 45;
/** The sections whose lines speak of what the map of the briefing and Mission Plan show as well. */
const SHOWN_ELSEWHERE = ['enemy', 'objective'];
/** A line as the operation takes it: null gives ours back, and an empty text takes the line away. */
const lineWith = (app, key, text, from = '') => ({ key, text, from, level: app.work.intel });
const write = (app, ...line) => act(app, 'set_briefing_line', lineWith(app, ...line), STEP);
const inOneStep = (app, lines) => act(app, 'apply_batch', { label: 'briefing',
  operations: lines.map(line => ({ op: 'set_briefing_line', input: line })) }, STEP);

/** Who reads a section: its keys have the side in them. */
const readersOf = ({ isForAll, newKey }) => (isForAll ? t('briefing.readBy.all')
  : t('briefing.readBy.side', { side: sideName(newKey.split('.')[1]).toLowerCase() }));

/** @param {import('../../app.js').App} app @param {import('../../../export/briefing.js').Briefing['sections'][number]} section */
export function linesSection(app, section) {
  const { id, title, lines, newKey } = section, readers = readersOf(section);
  const place = el('div', {}), add = button({ label: t('briefing.add'), icon: 'plus', quiet: true, name: `add.${id}`, onClick: () => {
    place.replaceChildren(editor({ label: t('briefing.newLine'), readers, save: t('briefing.addIt'), text: '', giveUp: () => {
      place.replaceChildren(add);
      add.focus();
    }, onSave: text => tryTo(app, 'set_briefing_line', lineWith(app, newKey, text), STEP) }));
    place.querySelector('textarea').focus();
  } });
  place.append(add);
  const isRow = ({ threats, corrected, gone }) => threats && !corrected && !gone, rows = lines.filter(isRow);
  return el('section', {}, el('h3', {}, title),
    rows.length > 0 && threatsTable(rows, (line, close) => editorOf(app, line, readers, close)),
    ...lines.filter(line => !isRow(line)).map(line => lineOf(app, line, section, readers)), place);
}

function lineOf(app, line, { id, newKey }, readers) {
  const { key, text, removed } = line;
  if (removed) {
    return unread(line, [t('briefing.removed'), SHOWN_ELSEWHERE.includes(id) && t(`briefing.stays.${id}`)],
      [['putBack', () => inOneStep(app, removed.map(one => lineWith(app, one, null)))]]);
  }
  if (line.gone) {
    return unread(line, [t('briefing.gone')], [['keep', () => inOneStep(app, [lineWith(app, newKey, text), lineWith(app, key, null)])],
      ['forget', () => write(app, key, null)]]);
  }
  return editable(app, line, readers);
}

/** One that is in no file: it stays here, struck, for whoever took it away or wrote it. */
function unread({ key, text }, why, actions) {
  return el('div', { class: 'mg-corrected' }, el('p', { class: 'mg-unread' }, el('s', {}, text)), el('div', { class: 'mg-row' },
    note(why.filter(Boolean).join(' ')), ...actions.map(([name, onClick]) => button({ label: t(`briefing.${name}`), quiet: true,
      name: `${name}.${key}`, onClick }))));
}

/** The field that corrects a line, in the place of its text. */
function editorOf(app, { key, text, written, added }, readers, close) {
  const correct = next => tryTo(app, 'set_briefing_line', lineWith(app, key, next === written ? null : next, written), STEP);
  return editor({ label: t('briefing.correct'), readers, save: t('briefing.save'), text, giveUp: close,
    onRemove: () => write(app, key, added ? null : '', written), onSave: correct });
}

/** « 5 h 40 » stays on one line. */
const unbroken = text => text.replace(/(\d) h(?: (?=\d))?/g, found => found.replaceAll(' ', '\u00a0'));

/** A line is text until it is touched, then a field. */
function editable(app, line, readers) {
  const { key, text, written, corrected, stale, added, level } = line;
  const close = () => {
    box.replaceChildren(shown, ...marks);
    shown.focus();
  };
  const shown = el('button', { type: 'button', class: 'mg-line', name: `line.${key}`, title: t('briefing.correct'), onclick: () => {
    box.replaceChildren(editorOf(app, line, readers, close));
    box.querySelector('textarea').focus();
  } }, unbroken(text));
  const giveBack = !added && button({ label: t('briefing.giveBack'), quiet: true, name: `back.${key}`,
    onClick: () => write(app, key, null) });
  const { from } = app.store.state.meta.briefing[key] ?? {}, leave = () => write(app, key, text, from);
  const said = added ? `${t('briefing.added')} ${readers}`
    : t(stale ? 'briefing.stale' : 'briefing.corrected');
  const marks = !corrected ? [] : [el('div', { class: 'mg-row' }, note(said), giveBack),
    stale && note(t('briefing.now', { text: written })),
    level && el('div', { class: 'mg-row' }, note(t('briefing.higher', { level: t(`told.${level}`) })),
      button({ label: t('briefing.fine'), quiet: true, name: `fine.${key}`, onClick: leave }))].filter(Boolean);
  const box = el('div', { class: corrected ? 'mg-corrected' : '' }, shown, ...marks);
  return box;
}

/** The field, with what can be done of it. Left empty, it changes nothing: a line goes away by its own button. */
function editor({ label, readers, save, text, giveUp, onSave, onRemove }) {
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
  return el('div', { class: 'mg-field' }, field, note(readers), el('div', { class: 'mg-row' },
    button({ label: t('briefing.cancel'), onClick: giveUp }), button({ label: save, onClick: done }),
    onRemove && button({ label: t('briefing.remove'), quiet: true, onClick: onRemove })));
}
