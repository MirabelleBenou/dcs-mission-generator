/** A panel that needs a mission, before there is one. */
import { el, icon } from '../dom.js';
import { t } from '../i18n.js';

/** @param {string} id  of the panel */
export const noMission = id => el('div', { class: 'mg-empty' }, icon(id), el('h2', { tabindex: -1 }, t(`tab.${id}`)),
  el('p', {}, t('empty.noMission')));
