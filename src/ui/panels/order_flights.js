/** The flights of the order: who flies what, for what, from where. One card for each, that says it all at a glance. */
import { flightRole, roleOptions, tooRecent } from '../../core/roles.js';
import { loadTables } from '../../core/tables.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, card, message, note, numberField, section, segmented, select, tick } from '../kit.js';
import { isOpen, keepOpen } from '../rp.js';
import { anyTypeName, composition } from '../words.js';
import { basedRotors, flightsThere, wantsPad, withPad, yearFor } from './asked.js';
import { coversIn, withFoes } from './cover.js';
import { PRESETS, composed, crewFor, presetOf } from './presets.js';

const MOST_FLIGHTS = 6;

export function flightsPart(app, order, change) {
  const { withFlights, flights, side } = order, there = app.store ? flightsThere(app.store.state, side) : [];
  const set = changes => change(withFoes(app.store?.state, order, changes));
  const title = t('order.flights'), year = yearFor(app.store?.state, order.period);
  if (there.length) {
    return section({ id: 'order.flights', title, summary: t('order.flightsThere', { n: there.length }),
      body: [...there.map(group => el('p', {}, el('b', {}, group.name), ` ${composition(group)}`)), note(t('order.flightsThere.text')),
        foesNote(app, order)].filter(Boolean) });
  }
  const summary = withFlights ? flights.map(flight => flightText(flight, year)).join(', ') : t('order.flights.none');
  const changeOne = (index, changes) => set({ flights: flights.map((flight, i) => (i === index ? { ...flight, ...changes } : flight)) });
  return section({ id: 'order.flights', title, summary, body: [
    segmented({ label: title, hideLabel: true, name: 'order.withFlights', value: String(withFlights), onChange: value =>
      set({ withFlights: value === 'true' }),
      options: [{ value: 'true', label: t('order.flights.here') }, { value: 'false', label: t('order.flights.no') }] }),
    ...(withFlights ? [
      composeForMe(order, { side, year }, set),
      el('div', { class: 'mg-flights' }, ...flights.map((flight, index) => flightCard(app, flight, { index, year,
        alone: flights.length === 1, change: changes => changeOne(index, 'type' in changes ? { ...changes, ...crewFor(flights, index,
          changes.type, loadTables()) } : changes), remove: () => removeFlight(flights, index, set) }))),
      foesNote(app, order),
      flights.every(({ crew }) => crew === 'ai') && note(t('order.crew.nobody')),
      flights.length < MOST_FLIGHTS && button({ label: t('order.addFlight'), icon: 'plus', name: 'order.addFlight', onClick: () => {
        keepOpen(foldOf(flights.length), true);                // the one that comes is the one to fill in
        const { placed, ...like } = flights.at(-1);
        set({ flights: [...flights, like] });
      } }),
      ...forwardPad(app, order, set),
    ] : withoutFlights(order, set)),
  ].filter(Boolean) });
}

/** Who the flights that keep the sky will meet, or that nobody will come. */
export function foesNote(app, order, { onlyNobody } = {}) {
  const [role] = coversIn(app.store?.state, order).sort();
  if (!role || (order.fighters && onlyNobody)) return null;
  return note(t(order.fighters ? 'order.foes' : 'order.foes.none', { who: t(`order.foes.${role}`) }));
}

/** The fold of a card: a flight that is alone is open, several are one line each until one is touched. */
const foldOf = index => `order.flight.${index}`;

/** The cards after it take its place: what was open stays open. */
function removeFlight(flights, index, set) {
  for (let i = index; i < flights.length; i++) keepOpen(foldOf(i), i + 1 < flights.length && isOpen(foldOf(i + 1), false));
  set({ flights: flights.toSpliced(index, 1) });
}

/** The pad or a base: a touch on one puts the other out, and the line under the box says which holds. */
function forwardPad(app, order, set) {
  if (!order.flights.some(({ type }) => loadTables().aircraft.types[type]?.helicopter)) return [];
  const isOn = wantsPad(order), based = basedRotors(order.flights);
  const list = based.map(({ index, airfieldId }) => [t('order.flight', { index: index + 1 }), baseName(app, airfieldId)].filter(Boolean)
    .join(', ')).join(' · ');
  return [tick({ label: t('order.farp'), name: 'order.farp', value: isOn, onChange: on => set(on ? withPad(order) : { farp: false }) }),
    isOn ? note(t('order.farp.on')) : based.length > 0 && note(t('order.farp.based', { list }))];
}

const baseName = (app, airfieldId) => app.terrain?.airfields.find(({ id }) => id === airfieldId)?.name;

const PICTURES = { alone: 'flight', supported: 'cap', full: 'sead' };

/** « Compose for me »: a touch fills the cards, that can all be changed. */
function composeForMe(order, mission, set) {
  const { year } = mission, tables = loadTables(), now = presetOf(order, mission, tables), { flights: own, fighters, isCalled } = order;
  const choice = preset => {
    const { flights: list, missing } = composed(preset, mission, tables);
    const what = list.flatMap((flight, i) => [i ? ', ' : '', el('span', { class: 'mg-whole' }, flightText(flight, year))]);
    const lacks = missing.map(({ role, from }) =>
      t(`order.compose.missing.${mission.side}`, { role: t(`order.role.${role}.short`), year: from }));
    return card({ icon: PICTURES[preset], name: `order.compose.${preset}`, title: t(`order.compose.${preset}`),
      text: el('span', {}, ...what, ...lacks.map(text => el('span', { class: 'mg-lack' }, text))), pressed: preset === now,
      onClick: () => {
        const back = () => set({ flights: own, fighters, isCalled });
        if (!now) message(t('order.compose.replaced'), { action: { label: t('order.compose.back'), run: back } });
        set({ flights: list, preset });
      } });
  };
  return el('div', { class: 'mg-presets', role: 'group', 'aria-label': t('order.compose') }, el('h4', {}, t('order.compose')),
    ...PRESETS.map(choice));
}

/** « 2 × F-16C (SEAD, IA) », « 4 × Mi-24P (pilotes) » */
function flightText(flight, year) {
  const { type, count, crew } = flight, role = flightRole(flight, year, loadTables());
  const more = [role && t(`order.role.${role}.short`), t(`order.crew.${crew ?? 'players'}.short`)].filter(Boolean).join(', ');
  return `${count}\u00a0×\u00a0${anyTypeName(type)} (${more})`;
}

function flightCard(app, flight, { index, year, alone, change, remove }) {
  const { type, count, airfieldId, crew = 'players' } = flight, model = tooRecent(type, year, loadTables());
  const bases = (app.terrain?.airfields ?? []).filter(({ stands }) => stands.length)
    .map(({ id, name }) => ({ value: String(id), label: name }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const summary = [`${model ? '⚠ ' : ''}${flightText(flight, year)}`, baseName(app, airfieldId)].filter(Boolean).join(', ');
  return section({ id: alone ? 'order.flight.alone' : foldOf(index), title: t('order.flight', { index: index + 1 }), open: alone, summary,
    body: () => [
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
        change({ airfieldId: Number(value) || null }) }),
    !alone && button({ label: t('order.removeFlight'), icon: 'trash', name: `order.removeFlight.${index}`, onClick: remove }),
  ].filter(Boolean) });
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
