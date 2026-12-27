/** The form of « Generate… »: the order given to the generator. Everything has a value to start from. */
import { OBJECTIVE_KINDS } from '../../engine/kinds.js';
import { loadTables } from '../../core/tables.js';
import { clock, groups } from '../../core/views.js';
import { isTown } from '../../export/picture.js';
import { el, icon } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, notice, numberField, planned, section, segmented, select, textField, tick } from '../kit.js';
import { setOf, setTitle } from '../sets.js';
import { sideLabel } from '../side.js';
import { anyTypeName, composition, spoken } from '../words.js';
import { USUAL_DATES, chosenObjective, dateFor, flightsThere, newSeed, redrawnIn } from './asked.js';

const GENRES = [['strike', 'target'], ['support', 'unit'], ['interdiction', 'flight'], ['airDefence', 'triggers']];
const LATER = 'MG-V0.2.0';
const SESSIONS = ['60', '90', '120'];
const DIFFICULTIES = ['easy', 'normal', 'hard'];
const MOST_FLIGHTS = 4;
const FAMILIES = {
  forces: ['depot', 'commandPost', 'artillery', 'farp'], airDefence: ['samSite', 'earlyWarning'],
  buildings: ['factory', 'powerPlant', 'fuelDepot', 'radioRelay', 'building'], works: ['bridge', 'runway'],
};

/**
 * @param {import('../app.js').App} app
 * @param {Object} order  what the form holds
 * @param {(changes: Object) => void} set
 * @param {string} why  why nothing can be drawn, or ''
 */
export function orderForm(app, order, set, why) {
  const parts = [missionPart, flightsPart, objectivePart, enemyPart, seedPart];
  return el('div', {},
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, t('start.generate.title')),
      el('p', {}, t('order.text')))),
    why && notice({ title: t('order.cannot'), text: why }), app.store && keptPart(app.store.state),
    ...parts.map(part => part(app, order, set)));
}

/** What the next draw leaves where it is: whole sites, since the user touched one of their groups. */
function keptPart(state) {
  const isRedrawn = redrawnIn(state), stays = groups(state).filter(group => group.meta?.source === 'generated' && !isRedrawn(group));
  const sets = new Set(stays.map(({ id }) => setOf(state, id)));
  const names = [...sets].map(set => `${setTitle(set)} (${set.main.meta.site ?? set.main.name})`);
  return names.length > 0 && note(t('order.kept', { list: names.join(', ') }));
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

function objectivePart(app, { objective, near, mediumRange }, set) {
  const chosen = app.store && chosenObjective(app.store.state), title = t('order.objective');
  if (chosen) {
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
      objective === 'samSite' && tick({ label: t('order.mediumRange'), name: 'order.mediumRange', value: mediumRange,
        onChange: on => set({ mediumRange: on }) }),
      objective === 'samSite' && note(t('order.mediumRange.help')),
      select({ label: t('order.near'), name: 'order.near', search: true, value: near?.name ?? '',
        options: [{ value: '', label: t('order.any') }, ...towns.map(({ name }) => ({ value: name, label: name }))],
        onChange: name => {
          const town = towns.find(item => item.name === name);
          set({ near: town ? { name, x: town.x, y: town.y } : null });
        } }),
      note(t('order.objective.help')),
    ].filter(Boolean) });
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
