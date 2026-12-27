/**
 * The work keeps itself on the device, as the .miz it would give, a moment after each change. Reloading the page brings it back; the home
 * page offers the last ones. When the device will not keep it, a line says so and leaving asks first. Two tabs may have the same work: the
 * second one to change it says so, and writes over the other only if the user wants it.
 */
import { draftMiz, openMiz } from '../core/miz.js';
import { createStore } from '../core/store.js';
import { loadTables } from '../core/tables.js';
import { groups } from '../core/views.js';
import { newId } from './app.js';
import { forget, keepUnless, readAllKept } from './device.js';
import { el } from './dom.js';
import { t } from './i18n.js';
import { button, confirmLoss } from './kit.js';
import { sayRefusal } from './refusals.js';
import { titleOf } from './titles.js';

const WAIT_MS = 250;
/** Older works go away by themselves: the home page says how many stay. */
export const MOST_KEPT = 5;
const OPEN_HERE = 'mg.work';                    // in sessionStorage: the work of this tab, which a reload brings back

/**
 * @typedef {import('./app.js').Work & { title: string, theatre: string, groups: number, savedAt: number, bytes: Uint8Array }} Kept
 *
 * @typedef {Object} Keeper
 * @property {HTMLElement} element    the line that says that the work is not kept; empty when all is well
 * @property {() => void} render
 * @property {() => Kept[]} works     the last ones, the newest first
 * @property {(work: Kept) => Promise<void>} resume
 * @property {(work: Kept) => Promise<void>} remove
 * @property {() => Promise<boolean>} mayLeave   writes what is not written yet; asks if it cannot
 * @property {() => Promise<void>} start    reads what is kept, and brings back the work of this tab
 */

/** @param {import('./app.js').App} app @returns {Keeper} */
export function keepWork(app) {
  const element = el('div', { class: 'mg-status', role: 'status' });
  let works = [], written = null, noted = null, kept = null, writing = Promise.resolve(), timer = 0, problem = '';
  let mine = 0, opened = 0, other = null;                   // when this tab last wrote or read the work; what another tab wrote since

  const render = () => element.replaceChildren(...(!app.store ? [] : other ? conflict() : problem
    ? [el('p', {}, el('b', {}, t('keep.failed.title')), ' ', t(`keep.failed.${problem}`), ' ', t('keep.failed.advice'))] : []));

  function conflict() {
    const settle = run => () => {
      const theirs = other;
      other = null;
      run(theirs);
    };
    return [el('p', {}, el('b', {}, t('keep.other.title')), ' ', t('keep.other.text')), el('div', { class: 'mg-row' },
      button({ label: t('keep.other.both'), onClick: settle(() => app.setWork({ id: newId() })) }),
      button({ label: t('keep.other.mine'), onClick: settle(({ savedAt }) => { mine = savedAt; flush(); }) }),
      button({ label: t('keep.other.theirs'), onClick: settle(resume) }))];
  }

  /** Nothing is lost with an empty map that nobody touched. */
  const worthKeeping = () => app.store && (app.store.state.archive || app.store.canUndo || app.store.canRedo);
  const pending = () => worthKeeping() && (app.store.state !== written || app.work !== noted);
  const wouldBeLost = () => worthKeeping() && app.store.state !== kept;

  async function write() {
    clearTimeout(timer);
    if (!pending() || other) return;
    const { store: { state }, work } = app;
    [written, noted] = [state, work];
    try {
      const copy = { ...work, title: titleOf(app), theatre: state.theatre, groups: groups(state).length, savedAt: Date.now(),
        bytes: await draftMiz(state) };
      other = await keepUnless('work', work.id, copy, ({ savedAt }) => savedAt !== mine);
      if (other) {
        written = null;
        return render();
      }
      mine = copy.savedAt;
      kept = state;
      problem = '';
      await setWorks([copy, ...works.filter(({ id }) => id !== work.id)]);
    } catch (error) {
      if (typeof error.code !== 'string') throw error;
      written = null;
      problem = error.code;
    }
    render();
  }

  /** One at a time, in order. */
  const flush = () => { writing = writing.then(write); return writing; };

  async function setWorks(all) {
    works = all.slice(0, MOST_KEPT);
    await Promise.all(all.slice(MOST_KEPT).map(({ id }) => forget('work', id)));
  }

  app.onChange(what => {
    if (what === 'mission') {
      [other, mine] = [null, opened];
      // what was just read is kept already: writing it again would look like a change to another tab
      [written, noted, kept] = opened ? [app.store.state, app.work, app.store.state] : [null, null, null];
      opened = 0;
      remember(app.work?.id);
    }
    if (!['mission', 'state', 'view'].includes(what)) return;
    clearTimeout(timer);
    timer = setTimeout(flush, WAIT_MS);
    render();
  });
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
  addEventListener('pagehide', flush);
  addEventListener('beforeunload', event => wouldBeLost() && event.preventDefault());

  async function resume({ bytes, ...work }) {
    try {
      const state = await openMiz(bytes);
      opened = work.savedAt;
      app.openMission(createStore(state, { terrain: app.terrain, tables: loadTables() }), work);
    } catch (error) {
      if (!error.code) throw error;
      sayRefusal(error);
    }
  }

  return {
    element,
    render,
    works: () => works,
    resume,
    async remove({ id }) {
      await forget('work', id);
      works = works.filter(work => work.id !== id);
    },
    async mayLeave() {
      await flush();
      return !wouldBeLost() || confirmLoss({ title: t('mission.close.title'), text: t('mission.close.text'),
        verb: t('mission.close.verb') });
    },
    async start() {
      try {
        works = (await readAllKept('work')).sort((a, b) => b.savedAt - a.savedAt);
      } catch {
        return;                                 // nothing is kept here: the first change will say it
      }
      const last = works.find(({ id }) => id === remembered());
      if (last && !app.store) await resume(last);
    },
  };
}

function remember(id) {
  try {
    if (id) sessionStorage.setItem(OPEN_HERE, id);
    else sessionStorage.removeItem(OPEN_HERE);
  } catch { /* a browser that keeps nothing: a reload shows the home page */ }
}

function remembered() {
  try {
    return sessionStorage.getItem(OPEN_HERE);
  } catch {
    return null;
  }
}
