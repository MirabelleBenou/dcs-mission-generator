/** « Generate… »: when the generator draws, and what its draw does to the mission. The form is in order_form.js. */
import { draw } from '../../engine/draw.js';
import { createStore } from '../../core/store.js';
import { loadTables } from '../../core/tables.js';
import { briefing, groupById, groups } from '../../core/views.js';
import { emptyMission } from '../blank.js';
import { t } from '../i18n.js';
import { button, message, relabel } from '../kit.js';
import { localName } from '../names.js';
import { groupOfRef, objectiveOf } from '../titles.js';
import { refusalText } from '../refusals.js';
import { showOnMap, theatreName } from '../rp.js';
import { countOf } from '../sets.js';
import { drawnText } from '../why.js';
import { USUAL_DATES, engineOrder, freshOrder, isDrawn, lastForm, newSeed, orderFor, redrawnIn } from './asked.js';
import { orderForm } from './order_form.js';

const DAWN_S = 5 * 3600 + 40 * 60;
const BUTTON = 'generate';

/**
 * @typedef {Object} Generator
 * @property {boolean} isOpen   the order is shown instead of the list
 * @property {number} draws     how many since the page opened: what each one says first is read from its top
 * @property {import('../home.js').Start} start
 * @property {(app: import('../app.js').App) => Node} render
 * @property {(app: import('../app.js').App) => HTMLElement[]} foot
 * @property {() => void} open
 * @property {(groupId: number) => void} another   draws one group of the last draw again
 */

/** @param {import('../app.js').App} app @param {import('../terrain.js').Follower} terrain @returns {Generator} */
export function createGenerator(app, terrain) {
  let order = freshOrder(), isOpen = false, wish = null, draws = 0;

  const refresh = () => app.show('mission');
  const said = new Set();                                   // what the user has filled in: a planned session changes nothing of it
  const set = changes => {
    Object.keys(changes).forEach(name => said.add(name));
    order = { ...order, ...changes };
    refresh();
  };
  function takePrepared() {
    const { sessionMin, seats } = app.prepared ?? {}, usual = freshOrder();
    if (!said.has('sessionMin')) order = { ...order, sessionMin: sessionMin ?? usual.sessionMin };
    if (said.has('flights') || said.has('withFlights')) return;
    order = { ...order, flights: seats?.flights.length ? seats.flights.map(flight => ({ ...flight, airfieldId: null })) : usual.flights };
  }
  const open = () => {
    isOpen = true;
    if (app.store) order = orderFor(app.store.state, order);
    app.session?.selection.set(null);
    refresh();
  };
  const close = () => {
    isOpen = false;
    wish = null;
    refresh();
  };
  app.onChange(what => {
    if (what === 'selection' && app.session?.selection.get()) isOpen = false;
    if (what === 'mission') [isOpen, wish] = [false, null];
    if (what === 'prepared') takePrepared();
  });

  // ---- the terrain may still be on its way: the draw then waits for it, and the button says how far it is

  /** Why nothing can be drawn here, or ''. */
  function whyNot() {
    const { phase, theatre } = terrain.status();
    if (phase === 'unknown') return t('order.cannot.unknown', { name: theatreName(theatre) });
    return phase === 'missing' ? t('order.cannot.missing') : '';
  }
  const labelOf = usual => {
    const { received = 0, total = 0 } = terrain.status();
    return wish ? t('order.waiting', { percent: total ? Math.floor(received / total * 100) : 0 }) : usual;
  };
  function whenReady(run) {
    if (app.terrain) return run();
    if (whyNot()) return message(whyNot(), { kind: 'error' });
    wish = run;
    refresh();
  }
  terrain.onStatus(({ phase }) => {
    const run = wish;
    if (phase === 'ready' || whyNot()) wish = null;
    if (phase === 'ready') run?.();
    else if (wish) document.querySelectorAll(`[name="${BUTTON}"]`).forEach(element => relabel(element, labelOf('')));
    else if (run || isOpen) refresh();
  });

  // ---- drawing

  function generate(asked, tries) {
    const chooseAgain = keepChosen(app), why = place(app, asked, tries);
    if (why) return message(why, { kind: 'error' });
    chooseAgain();
    if (!tries) message(placedText(app.store.state), { kind: 'done' });
    order = asked;
    isOpen = false;
    draws++;
    refresh();
  }

  /** Another draw of the same order: what was placed, opened or touched stays. */
  const again = () => whenReady(() => generate({ ...order, ...lastForm(app.store.state), seed: newSeed() }));

  /** One group of the last draw goes somewhere else; the others stay where they are. */
  function another(groupId) {
    const { tries } = app.store.state.meta.generator, last = lastForm(app.store.state), slot = slotOf(app.store.state, groupId);
    whenReady(() => {
      generate(last, { ...tries, [slot]: (tries[slot] ?? 0) + 1 });
      const [id] = [app.store.state.meta.generator.slots[slot]].flat();
      if (id === undefined) return message(t('order.noOtherPlace'));
      app.session.selection.set({ kind: 'group', id });
      app.session.show({ kind: 'group', id });
    });
  }

  return {
    another,
    get isOpen() {
      return isOpen;
    },
    get draws() {
      return draws;
    },
    start: { id: 'generate', icon: 'dice', run: open,
      inFoot: ({ store }) => store?.state.meta.generator && { label: labelOf(t('order.again')), onClick: again } },
    open,
    render: () => orderForm(app, order, set, whyNot()),
    foot: () => [
      button({ label: t('order.back'), onClick: close }),
      button({ label: labelOf(t('order.generate')), icon: 'dice', primary: true, name: BUTTON, disabled: Boolean(whyNot()),
        onClick: () => whenReady(() => generate(order)) }),
    ],
  };
}

/**
 * The chosen group of a draw is taken away by the next one, which gives its number to any other: what stays in hand is the group that has
 * the same part in the new draw, or nothing.
 * @returns {() => void}  to call once it is drawn
 */
function keepChosen({ store, session }) {
  const chosen = session?.selection.get(), group = chosen && groupOfRef(store.state, chosen);
  if (!group || !redrawnIn(store.state)(group)) return () => {};
  const sameSlot = () => groups(store.state).filter(one => isDrawn(one) && one.meta.slot === group.meta.slot);
  const place = sameSlot().findIndex(({ id }) => id === group.id);
  return () => {
    const next = sameSlot()[place];
    session.selection.set(next ? { kind: 'group', id: next.id } : null);
  };
}

/** « Posé : 6 ensembles, 8 groupes. Gardé : 1 groupe que tu as retouché ou verrouillé. » */
function placedText(state) {
  const isFresh = redrawnIn(state), drawn = groups(state).filter(isDrawn), kept = drawn.filter(group => !isFresh(group));
  return [t('order.placed', { count: countOf(state, drawn.filter(isFresh)).text }), kept.length && t('order.stayed', { n: kept.length })]
    .filter(Boolean).join(' ');
}

// ---- on a blank mission if there is none, tried before it is written, one step of undo

/** @returns {string} why nothing was placed, or '' */
function place(app, form, tries = {}) {
  const tables = loadTables(), { terrain } = app;
  const state = app.store?.state ?? emptyMission(app, { date: partsOf(USUAL_DATES[form.period]), startS: DAWN_S, sides: form.period });
  const drawn = draw(engineOrder(form, state), { terrain, state, tables, tries });
  if (!drawn.operations.length) return drawnText(drawn.refused[0]);
  const store = app.store ?? createStore(state, { terrain, tables }), titled = briefing(state).title.trim() || app.work?.fileName;
  const batch = { label: 'op.generate', operations: [...drawn.operations,
    ...(titled || !drawn.name ? [] : [{ op: 'set_briefing', input: { title: localName(drawn.name) } }])] };
  const tried = store.run('apply_batch', { ...batch, dryRun: true });
  if (!tried.ok) return refusalText(tried.error);
  if (!app.store) app.openMission(store);
  store.run('apply_batch', batch, 'op.generate');
  showWhole(store.state);
  return '';
}

const partsOf = date => Object.fromEntries(date.split('-').map((part, i) => [['Year', 'Month', 'Day'][i], Number(part)]));

function showWhole(state) {
  const objective = objectiveOf(state), players = groups(state).filter(group => group.players);
  showOnMap([objective, ...players].filter(Boolean));
}

/** The slot of the last draw that a group fills, if it can be drawn again: undefined once somebody touched its site. */
export function slotOf(state, groupId) {
  const { generator } = state.meta;
  if (!generator?.slots || !redrawnIn(state)(groupById(state, groupId))) return undefined;
  return Object.keys(generator.slots).find(slot => [generator.slots[slot]].flat().includes(groupId));
}
