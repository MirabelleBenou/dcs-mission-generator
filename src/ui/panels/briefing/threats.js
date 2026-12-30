/**
 * What the enemy fires or sees with, in columns, to be compared: what it is, how far it reaches, where it is. Each line is a sentence of
 * the briefing, that the files keep as a sentence: a touch opens it, and it is corrected like the others.
 */
import { el } from '../../dom.js';
import { t } from '../../i18n.js';

/**
 * @param {import('../../../export/briefing.js').Line[]} lines  with their `threats`
 * @param {(line: Object, close: () => void) => HTMLElement} editorOf  the field that corrects a line, and what it calls when it is left
 */
export const threatsTable = (lines, editorOf) => el('table', { class: 'mg-threats' },
  el('thead', {}, el('tr', {}, ...['system', 'range', 'place'].map(name => el('th', { scope: 'col' }, t(`briefing.threats.${name}`))))),
  ...lines.map(line => oneLine(line, editorOf)));

/** One sentence: a row for each threat that it tells, the first of which holds its button. */
function oneLine(line, editorOf) {
  const { key, threats } = line, button = el('button', { type: 'button', class: 'mg-line', name: `line.${key}`, title: line.text });
  const rows = threats.map((threat, i) => row(threat, i === 0 && button));
  const body = el('tbody', { onclick: () => {
    if (!body.contains(button)) return;                      // the field is there
    const close = () => {
      body.replaceChildren(...rows);
      button.focus();
    };
    body.replaceChildren(el('tr', {}, el('td', { class: 'mg-correcting', colspan: 3 }, editorOf(line, close))));
    body.querySelector('textarea').focus();
  } }, ...rows);
  return body;
}

function row({ label, kind, range, place, bearing }, button) {
  const name = [el('b', {}, label), el('small', {}, kind)];
  if (button) button.append(...name);
  return el('tr', {}, el('td', { class: 'mg-system', role: 'rowheader' }, ...(button ? [button] : name)),
    el('td', { class: 'mg-reach' }, range || '–'),
    el('td', { class: 'mg-place' }, place || bearing || '–', place && bearing && el('small', {}, bearing)));
}
