/** The four panels at the left of the map. */
import { el, icon } from './dom.js';
import { t } from './i18n.js';
import { button, confirmLoss, planned, section } from './kit.js';

/**
 * @typedef {Object} Panel
 * @property {string} id     names its tab: `tab.<id>`, and `tab.<id>.short` at the bottom of a narrow screen
 * @property {string} icon
 * @property {(app: import('./app.js').App) => Node} render  called when the panel appears, and again after each change; what the user is
 *   typing in keeps the focus if it has a `name`
 */

/** A panel that is not there yet: one sentence, and the version that brings it. @returns {Panel} */
const plannedPanel = (id, version) => ({
  id,
  icon: id,
  render: () => el('div', { class: 'mg-empty' }, icon(id), el('h2', { tabindex: -1 }, t(`tab.${id}`)), el('p', {}, t(`${id}.planned`)),
    planned(version)),
});

/** @type {Panel} */
export const missionPanel = {
  id: 'mission',
  icon: 'list',
  render: app => el('div', {},
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, t('mission.unnamed')), el('p', {}, t('mission.empty'))),
      button({ label: t('mission.close'), quiet: true, onClick: () => close(app) })),
    section({ id: 'mission.placed', title: t('mission.placed'), body: [el('p', {}, t('mission.placed.text')), planned('MG-V0.1.0')] }),
    section({ id: 'mission.checks', title: t('mission.checks'), body: [el('p', {}, t('mission.checks.text')), planned('MG-V0.1.0')] })),
};

async function close(app) {
  const question = { title: t('mission.close.title'), text: t('mission.close.text'), verb: t('mission.close.verb') };
  if (!app.store.canUndo || await confirmLoss(question)) app.closeMission();
}

export const triggersPanel = plannedPanel('triggers', 'MG-V0.3.0');
export const settingsPanel = plannedPanel('settings', 'MG-V0.1.0');
export const briefingPanel = plannedPanel('briefing', 'MG-V0.3.0');
