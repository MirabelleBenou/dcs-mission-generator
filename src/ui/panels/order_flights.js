/** Who comes with the flight of the user: the sets that fill the cards, and one card for each flight, that says it all at a glance. */
import { loadTables } from '../../core/tables.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, card, message, note, section, tick } from '../kit.js';
import { isOpen, keepOpen } from '../rp.js';
import { listText } from '../words.js';
import { basedRotors, flightsThere, missingIn, wantsPad, withPad } from './asked.js';
import { coversIn, settingOf, withFoes } from './cover.js';
import { baseName, cardText, flightFields, flightTitle } from './order_card.js';
import { askFirst } from './order_yours.js';
import { PRESETS, composed, crewFor, presetOf, rolesWith } from './presets.js';

const MOST_FLIGHTS = 6;

/** Nothing is left to say of the flights when they are in the mission already, or made elsewhere. */
export function flightsPart(app, order, change) {
  const { withFlights, flights, side } = order, state = app.store?.state, set = changes => change(withFoes(state, order, changes));
  if (state && side && flightsThere(state, side).length) return foesNote(app, order);
  if (!withFlights) return null;
  const { year } = settingOf(state, order);
  // an aircraft that is chosen here is no longer one that was cast
  const changeOne = (index, changes) => set({ flights: flights.with(index, { ...flights[index], ...changes, ...('type' in changes
    && { cast: undefined, ...crewFor(flights, index, changes.type, loadTables()) }) }) });
  const summary = flights.slice(1).map(flight => cardText(app, flight, year)).join(', ') || t('order.with.none');
  return section({ id: 'order.flights', title: t('order.with'), summary, body: [
    composeForMe(state, order, set),
    flights.length > 1 && el('div', { class: 'mg-flights' }, ...flights.slice(1).map((flight, i) => flightCard(app, order, { index: i + 1,
      year, change: changes => changeOne(i + 1, changes), remove: () => removeFlight(flights, i + 1, set) }))),
    foesNote(app, order),
    flights.every(({ crew }) => crew === 'ai') && note(t('order.crew.nobody')),
    flights.length < MOST_FLIGHTS && button({ label: t('order.addFlight'), icon: 'plus', name: 'order.addFlight', onClick: () => {
      keepOpen(foldOf(flights.length), true);                // the one that comes is the one to fill in
      const { placed, cast, ...like } = flights.at(-1);
      set({ flights: [...flights, like] });
    } }),
    ...forwardPad(app, order, set),
  ].filter(Boolean) });
}

/** Who the flights that keep the sky will meet, or that nobody will come. */
export function foesNote(app, order, { onlyNobody } = {}) {
  const [role] = coversIn(app.store?.state, order).sort();
  if (!role || (order.fighters && onlyNobody)) return null;
  return note(t(order.fighters ? 'order.foes' : 'order.foes.none', { who: t(`order.foes.${role}`) }));
}

/** The fold of a card: one line each, until one is touched. */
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
  const list = based.map(({ index, airfieldId }) => [flightTitle(order, index), baseName(app, airfieldId)].filter(Boolean).join(', '))
    .join(' · ');
  return [tick({ label: t('order.farp'), name: 'order.farp', value: isOn, onChange: on => set(on ? withPad(order) : { farp: false }) }),
    isOn ? note(t('order.farp.on')) : based.length > 0 && note(t('order.farp.based', { list }))];
}

const PICTURES = { alone: 'flight', supported: 'cap', full: 'sead' };

/** « Compose for me »: a touch fills the cards, that can all be changed. It says what each one does; the cards say in what. */
function composeForMe(state, order, set) {
  const { flights: own, fighters, isCalled } = order, setting = settingOf(state, order), tables = loadTables();
  const now = presetOf(order, setting, tables), isReady = !missingIn(state, order).length;
  const choice = preset => {
    const { flights: list, missing } = isReady ? composed(preset, setting, own, tables) : { missing: [] };
    const roles = isReady ? list.slice(1).map(({ role }) => role) : rolesWith(preset, own, setting.year, tables);
    const lacks = missing.map(({ role, from }) =>
      t(`order.compose.missing.${setting.side}`, { role: t(`order.role.${role}.short`), year: from }));
    return card({ icon: PICTURES[preset], name: `order.compose.${preset}`, title: t(`order.compose.${preset}`), disabled: !isReady,
      text: el('span', {}, withText(roles), ...lacks.map(text => el('span', { class: 'mg-lack' }, text))), pressed: preset === now,
      onClick: () => {
        const back = () => set({ flights: own, fighters, isCalled });
        if (!now) message(t('order.compose.replaced'), { action: { label: t('order.compose.back'), run: back } });
        set({ flights: list, preset });
      } });
  };
  return el('div', { class: 'mg-presets', role: 'group', 'aria-label': t('order.compose') }, el('h4', {}, t('order.compose')),
    !isReady && note(askFirst(state, order)), ...PRESETS.map(choice));
}

/** « Ton vol, avec une attaque au sol et une couverture aérienne tenues par l’IA. » */
const withText = roles => (roles.length ? t('order.compose.with', { n: roles.length, list: listText(roles.map(role =>
  t(`order.compose.role.${role}`))) }) : t('order.compose.nobody'));

function flightCard(app, order, { index, year, change, remove }) {
  const flight = order.flights[index];
  return section({ id: foldOf(index), title: flightTitle(order, index), open: false, summary: cardText(app, flight, year), body: () => {
    const { type, count, tooRecent, role, crew, base } = flightFields(app, flight, { index, year, change });
    return [el('div', { class: 'mg-two' }, type, count), tooRecent, role, crew, base,
      button({ label: t('order.removeFlight'), icon: 'trash', name: `order.removeFlight.${index}`, onClick: remove })].filter(Boolean);
  } });
}
