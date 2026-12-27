/** The chosen target: something that is already on the map of DCS. Nothing is built there. */
import { remove } from '../actions.js';
import { act } from './run.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, section } from '../kit.js';
import { targetTitle } from '../titles.js';
import { toMgrs } from '../rp.js';
import { distanceText } from '../words.js';
import { backButton } from './group.js';

/** @param {import('../app.js').App} app */
export function targetPanel(app) {
  const { state } = app.store, { id } = app.session.selection.get(), target = state.meta.targets.find(item => item.id === id);
  const isObjective = state.meta.objective?.target === id, { kind, lengthM, widthM, headingDeg } = target;
  const size = lengthM && (widthM ? t('target.size', { length: distanceText(lengthM), width: distanceText(widthM) })
    : distanceText(lengthM));
  const facts = [size && t('target.measures', { size }), headingDeg !== null && t('target.heading', { heading: Math.round(headingDeg) })];
  return el('div', {},
    el('header', { class: 'mg-back' }, backButton(app), el('h2', { tabindex: -1 }, targetTitle(state, target))),
    el('p', { class: 'mg-about' }, el('span', {}, t('list.onMap')), el('span', { class: 'mg-data' }, toMgrs(target))),
    section({ id: 'target', title: t('target.title'), body: [
      ...facts.filter(Boolean).map(text => el('p', {}, text)), note(t(kind === 'runway' ? 'target.runwayCount' : 'target.zoneCount'))] }),
    el('div', { class: 'mg-actions' },
      button({ label: isObjective ? t('group.isObjective') : t('group.makeObjective'), icon: 'target', pressed: isObjective,
        name: 'group.objective',
        onClick: () => act(app, 'set_objective', isObjective ? {} : { targetId: id }, 'op.objective') }),
      button({ label: t('group.delete'), icon: 'trash', onClick: () => remove(app.session, { kind: 'target', id }) })));
}
