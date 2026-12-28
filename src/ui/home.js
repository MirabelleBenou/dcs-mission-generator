/** The home page: the ways to start. */
import { createStore } from '../core/store.js';
import { loadTables } from '../core/tables.js';
import { emptyMission } from './blank.js';
import { el } from './dom.js';
import { language, t } from './i18n.js';
import { button, card, confirmLoss, note, notice } from './kit.js';
import { sayRefusal } from './refusals.js';
import { setMode, theatreName } from './rp.js';

/**
 * @typedef {Object} Start
 * @property {string} id         names its texts: `start.<id>.title` and `start.<id>.text`
 * @property {string} icon
 * @property {(app: import('./app.js').App) => void} [run]  without it, the start is shown with the version that brings it
 * @property {(app: import('./app.js').App) => { label: string, onClick: () => void } | undefined} [inFoot]  what its button at the
 *   foot of the panel says and does instead
 * @property {string} [version]
 */

/** An empty map, ready to be edited. @type {Start} */
export const blankMap = {
  id: 'blank',
  icon: 'choose',
  run(app) {
    let state;
    try {
      state = emptyMission(app);
    } catch (error) {
      if (typeof error.code !== 'string') throw error;
      return sayRefusal(error);                               // the map of a planned session, that we do not have yet
    }
    app.openMission(createStore(state, { terrain: app.terrain, tables: loadTables() }));
    app.show('map');
    setMode('edit');
    document.querySelector('.mg-tool-row button')?.focus({ preventScroll: true });       // the button that was pressed is gone
  },
};

/** How far DCS has gone with a mission of ours: said wherever one can leave the page, until players have flown it. @param {Object} build */
export const triedInDcs = ({ inDcs }) => inDcs !== 'flown' && notice({ title: t(`inDcs.${inDcs}.title`), text: t(`inDcs.${inDcs}.text`) });

/**
 * @param {import('./app.js').App} app
 * @param {{ build: Object, starts: Start[] }} page
 * @param {import('./keep.js').Keeper} keeper
 */
export const homePage = (app, { build, starts }, keeper) => el('div', { class: 'mg-home' },
  el('header', { class: 'mg-heading mg-heading-home' }, el('img', { src: build.insignia, alt: '', width: 72, height: 72 }),
    el('div', {}, el('h2', { tabindex: -1 }, t('home.title')), el('p', {}, t('home.text')))),
  el('div', { class: 'mg-cards' }, ...starts.map(start => card({ icon: start.icon, version: start.version, name: `start-${start.id}`,
    title: t(`start.${start.id}.title`), text: t(`start.${start.id}.text`), onClick: start.run && (() => start.run(app)) }))),
  keptWorks(app, keeper),
  triedInDcs(build));

/** What was being worked on, kept on this device: one touch and it is back. */
function keptWorks(app, keeper) {
  const works = keeper.works();
  if (!works.length) return null;
  const when = new Intl.DateTimeFormat(language(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return el('section', { class: 'mg-part mg-kept' }, el('h3', {}, t('home.kept')), ...works.map(work => {
    const name = work.title || t('mission.unnamed');
    const text = [theatreName(work.theatre), t('home.kept.groups', { n: work.groups }), when.format(work.savedAt)].join(', ');
    return el('div', { class: 'mg-kept-line' }, card({ icon: 'file', title: name, text, name: `work-${work.id}`,
      onClick: () => keeper.resume(work) }),
      button({ label: t('home.kept.remove', { name }), icon: 'trash', iconOnly: true, quiet: true,
        onClick: () => remove(app, keeper, work, name) }));
  }), note(t('home.kept.text')));
}

async function remove(app, keeper, work, name) {
  if (!await confirmLoss({ title: t('home.kept.ask', { name }), text: t('home.kept.lost'), verb: t('home.kept.verb') })) return;
  await keeper.remove(work);
  app.show('mission');
}
