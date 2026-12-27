/** The briefing, written from the mission. Each line can be corrected where it is; a correction stays until it is given back. */
import { writeBriefing } from '../../export/briefing.js';
import { act, tryTo } from './run.js';
import { el } from '../dom.js';
import { language, t } from '../i18n.js';
import { button, note } from '../kit.js';
import { sideOfPlayers, titleOf } from '../titles.js';
import { noMission } from './empty.js';
import { warningsList } from '../told.js';

/** @type {import('../shell.js').Panel} */
export const briefingPanel = {
  id: 'briefing',
  icon: 'briefing',
  shows: app => app.work?.id ?? '',
  render: app => (app.store ? page(app) : noMission('briefing')),
};

function page(app) {
  const { state } = app.store, { sections, warnings } = writeBriefing(state,
    { lang: language(), intel: app.work.intel, side: sideOfPlayers(app), terrain: app.terrain });
  return el('div', {},
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, titleOf(app) || t('mission.unnamed')),
      el('p', {}, t(`told.${app.work.intel}.short`), ' ', t('briefing.help')))),
    warningsList(warnings),
    el('article', { class: 'mg-briefing' }, ...sections.filter(({ lines }) => lines.length).map(({ title, lines }) =>
      el('section', {}, el('h3', {}, title), ...lines.map(line => editable(app, line))))));
}

/** A line is text until it is touched, then a field. */
function editable(app, line) {
  const { key, text, written, corrected, stale } = line;
  const shown = el('button', { type: 'button', class: 'mg-line', name: `line.${key}`, title: t('briefing.correct'), onclick: () => {
    box.replaceChildren(editor(app, line, () => box.replaceChildren(shown, ...marks)));
    box.querySelector('textarea').focus();
  } }, text);
  const marks = !corrected ? [] : [el('div', { class: 'mg-row' }, note(t(stale ? 'briefing.stale' : 'briefing.corrected')),
    button({ label: t('briefing.giveBack'), quiet: true, onClick: () => act(app, 'set_briefing_line', { key, text: null },
      'op.correct') })),
  stale && note(t('briefing.now', { text: written }))].filter(Boolean);
  const box = el('div', { class: corrected ? 'mg-corrected' : '' }, shown, ...marks);
  return box;
}

function editor(app, { key, text, written }, giveUp) {
  const field = el('textarea', { rows: Math.max(2, Math.ceil(text.length / 45)), 'aria-label': t('briefing.correct'), onkeydown: event => {
    if (event.key === 'Escape') giveUp();
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) save();
  } });
  field.value = text;
  const save = () => {
    const next = field.value.trim();
    if (next === text) return giveUp();
    tryTo(app, 'set_briefing_line', next && next !== written ? { key, text: next, from: written } : { key, text: null }, 'op.correct');
  };
  return el('div', { class: 'mg-field' }, field, el('div', { class: 'mg-row' }, button({ label: t('briefing.cancel'), onClick: giveUp }),
    button({ label: t('briefing.save'), onClick: save })));
}
