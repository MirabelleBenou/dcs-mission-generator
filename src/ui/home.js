/** The home page: the ways to start. */
import { blankMission } from '../core/blank.js';
import { createStore } from '../core/store.js';
import { loadTables } from '../core/tables.js';
import { el } from './dom.js';
import { t } from './i18n.js';
import { card, notice } from './kit.js';
import { setMode } from './rp.js';

/**
 * @typedef {Object} Start
 * @property {string} id         names its texts: `start.<id>.title` and `start.<id>.text`
 * @property {string} icon
 * @property {(app: import('./app.js').App) => void} [run]  without it, the start is shown with the version that brings it
 * @property {string} [version]
 */

/** An empty map, ready to be edited. @type {Start} */
export const blankMap = {
  id: 'blank',
  icon: 'choose',
  run(app) {
    const tables = loadTables();
    app.openMission(createStore(blankMission(tables), { terrain: app.terrain, tables }));
    app.show('map');
    setMode('edit');
  },
};

/** What is said wherever a mission can leave the page, until one has been flown. @param {Object} build */
export const notTried = build => !build.triedInDcs && notice({ title: t('notTried.title'), text: t('notTried.text') });

/**
 * @param {import('./app.js').App} app
 * @param {{ build: Object, starts: Start[] }} page
 */
export const homePage = (app, { build, starts }) => el('div', { class: 'mg-home' },
  el('header', { class: 'mg-heading mg-heading-home' }, el('img', { src: build.insignia, alt: '', width: 72, height: 72 }),
    el('div', {}, el('h2', { tabindex: -1 }, t('home.title')), el('p', {}, t('home.text')))),
  el('div', { class: 'mg-cards' }, ...starts.map(start => card({ icon: start.icon, version: start.version,
    title: t(`start.${start.id}.title`), text: t(`start.${start.id}.text`), onClick: start.run && (() => start.run(app)) }))),
  notTried(build));
