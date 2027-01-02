/** « Generate… »: when the generator draws, and what its draw does to the mission. The form is in order_form.js. */
import { showDraw } from '../map/map.js';
import { GENRES, genresOn } from '../../engine/genres.js';
import { kindOfSlot } from '../../engine/names.js';
import { calledAs } from '../../core/support.js';
import { createStore } from '../../core/store.js';
import { hasGround } from '../../core/ground.js';
import { loadTables } from '../../core/tables.js';
import { clock, groupById, groups } from '../../core/views.js';
import { t } from '../i18n.js';
import { button, message, relabel } from '../kit.js';
import { groupOfRef, titleOf } from '../titles.js';
import { refusalText } from '../refusals.js';
import { theatreName } from '../rp.js';
import { drawnText } from '../why.js';
import { flightsThere, freshOrder, isDrawn, lastForm, newSeed, orderFor, periodOfDate, redrawnIn, withPad,
  withoutPlaces } from './asked.js';
import { batchOf } from './batch.js';
import { watchDraw } from './drawn.js';
import { freshMission } from './fresh.js';
import { orderForm } from './order_form.js';
import { giveTraining, sayBroken } from '../training.js';
import { noteTypes, noteUsual, withUsual } from './usual.js';

const BUTTON = 'generate';

/**
 * @typedef {Object} Generator
 * @property {boolean} isOpen   the order is shown instead of the list
 * @property {number} draws     how many since the page opened: what each one says first is read from its top
 * @property {import('../home.js').Start} start
 * @property {(app: import('../app.js').App) => Node} render
 * @property {(app: import('../app.js').App) => HTMLElement[]} foot
 * @property {() => void} open
 * @property {() => string} period  that of the order as the form shows it
 * @property {(changes: Object) => void} prepare  shows the order of the open mission, with this said; nothing is drawn
 * @property {(groupId: number) => void} another   draws one group of the last draw again
 * @property {() => void} fromPad   draws the last order again, its helicopters leaving from a forward pad
 * @property {() => void} withTanker   the same draw with a tanker: nothing else moves
 * @property {(difficulty: 'easy' | 'normal' | 'hard') => void} atLevel   the same draw, with less or more to face
 */

/** The usual kind of mission may have no place on a map: a strike has one on all of them. */
function onThisMap(order, theatre) {
  if (genresOn(theatre, loadTables()).includes(order.genre)) return order;
  return { ...order, genre: 'strike', objective: GENRES.strike.kinds.includes(order.objective) ? order.objective : 'any' };
}

/** @param {import('../app.js').App} app @param {import('../terrain.js').Follower} terrain @returns {Generator} */
export function createGenerator(app, terrain) {
  // what was said of the order of this mission; `whole` is what the form shows
  let order = freshOrder(), isOpen = false, wish = null, draws = 0, orderedOn = terrain.status().theatre;
  /** What is asked of a training, when the order is for one: it is drawn from the mission that is open, which does not change. */
  let training = null;
  const whole = () => onThisMap(withUsual(order), terrain.status().theatre);

  const refresh = () => app.show('mission');
  const set = changes => {
    const before = whole();
    order = { ...order, ...changes };
    noteUsual(before, { ...before, ...changes });
    refresh();
  };
  const open = () => attempt(() => {
    [isOpen, training] = [true, null];
    if (app.store) order = orderFor(app.store.state, order);
    app.session?.selection.set(null);
    refresh();
  });
  const ask = changes => attempt(() => {
    training = changes && { around: 'twin', easier: false, ...training, made: undefined, ...changes };
    refresh();
  });
  const train = async () => {
    const made = await giveTraining(app, training);
    if (made && training) ask({ made });
  };
  const close = () => {
    isOpen = false;
    wish = null;
    refresh();
  };
  app.onChange(what => {
    if (what === 'selection' && app.session?.selection.get()) isOpen = false;
    // « Fermer » leaves no mission: what was composed for the flights is still there for the next one
    if (what !== 'mission') return;
    seenDate = null;
    [order, isOpen, wish, training] = [app.store ? freshOrder() : composed(order), false, null, null];
  });

  // ---- the terrain may still be on its way: the draw then waits for it, and the button says how far it is

  // a day that was changed in the mission, here, in « Réglages » or by « Annuler », takes the period of the order with it
  let seenDate = null;
  function followDate() {
    const date = app.store ? clock(app.store.state).date : null;
    if (date && seenDate && date !== seenDate) order = { ...order, period: periodOfDate(date) };
    seenDate = date;
  }

  /** Why nothing can be drawn here, or ''. */
  function whyNot() {
    const { phase, theatre: its } = terrain.status();
    if (phase === 'bare') return t('order.cannot.bare', { name: theatreName(its) });
    return phase === 'missing' ? t('order.cannot.missing') : '';
  }
  const labelOf = usual => {
    const { phase, received = 0, total = 0 } = terrain.status();
    if (!wish) return usual;
    return phase === 'reading' ? t('order.reading') : t('order.waiting', { percent: total ? Math.floor(received / total * 100) : 0 });
  };
  function whenReady(run) {
    if (hasGround(app.terrain)) return attempt(run);
    if (whyNot()) return message(whyNot(), { kind: 'error' });
    wish = () => attempt(run);
    refresh();
  }
  terrain.onStatus(({ phase, theatre: its }) => {
    if (its !== orderedOn) [order, orderedOn] = [withoutPlaces(order), its];
    const run = wish;
    if (phase === 'ready' || whyNot()) wish = null;
    if (phase === 'ready') run?.();
    else if (wish) document.querySelectorAll(`[name="${BUTTON}"]`).forEach(element => relabel(element, labelOf('')));
    else if (run || isOpen) refresh();
  });

  // ---- drawing

  /**
   * Whole, or not at all. What breaks on the way, be it once the mission was drawn, is said in a sentence, and the mission and the form are
   * as they were.
   */
  function attempt(run) {
    const { store } = app, before = store?.state, form = { order, isOpen, training, draws };
    try {
      run();
    } catch (error) {
      try {
        putBack(app, store, before);
        ({ order, isOpen, training, draws } = form);
        refresh();
      } finally {
        sayBroken(error);
      }
    }
  }

  function generate(asked, tries) {
    const chooseAgain = keepChosen(app), say = watchDraw(app), why = place(app, asked, tries);
    if (why) return message(why, { kind: 'error' });
    chooseAgain();
    say({ isBrief: Boolean(tries) });
    order = asked;
    isOpen = false;
    draws++;
    refresh();
  }

  /** Another draw of the same order: what was placed, opened or touched stays. */
  const again = () => whenReady(() => generate({ ...order, ...lastForm(app.store.state), seed: newSeed() }));

  /** The same draw from a forward pad: what the user reads first when no base is near enough. */
  const fromPad = () => whenReady(() => generate(withPad({ ...order, ...lastForm(app.store.state) })));

  const atLevel = difficulty => whenReady(() => generate({ ...order, ...lastForm(app.store.state), difficulty }));

  const withTanker = () => whenReady(() => {
    const { tries } = app.store.state.meta.generator, drawn = draws;
    generate({ ...order, ...lastForm(app.store.state), tanker: true }, tries ?? {});
    if (draws === drawn) return;
    const placed = groups(app.store.state).filter(group => isDrawn(group) && kindOfSlot(group.meta.slot ?? '') === 'tanker');
    message(placed.length ? t('order.tankerAdded', { name: placed.map(calledAs).join(', ') }) : t('order.tankerNone'), { kind: 'done' });
  });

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
    fromPad,
    atLevel,
    withTanker,
    get isOpen() {
      return isOpen;
    },
    get draws() {
      return draws;
    },
    start: { id: 'generate', icon: 'dice', run: open,
      // a training does not say what was asked: there is nothing to draw again
      inFoot: ({ store }) => store && lastForm(store.state) && { label: labelOf(t('order.again')), onClick: again } },
    open,
    period: () => whole().period,
    prepare(changes) {
      open();
      order = { ...order, ...changes };
      refresh();
    },
    render: () => {
      followDate();
      return orderForm(app, whole(), set, whyNot(), { asked: training, ask, theatre: terrain.status().theatre });
    },
    foot: () => [
      button({ label: t('order.back'), onClick: close }),
      button({ label: labelOf(t(training ? 'training.draw' : 'order.generate')), icon: 'dice', primary: true, name: BUTTON,
        disabled: Boolean(whyNot()), onClick: () => whenReady(() => (training ? train() : generate(whole()))) }),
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

// ---- on a blank mission if there is none, one step of undo; the draw has tried itself what it gives

/** The mission that was open before a draw broke, as it was; none, when the draw was to make the first one. */
function putBack(app, store, before) {
  if (app.store !== store) app.closeMission();
  else while (store?.canUndo && store.state !== before) store.undo();
}

/** @returns {string} why nothing was placed, or '' */
function place(app, form, tries = {}) {
  const tables = loadTables(), { terrain } = app;
  const state = app.store?.state ?? freshMission(form.period, form.date);
  const isNamed = Boolean(app.store && titleOf(app)), { drawn, operations } = batchOf(form, state, { terrain, tables, tries, isNamed });
  if (!operations.length) return drawnText(drawn.refused[0]);
  const isAsked = !flightsThere(state, form.side).length;
  const store = app.store ?? createStore(state, { terrain, tables });
  const batch = { label: 'op.generate', operations };
  if (!app.store) app.openMission(store);
  const done = store.run('apply_batch', batch, 'op.generate', { strict: true });      // the draw keeps to ground that is fit
  if (!done.ok) return refusalText(done.error);
  showDraw(app);
  if (isAsked) noteTypes(form.flights.filter(({ type, cast }) => type && !cast).map(({ type }) => type));
  return '';
}

const composed = ({ side, period, date, sessionMin, flights, expected, kind }) =>
  ({ ...freshOrder(), side, period, date, sessionMin, flights, expected, kind });

/** The slot of the last draw that a group fills, if it can be drawn again: undefined once somebody touched its site. */
export function slotOf(state, groupId) {
  const { generator } = state.meta;
  if (!generator?.slots || !lastForm(state) || !redrawnIn(state)(groupById(state, groupId))) return undefined;
  return Object.keys(generator.slots).find(slot => [generator.slots[slot]].flat().includes(groupId));
}
