/** The flights of the order: who flies what, for what, from where. One card for each, that says it all at a glance. */
import { flightRole, roleOptions, tooRecent } from '../../core/roles.js';
import { loadTables } from '../../core/tables.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, card, note, numberField, section, segmented, select } from '../kit.js';
import { anyTypeName, composition } from '../words.js';
import { flightsThere, yearFor } from './asked.js';
import { PRESETS, composed, presetOf } from './presets.js';

export const MOST_FLIGHTS = 6;

export function flightsPart(app, order, set) {
  const { withFlights, flights, side } = order, there = app.store ? flightsThere(app.store.state, side) : [];
  const title = t('order.flights'), year = yearFor(app.store?.state, order.period);
  if (there.length) {
    return section({ id: 'order.flights', title, summary: t('order.flightsThere', { n: there.length }),
      body: [...there.map(group => el('p', {}, el('b', {}, group.name), ` ${composition(group)}`)), note(t('order.flightsThere.text'))] });
  }
  const summary = withFlights ? flights.map(flight => flightText(flight, year)).join(', ') : t('order.flights.none');
  const change = (index, changes) => set({ flights: flights.map((flight, i) => (i === index ? { ...flight, ...changes } : flight)) });
  return section({ id: 'order.flights', title, summary, body: [
    segmented({ label: title, hideLabel: true, name: 'order.withFlights', value: String(withFlights), onChange: value =>
      set({ withFlights: value === 'true' }),
      options: [{ value: 'true', label: t('order.flights.here') }, { value: 'false', label: t('order.flights.no') }] }),
    ...(withFlights ? [
      seatsNote(app),
      composeForMe(order, { side, year }, set),
      ...flights.map((flight, index) => flightCard(app, flight, { index, year, alone: flights.length === 1,
        change: changes => change(index, changes), remove: () => set({ flights: flights.toSpliced(index, 1) }) })),
      flights.every(({ crew }) => crew === 'ai') && note(t('order.crew.nobody')),
      flights.length < MOST_FLIGHTS && button({ label: t('order.addFlight'), icon: 'plus', name: 'order.addFlight',
        onClick: () => set({ flights: [...flights, { ...flights.at(-1) }] }) }),
    ] : withoutFlights(order, set)),
  ].filter(Boolean) });
}

/** Where the seats come from, when a planned session says who is coming: a proposal, that the cards correct. */
function seatsNote({ prepared }) {
  if (!prepared?.seats.seated) return null;
  const { seated, maybe, unseated, left } = prepared.seats;
  return note([t('event.seats', { n: seated }), maybe && t('event.seats.maybe', { n: maybe }),
    unseated.length && t('event.seats.without', { n: unseated.length, names: unseated.join(', ') }),
    left && t('event.seats.left', { n: left })].filter(Boolean).join(' '));
}

const PICTURES = { alone: 'flight', supported: 'cap', full: 'sead' };

/** « Compose for me »: a touch fills the cards, that can all be changed. */
function composeForMe(order, mission, set) {
  const { year } = mission, tables = loadTables(), now = presetOf(order, mission, tables);
  const choice = preset => {
    const { flights: list, missing } = composed(preset, mission, tables);
    const what = list.flatMap((flight, i) => [i ? ', ' : '', el('span', { class: 'mg-whole' }, flightText(flight, year))]);
    const lacks = missing.map(({ role, from }) =>
      t(`order.compose.missing.${mission.side}`, { role: t(`order.role.${role}.short`), year: from }));
    return card({ icon: PICTURES[preset], name: `order.compose.${preset}`, title: t(`order.compose.${preset}`),
      text: el('span', {}, ...what, ...lacks.map(text => el('span', { class: 'mg-lack' }, text))), pressed: preset === now,
      onClick: () => set({ flights: list, preset }) });
  };
  return el('div', { class: 'mg-presets', role: 'group', 'aria-label': t('order.compose') }, el('h4', {}, t('order.compose')),
    ...PRESETS.map(choice));
}

/** « 2 × F-16C (SEAD, IA) » */
function flightText(flight, year) {
  const { type, count, crew } = flight, role = flightRole(flight, year, loadTables());
  const more = [role && t(`order.role.${role}.short`), crew === 'ai' && t('order.crew.ai')].filter(Boolean).join(', ');
  return `${count} × ${anyTypeName(type)}${more && ` (${more})`}`;
}

function flightCard(app, flight, { index, year, alone, change, remove }) {
  const { type, count, airfieldId, crew = 'players' } = flight, model = tooRecent(type, year, loadTables());
  const bases = (app.terrain?.airfields ?? []).filter(({ stands }) => stands.length)
    .map(({ id, name }) => ({ value: String(id), label: name }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return el('div', { class: 'mg-box' },
    el('div', { class: 'mg-unit-head' }, el('b', {}, t('order.flight', { index: index + 1 })),
      !alone && button({ label: t('order.removeFlight'), icon: 'close', iconOnly: true, quiet: true, onClick: remove })),
    el('div', { class: 'mg-two' },
      select({ label: t('flight.type'), name: `order.type.${index}`, search: true, value: type, options: typeChoices(), onChange: value =>
        change({ type: value }) }),
      numberField({ label: t('flight.count'), name: `order.count.${index}`, value: count, min: 1, max: 4, onChange: value =>
        change({ count: value }) })),
    model && note(t('order.tooRecent', { type: anyTypeName(type), model, year })),
    select({ label: t('order.role'), name: `order.role.${index}`, value: flightRole(flight, year, loadTables()) ?? '',
      options: roleChoices(type, year), onChange: value => change({ role: value || undefined }) }),
    segmented({ label: t('order.crew'), name: `order.crew.${index}`, value: crew, onChange: value =>
      change({ crew: value === 'ai' ? value : undefined }),
      options: ['players', 'ai'].map(value => ({ value, label: t(`order.crew.${value}`) })) }),
    select({ label: t('order.base'), name: `order.base.${index}`, search: true, value: String(airfieldId ?? ''),
      options: [{ value: '', label: t('order.any') }, ...bases], onChange: value =>
        change({ airfieldId: Number(value) || null }) }));
}

function typeChoices() {
  const { types } = loadTables().aircraft, flown = Object.keys(types).filter(name => types[name].task);
  return [['order.helicopters', true], ['order.planes', false]].map(([key, helicopter]) => ({ group: t(key), options: flown
    .filter(name => types[name].helicopter === helicopter).map(name => ({ value: name, label: anyTypeName(name) }))
      .sort((a, b) => a.label.localeCompare(b.label)) }));
}

/** Every role is shown: one that the type cannot have is greyed, and says why. */
const roleChoices = (type, year) => [{ value: '', label: t('order.role.any') }, ...roleOptions(type, year, loadTables())
  .map(({ role, why }) => ({ value: role, disabled: Boolean(why),
    label: why ? t('order.role.not', { role: t(`order.role.${role}`), why: t(`order.role.${why.code}`, why.params) })
      : t(`order.role.${role}`) }))];

function withoutFlights({ expected, kind }, set) {
  return [note(t('order.noFlights.text')),
    numberField({ label: t('order.expected'), name: 'order.expected', value: expected, min: 1, max: 40, onChange: value =>
      set({ expected: value }) }),
    segmented({ label: t('order.kind'), name: 'order.kind', value: kind, onChange: value => set({ kind: value }),
      options: ['helicopter', 'plane'].map(value => ({ value, label: t(`order.kind.${value}`) })) })];
}
