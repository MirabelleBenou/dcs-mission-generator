/** « Générer… »: the order given to the generator, and what comes back. Everything has a value to start from. */
import { draw } from '../../engine/draw.js';
import { OBJECTIVE_KINDS } from '../../engine/kinds.js';
import { blankMission } from '../../core/blank.js';
import { createStore } from '../../core/store.js';
import { loadTables } from '../../core/tables.js';
import { clock, groupById, groups } from '../../core/views.js';
import { isTown } from '../../export/picture.js';
import { el, icon } from '../dom.js';
import { t } from '../i18n.js';
import { button, message, note, numberField, planned, section, segmented, select, textField, tick } from '../kit.js';
import { localName } from '../names.js';
import { objectiveOf, titleOf } from '../titles.js';
import { refusalText } from '../refusals.js';
import { showOnMap } from '../rp.js';
import { sideLabel } from '../side.js';
import { anyTypeName, composition, spoken } from '../words.js';
import { drawnText } from '../why.js';

const GENRES = [['strike', 'target'], ['support', 'unit'], ['interdiction', 'flight'], ['airDefence', 'triggers']];
const LATER = 'MG-V0.2.0';
const SESSIONS = ['60', '90', '120'];
const DIFFICULTIES = ['easy', 'normal', 'hard'];
const MODERN_FROM = 1992;
const USUAL_DATES = { coldWar: '1986-05-12', modern: '2008-05-12' };
const DAWN_S = 5 * 3600 + 40 * 60;
const MOST_FLIGHTS = 4;
const SEED_LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const FAMILIES = {
  forces: ['depot', 'commandPost', 'artillery', 'farp'], airDefence: ['samSite', 'earlyWarning'],
  buildings: ['factory', 'powerPlant', 'fuelDepot', 'radioRelay', 'building'], works: ['bridge', 'runway'],
};

/**
 * @typedef {Object} Generator
 * @property {boolean} isOpen   the order is shown instead of the list
 * @property {import('../home.js').Start} start
 * @property {(app: import('../app.js').App) => Node} render
 * @property {(app: import('../app.js').App) => HTMLElement[]} foot
 * @property {() => void} open
 * @property {(groupId: number) => void} another   draws one group of the last draw again
 */

/** A seed that can be read aloud. */
const newSeed = () => Array.from({ length: 6 },
  (_, i) => (i === 4 ? '-' : '') + SEED_LETTERS[Math.floor(Math.random() * SEED_LETTERS.length)])
  .join('');

/** @param {import('../app.js').App} app @returns {Generator} */
export function createGenerator(app) {
  let order = freshOrder(), isOpen = false;

  const refresh = () => app.show('mission');
  const set = changes => {
    order = { ...order, ...changes };
    refresh();
  };
  const open = () => {
    isOpen = true;
    if (app.store) order = orderFor(app.store.state, order);
    app.session?.selection.set(null);
    refresh();
  };
  const close = () => {
    isOpen = false;
    refresh();
  };
  app.onChange(what => {
    if (what === 'selection' && app.session?.selection.get()) isOpen = false;
    if (what === 'mission') isOpen = false;
  });

  function generate(asked, tries) {
    const why = place(app, asked, tries);
    if (why) return message(why, { kind: 'error' });
    if (!tries) message(t('order.placed', { n: groups(app.store.state).filter(isRedrawn).length }), { kind: 'done' });
    order = asked;
    isOpen = false;
    refresh();
  }

  /** Another draw of the same order: what was placed, opened or touched stays. */
  const again = () => generate({ ...order, ...app.store.state.meta.generator.order.form, seed: newSeed() });

  /** One group of the last draw goes somewhere else; the others stay where they are. */
  function another(groupId) {
    const { order: last, tries } = app.store.state.meta.generator, slot = slotOf(app.store.state, groupId);
    generate(last.form, { ...tries, [slot]: (tries[slot] ?? 0) + 1 });
    const [id] = [app.store.state.meta.generator.slots[slot]].flat();
    if (id === undefined) return message(t('order.noOtherPlace'));
    app.session.selection.set({ kind: 'group', id });
    app.session.show({ kind: 'group', id });
  }

  return {
    another,
    get isOpen() {
      return isOpen;
    },
    start: { id: 'generate', icon: 'dice', run: open, inFoot: ({ store }) => store?.state.meta.generator && { label: t('order.again'),
      onClick: again } },
    open,
    render: () => orderForm(app, order, set),
    foot: () => [
      button({ label: t('order.back'), onClick: close }),
      button({ label: t('order.generate'), icon: 'dice', primary: true, onClick: () => generate(order) }),
    ],
  };
}

// ---- the order: what the form holds, and what the generator reads

function freshOrder() {
  return { period: 'coldWar', sessionMin: 90, side: 'blue', withFlights: true,
    flights: [{ type: 'Mi-24P', count: 4, airfieldId: null }], expected: 6,
    kind: 'helicopter', objective: 'any', near: null, difficulty: 'normal', fighters: false, patrols: true, friendly: false,
    seed: newSeed() };
}

/** With a mission open, its year says the period, and its last draw the rest. */
function orderFor(state, order) {
  const last = state.meta.generator?.order?.form;
  return { ...order, ...last, period: periodOf(state) };
}

const periodOf = state => (Number(clock(state).date.slice(0, 4)) >= MODERN_FROM ? 'modern' : 'coldWar');

/** The day of the mission, unless another period is asked for: the year chooses the equipment. */
const dateFor = (state, period) => (periodOf(state) === period ? clock(state).date : USUAL_DATES[period]);

/** The flights of players that the next draw leaves where they are. */
const flightsThere = (state, side) => groups(state).filter(group => group.players > 0 && group.side === side && !isRedrawn(group));

/** What the last draw placed and nobody touched or locked: the next draw takes it away. */
const isRedrawn = ({ meta }) => meta?.source === 'generated' && !meta.touched && !meta.locked;

function engineOrder(form, state) {
  const { startS } = clock(state), date = dateFor(state, form.period), objective = objectiveOf(state),
    mine = objective && isKept(state, objective.ref);
  const there = flightsThere(state, form.side).map(({ id }) => ({ groupId: id }));
  const more = form.withFlights && !there.length ? form.flights.map(({ type, count, airfieldId }) =>
    ({ type, count, ...(airfieldId && { airfieldId }) })) : [];
  return {
    genre: 'strike', period: form.period, date, startS, side: form.side, sessionMin: form.sessionMin, difficulty: form.difficulty,
    seed: form.seed,
    players: { flights: [...there, ...more], expected: form.expected, kind: form.kind },
    objective: { kind: mine ? 'any' : form.objective, ...(form.near && { near: form.near }),
      ...(mine && { [`${objective.ref.kind}Id`]: objective.ref.id }) },
    extras: { fighters: form.fighters, patrols: form.patrols, friendly: form.friendly },
    form,
  };
}

/** An objective that the user chose stays; one of an earlier draw goes with it. */
function isKept(state, { kind, id }) {
  if (kind === 'target') return state.meta.targets.find(target => target.id === id)?.source !== 'generated';
  return !isRedrawn(groupById(state, id));
}

// ---- drawing: on a blank mission if there is none, tried before it is written, one step of undo

/** @returns {string} why nothing was placed, or '' */
function place(app, form, tries = {}) {
  const tables = loadTables(), { terrain } = app;
  const state = app.store?.state ?? blankMission(tables, { date: partsOf(USUAL_DATES[form.period]), startS: DAWN_S, sides: form.period });
  const order = engineOrder(form, state);
  const drawn = draw(order, { terrain, state: withoutDrawnRoutes(state, { terrain, tables }), tables, tries });
  if (!drawn.operations.length) return drawnText(drawn.refused[0]);
  const store = app.store ?? createStore(state, { terrain, tables });
  const batch = { label: 'op.generate', operations: [...drawn.operations, ...notes(app, order, tries, drawn)] };
  const tried = store.run('apply_batch', { ...batch, dryRun: true });
  if (!tried.ok) return refusalText(tried.error);
  if (!app.store) app.openMission(store);
  const { results } = store.run('apply_batch', batch, 'op.generate');
  showWhole(store.state);
  return results ? '' : t('refusal.other', { code: 'NOTHING' });
}

/** A flight that was there got its route from the last draw: the next one, which goes elsewhere, gives it another. */
function withoutDrawnRoutes(state, context) {
  const scratch = createStore(state, context);
  for (const groupId of state.meta.generator?.order.routed ?? []) {
    const flight = groupById(state, groupId);
    if (flight?.players && !flight.meta?.touched && !flight.meta?.locked) scratch.run('set_route', { groupId, points: [], touch: false });
  }
  return scratch.state;
}

const partsOf = date => Object.fromEntries(date.split('-').map((part, i) => [['Year', 'Month', 'Day'][i], Number(part)]));

function notes(app, order, tries, { operations, name, refused, summary }) {
  const titled = app.store && titleOf(app);
  const slots = Object.fromEntries(Object.entries(summary.slots).filter(([, index]) => operations[index]?.input.meta)
    .map(([slot, index]) => [slot, `$${index}.${operations[index].op === 'place_template' ? 'groupIds' : 'groupId'}`]));
  const routed = operations.filter(({ op }) => op === 'set_route').map(({ input }) => input.groupId);
  return [{ op: 'set_generator', input: { order: { ...order, routed }, tries, slots, refused, summary } },
    ...(titled || !name ? [] : [{ op: 'set_briefing', input: { title: localName(name) } }])];
}

function showWhole(state) {
  const objective = objectiveOf(state), players = groups(state).filter(group => group.players);
  showOnMap([objective, ...players].filter(Boolean));
}

/** The slot of the last draw that a group fills, if it can be drawn again: undefined once somebody touched it. */
export function slotOf(state, groupId) {
  const { generator } = state.meta;
  if (!generator?.slots || !isRedrawn(groupById(state, groupId))) return undefined;
  return Object.keys(generator.slots).find(slot => [generator.slots[slot]].flat().includes(groupId));
}

// ---- the form

function orderForm(app, order, set) {
  const parts = [missionPart, flightsPart, objectivePart, enemyPart, seedPart];
  return el('div', {},
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, t('start.generate.title')),
      el('p', {}, t('order.text')))),
    ...parts.map(part => part(app, order, set)));
}

function missionPart(app, { period, sessionMin, side }, set) {
  const choice = (name, value, values, change) =>
    segmented({ label: t(`order.${name}`), name: `order.${name}`, value, options: values, onChange: change });
  const periods = ['coldWar', 'modern'].map(value => ({ value, label: t(`period.${value}`) }));
  return section({ id: 'order.mission', title: t('order.mission'),
    summary: `${t('genre.strike')}, ${t(`period.${period}`).toLowerCase()}`, body: [
    choice('period', period, periods, value => set({ period: value })),
    app.store && dateFor(app.store.state, period) !== clock(app.store.state).date
      && note(t('order.newDate', { date: spoken().date(USUAL_DATES[period]) })),
    el('div', { class: 'mg-genres' }, ...GENRES.map(([genre, picture], i) => el('div', { class: 'mg-genre', 'data-on': i ? null : '' },
      icon(picture),
      el('span', {}, el('b', {}, t(`genre.${genre}`)), el('small', {}, t(`genre.${genre}.text`)), i > 0 && planned(LATER))))),
    choice('session', String(sessionMin), SESSIONS.map(value => ({ value, label: `${value} min` })),
      value => set({ sessionMin: Number(value) })),
    choice('side', side, ['blue', 'red'].map(value => ({ value, label: sideLabel(value) })), value => set({ side: value })),
  ].filter(Boolean) });
}

function flightsPart(app, order, set) {
  const { withFlights, flights, side } = order, there = app.store ? flightsThere(app.store.state, side) : [];
  const title = t('order.flights');
  if (there.length) {
    return section({ id: 'order.flights', title, summary: t('order.flightsThere', { n: there.length }),
      body: [...there.map(group => el('p', {}, el('b', {}, group.name), ` ${composition(group)}`)), note(t('order.flightsThere.text'))] });
  }
  const summary = withFlights ? flights.map(({ count, type }) => `${count} × ${anyTypeName(type)}`).join(', ') : t('order.flights.none');
  const change = (index, changes) => set({ flights: flights.map((flight, i) => (i === index ? { ...flight, ...changes } : flight)) });
  return section({ id: 'order.flights', title, summary, body: [
    segmented({ label: title, hideLabel: true, name: 'order.withFlights', value: String(withFlights), onChange: value =>
      set({ withFlights: value === 'true' }),
      options: [{ value: 'true', label: t('order.flights.here') }, { value: 'false', label: t('order.flights.no') }] }),
    ...(withFlights ? [
      ...flights.map((flight, index) => flightCard(app, flight, { index, alone: flights.length === 1, change,
        remove: () => set({ flights: flights.toSpliced(index, 1) }) })),
      flights.length < MOST_FLIGHTS && button({ label: t('order.addFlight'), icon: 'plus', name: 'order.addFlight',
        onClick: () => set({ flights: [...flights, { ...flights.at(-1) }] }) }),
    ] : withoutFlights(order, set)),
  ].filter(Boolean) });
}

function flightCard(app, { type, count, airfieldId }, { index, alone, change, remove }) {
  const { types } = loadTables().aircraft, flown = Object.keys(types).filter(name => types[name].task);
  const kinds = [['order.helicopters', true], ['order.planes', false]].map(([key, helicopter]) => ({ group: t(key), options: flown
    .filter(name => types[name].helicopter === helicopter).map(name => ({ value: name, label: anyTypeName(name) }))
      .sort((a, b) => a.label.localeCompare(b.label)) }));
  const bases = (app.terrain?.airfields ?? []).filter(({ stands }) => stands.length)
    .map(({ id, name }) => ({ value: String(id), label: name }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return el('div', { class: 'mg-box' },
    el('div', { class: 'mg-unit-head' }, el('b', {}, t('order.flight', { index: index + 1 })),
      !alone && button({ label: t('order.removeFlight'), icon: 'close', iconOnly: true, quiet: true, onClick: remove })),
    el('div', { class: 'mg-two' },
      select({ label: t('flight.type'), name: `order.type.${index}`, search: true, value: type, options: kinds, onChange: value =>
        change(index, { type: value }) }),
      numberField({ label: t('flight.count'), name: `order.count.${index}`, value: count, min: 1, max: 4, onChange: value =>
        change(index, { count: value }) })),
    select({ label: t('order.base'), name: `order.base.${index}`, search: true, value: String(airfieldId ?? ''),
      options: [{ value: '', label: t('order.any') }, ...bases], onChange: value =>
        change(index, { airfieldId: Number(value) || null }) }));
}

function withoutFlights({ expected, kind }, set) {
  return [note(t('order.noFlights.text')),
    numberField({ label: t('order.expected'), name: 'order.expected', value: expected, min: 1, max: 40, onChange: value =>
      set({ expected: value }) }),
    segmented({ label: t('order.kind'), name: 'order.kind', value: kind, onChange: value => set({ kind: value }),
      options: ['helicopter', 'plane'].map(value => ({ value, label: t(`order.kind.${value}`) })) })];
}

function objectivePart(app, { objective, near }, set) {
  const chosen = app.store && objectiveOf(app.store.state), title = t('order.objective');
  if (chosen && isKept(app.store.state, chosen.ref)) {
    return section({ id: 'order.objective', title, summary: chosen.title,
      body: [note(t('order.objective.chosen', { objective: chosen.title }))] });
  }
  const kinds = Object.entries(FAMILIES).map(([family, list]) => ({ group: t(`objective.family.${family}`),
    options: list.filter(kind => OBJECTIVE_KINDS.includes(kind)).map(kind => ({ value: kind, label: t(`objective.${kind}`) })) }));
  const towns = (app.terrain?.towns ?? []).filter(isTown).sort((a, b) => a.name.localeCompare(b.name));
  return section({ id: 'order.objective', title, open: false,
    summary: `${objective === 'any' ? t('order.any') : t(`objective.${objective}`)}${near ? `, ${near.name}` : ''}`, body: [
      select({ label: t('order.nature'), name: 'order.nature', value: objective, onChange: value => set({ objective: value }),
        options: [{ value: 'any', label: t('order.any') }, ...kinds] }),
      select({ label: t('order.near'), name: 'order.near', search: true, value: near?.name ?? '',
        options: [{ value: '', label: t('order.any') }, ...towns.map(({ name }) => ({ value: name, label: name }))],
        onChange: name => {
          const town = towns.find(item => item.name === name);
          set({ near: town ? { name, x: town.x, y: town.y } : null });
        } }),
      note(t('order.objective.help')),
    ] });
}

function enemyPart(app, { difficulty, fighters, patrols, friendly }, set) {
  const box = (name, value) => tick({ label: t(`order.${name}`), name: `order.${name}`, value, onChange: on => set({ [name]: on }) });
  return section({ id: 'order.enemy', title: t('order.enemy'), open: false, summary: t(`level.${difficulty}`).toLowerCase(), body: [
    segmented({ label: t('order.difficulty'), name: 'order.difficulty', value: difficulty, onChange: value => set({ difficulty: value }),
      options: DIFFICULTIES.map(value => ({ value, label: t(`level.${value}`) })) }),
    note(t(`level.${difficulty}.text`)), box('fighters', fighters), box('patrols', patrols), box('friendly', friendly)] });
}

function seedPart(app, { seed }, set) {
  return section({ id: 'order.seed', title: t('order.draw'), open: false, summary: t('order.seed.short', { seed }), body: [
    el('div', { class: 'mg-adder' }, textField({ label: t('order.seed'), name: 'order.seed', value: seed, onChange: value =>
      set({ seed: value.trim() }),
      check: value => (value.trim() ? '' : t('order.seed.empty')) }),
    button({ label: t('order.newSeed'), icon: 'dice', iconOnly: true, onClick: () => set({ seed: newSeed() }) })),
    note(t('order.seed.text'))] });
}
