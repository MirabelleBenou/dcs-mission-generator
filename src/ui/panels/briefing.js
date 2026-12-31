/**
 * The briefing, written from the mission: its lines, that can be corrected where they are, who sees on the F10 map what is drawn here, the
 * map of the briefing screen, and the notes of whoever runs the mission.
 */
import { linesToKeep, typedCounts, writeBriefing } from '../../export/briefing.js';
import { el } from '../dom.js';
import { handOverButton } from '../hand_over.js';
import { language, t } from '../i18n.js';
import { button, note } from '../kit.js';
import { titleOf } from '../titles.js';
import { noMission } from './empty.js';
import { toldWith, warningsList } from '../told.js';
import { drawingsSection } from './briefing/drawings.js';
import { linesSection } from './briefing/lines.js';
import { mapSection } from './briefing/map.js';
import { sheetSection } from './briefing/sheet.js';
import { act } from './run.js';
import { noTimeline } from './timeline.js';

/** @type {import('../shell.js').Panel} */
export const briefingPanel = {
  id: 'briefing',
  icon: 'briefing',
  shows: app => app.work?.id ?? '',
  render: app => (app.store ? page(app) : noMission('briefing')),
};

function page(app) {
  const { state } = app.store, told = toldWith(app), { sections, warnings } = writeBriefing(state, { ...told, everyLine: true });
  return el('div', {},
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, titleOf(app) || t('mission.unnamed')),
      el('p', {}, t(`told.${app.work.intel}.short`), ' ', t('briefing.help')))),
    warningsList(warnings),
    handOverButton(app),
    inOtherWords(app, told),
    byHand(state, told),
    noTimeline(app),
    el('article', { class: 'mg-briefing' }, ...sections.map(section => linesSection(app, section))),
    drawingsSection(app), mapSection(app), sheetSection(app));
}

/** A mission of ours keeps the language that its briefing was written in: the page says so when it speaks the other one. */
function inOtherWords(app, told) {
  const { work: { file } } = app, { lang } = told, ours = language();
  if (lang === ours) return null;
  const rewrite = () => {
    const lines = linesToKeep(app.store.state, told, ours);
    if (lines.length && !act(app, 'apply_batch', { label: 'op.rewrite', operations: lines.map(line => ({ op: 'set_briefing_line',
      input: line })) }, 'op.rewrite')) return;
    app.setWork({ lang: ours });
  };
  return el('div', { class: 'mg-notice', role: 'note' }, el('b', {}, t(lang === file.lang ? 'briefing.fromFile' : 'briefing.inLang',
    { lang: t(`briefing.lang.${lang}`) })), ' ', t('briefing.rewrite.text'), button({ name: 'briefing.rewrite', onClick: rewrite,
    label: t('briefing.rewrite', { lang: t(`briefing.lang.${ours}`) }) }));
}

/** What he wrote is in one language, and may be for another level than the one that is shown. */
function byHand(state, told) {
  const { fr, en, elsewhere } = typedCounts(state, told);
  return fr + en > 0 && el('div', { class: 'mg-pad' }, note(t('briefing.typed', { fr, en })),
    elsewhere > 0 && note(t('briefing.elsewhere', { n: elsewhere })));
}
