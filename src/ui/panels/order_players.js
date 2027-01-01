/**
 * « Vols des joueurs »: one card for each flight that players will fly, all alike, and none before the others. Each says in what, for what,
 * and what the AI does for it.
 */
import { CARRIES } from '../../core/roles.js';
import { loadTables } from '../../core/tables.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, notice, numberField, section, segmented, tick } from '../kit.js';
import { isOpen, keepOpen } from '../rp.js';
import { composition } from '../words.js';
import { basedRotors, flightsThere, heldCards, settingOf, wantsPad, withPad, yearFor } from './asked.js';
import { isPiloted, placesOf, supportOf, withoutFlight } from './cards.js';
import { castFor, firstYear, lacksAttack, supportsFor, withAi } from './cast.js';
import { coversIn, withCast, withFoes } from './cover.js';
import { heldFields, heldNote } from './held_card.js';
import { baseNameOf } from './order_base.js';
import { aiText, flightFields, flightTitle, pilotedText } from './order_card.js';
import { orderTrucks } from './trucks.js';

const MOST_FLIGHTS = 6;
const ANY = { type: null, count: 2, airfieldId: null };
/** With more than two, the cards are folded: a line says it all of each. */
const OPEN_AT_FIRST = 2;

/** @param {import('../app.js').App} app @param {Object} order @param {(changes: Object) => void} change */
export function playersPart(app, order, change) {
  const { state } = app.store ?? {}, { flights, side } = order, there = state ? flightsThere(state, side) : [];
  if (there.length) return placedAlready(app, order, there);
  const setting = settingOf(state, order), places = placesOf(flights, isPiloted), set = changes => change(withFoes(state, order, changes));
  const held = state ? heldCards(order, state) : [];
  const summary = places.map(index => pilotedText(flights, index, setting)).join(' · ') || t('order.flights.none');
  return section({ id: 'order.players', title: t('order.players'), summary, body: [
    places.length > 0 && el('div', { class: 'mg-flights' }, ...places.map((index, n) => flightCard(app, order, { index, n, setting, set,
      change, held }))),
    ...(flights.length ? [] : withoutFlights(order, change)), !places.length && flights.length > 0 && note(t('order.crew.nobody')),
    ...(lacksAttack(flights, setting, loadTables()) ? attackMissing(flights, setting, set) : []), ...crewsField(order, setting, set),
    places.length < MOST_FLIGHTS && button({ label: t('order.addFlight'), icon: 'plus', name: 'order.addFlight', onClick: () => {
      keepOpen(foldOf(places.length), true);                 // the one that comes is the one to fill in
      set({ flights: [...flights, ANY] });
    } }),
    foesNote(app, order), ...forwardPad(app, order, set),
  ].filter(Boolean) });
}

/** Nothing is left to say of the flights when the user put them in the mission himself. */
const placedAlready = (app, order, there) => section({ id: 'order.players', title: t('order.players'),
  summary: t('order.flightsThere', { n: there.length }), body: [
    ...there.map(group => el('p', {}, el('b', {}, group.name), ` ${composition(group)}`)),
    note(t('order.flightsThere.text')), foesNote(app, order)].filter(Boolean) });

// ---- one card

/** The fold of a card, by its place among those of players. */
const foldOf = n => `order.flight.${n}`;

function flightCard(app, order, { index, n, setting, set, change, held }) {
  const { flights } = order, card = flights[index], { state } = app.store ?? {}, all = placesOf(flights, isPiloted).length;
  // what this flight does decides who can help it
  const changeIt = changes => change(withCast(state, order, { flights: flights.with(index, chosen(card, changes)) }));
  const remove = () => {
    // the cards after it take its place: what was open stays open
    for (let i = n; i < all; i++) keepOpen(foldOf(i), i + 1 < all && isOpen(foldOf(i + 1), all <= OPEN_AT_FIRST));
    set({ flights: withoutFlight(flights, index) });
  };
  return section({ id: foldOf(n), title: flightTitle(flights, index), summary: pilotedText(flights, index, setting),
    open: all <= OPEN_AT_FIRST, body: () => {
      const { type, count, tooRecent, role, early, base } = flightFields(app, card, { index, setting, change: changeIt });
      const isHeld = Boolean(held[index]);
      return [...heldNote(app, held[index]), ...heldFields(isHeld, el('div', { class: 'mg-two' }, type, count), tooRecent,
        !card.type && note(t('order.type.any')), role, early), supports(app, flights, { index, setting, set, held }),
        section({ id: `${foldOf(n)}.base`, title: t('order.base'), open: false,
          summary: baseNameOf(app, card) ?? t('order.any'), body: heldFields(isHeld, base) }),
        button({ label: t('order.removeFlight'), icon: 'trash', quiet: true, name: `order.removeFlight.${index}`, onClick: remove }),
      ].filter(Boolean);
    } });
}

/** What is chosen by hand is no longer what was drawn. */
function chosen({ cast, ...card }, changes) {
  const { role, padId, ship, ...rest } = { ...card, ...changes };
  return { ...rest, ...(role && { role }), ...(padId && { padId }), ...(ship && { ship }), ...(cast && !('type' in changes) && { cast }) };
}

// ---- what the AI does for it

/** One box for each thing that the AI can do for this flight, with a sentence that says what it is. */
function supports(app, flights, { index, setting, set, held }) {
  const tables = loadTables(), offered = supportsFor(flights[index], setting, tables);
  // one that an older version had given it is there to be taken away
  const roles = ['cap', 'sead', 'escort'].filter(role => offered.includes(role) || supportOf(flights, index, role) >= 0);
  return el('div', { class: 'mg-supports', role: 'group', 'aria-label': t('order.supports') }, el('h4', {}, t('order.supports')),
    ...(roles.length ? roles.map(role => support(app, flights, { role, index, setting, set, held })) : [note(t('order.supports.none'))]),
    roles.length > 0 && !roles.includes('escort') && tables.aircraft.types[flights[index].type]?.helicopter
      && note(t('order.supports.noEscort')));
}

function support(app, flights, { role, index, setting, set, held }) {
  const tables = loadTables(), at = supportOf(flights, index, role), isOn = at >= 0, there = castFor(role, setting, tables).length > 0;
  const why = there || isOn ? '' : t(`order.supports.missing.${setting.side}`, { year: firstYear(role, setting, tables) });
  const label = el('span', {}, el('b', {}, t(`order.role.${role}`)), el('small', {}, why || t(`order.supports.${role}`)));
  const fold = `order.support.${role}.${index}`;
  return el('div', { class: 'mg-support' },
    tick({ label, name: `order.support.${index}.${role}`, value: isOn, disabled: Boolean(why), onChange: on => {
      keepOpen(fold, false);
      set({ flights: on ? withAi(flights, role, { setting, tables, index }) : withoutFlight(flights, at) });
    } }),
    isOn && section({ id: fold, title: aiText(flights[at]), open: false,
      body: () => aiFields(app, flights, { index: at, setting, set, held, isSupport: true }) }));
}

/**
 * In what the AI comes, and how many.
 * @param {import('../app.js').App} app
 * @param {Object[]} flights
 * @param {{ index: number, setting: Object, set: Function, held: Object[], isSupport?: boolean }} options  `held`: as `heldCards` gives
 *   them; `isSupport`: its role is that of its box, and its base is up to the draw
 */
export function aiFields(app, flights, { index, setting, set, held, isSupport = false }) {
  const card = flights[index], tables = loadTables();
  const change = changes => set({ flights: flights.with(index, aiChosen(card, changes, setting, tables)) });
  const { type, count, tooRecent, role, base } = flightFields(isSupport ? {} : app, card, { index, setting, change });
  return [...heldNote(app, held[index]), ...heldFields(Boolean(held[index]), !isSupport && role,
    el('div', { class: 'mg-two' }, type, count), tooRecent, !isSupport && base).filter(Boolean)];
}

/** An aircraft that is given back to the draw, or that cannot do what is asked now, is cast at once: the card says in what it comes. */
function aiChosen({ cast, ...card }, changes, setting, tables) {
  const { padId, ship, ...rest } = { ...card, ...changes }, next = { ...rest, ...(padId && { padId }), ...(ship && { ship }) };
  if (changes.type) return next;
  const isCastAgain = 'type' in changes || 'role' in changes;
  if (!isCastAgain) return { ...next, ...(cast && { cast }) };
  const [drawn] = withAi([], next.role, { setting, tables });
  return drawn ? { ...next, type: drawn.type, cast: true } : card;
}

// ---- when something is missing

/** Every kind of mission has something to attack: somebody has to go for it. */
function attackMissing(flights, setting, set) {
  const isTransport = setting.genre === 'transport', key = isTransport ? 'order.noCarrier' : 'order.noAttack';
  return [notice({ title: t(key), text: t(`${key}.text`) }), button({ label: t(`${key}.add`), icon: 'plus', name: 'order.noAttack.add',
    onClick: () => set({ flights: withAi(flights, isTransport ? CARRIES : 'strike', { setting, tables: loadTables() }) }) })];
}

/** In a transport, a seat that stays empty is one trip more for the others: nothing to ask when none of them takes men. */
function crewsField({ genre, flights, crews }, setting, set) {
  const flown = flights.filter(isPiloted), seats = flown.reduce((sum, { count }) => sum + count, 0);
  if (genre !== 'transport' || seats < 2 || lacksAttack(flown, setting, loadTables())) return [];
  return [numberField({ label: t('order.crews'), name: 'order.crews', value: Math.min(crews ?? seats, seats), min: 1, max: seats,
    onChange: value => set({ crews: value === seats ? null : value }) }), note(t('order.crews.text'))];
}

function withoutFlights({ expected, kind }, set) {
  return [note(t('order.noFlights.text')),
    numberField({ label: t('order.expected'), name: 'order.expected', value: expected, min: 1, max: 40, onChange: value =>
      set({ expected: value }) }),
    segmented({ label: t('order.kind'), name: 'order.kind', value: kind, onChange: value => set({ kind: value }),
      options: ['plane', 'helicopter'].map(value => ({ value, label: t(`order.kind.${value}`) })) })];
}

/** Who the flights that keep the sky will meet, or that nobody will come. */
export function foesNote(app, order, { onlyNobody } = {}) {
  const [role] = coversIn(app.store?.state, order).sort();
  if (!role || (order.fighters && onlyNobody)) return null;
  return note(t(order.fighters ? 'order.foes' : 'order.foes.none', { who: t(`order.foes.${role}`) }));
}

/** The pad or a base: a touch on one puts the other out, and the line under the box says which holds. */
function forwardPad(app, order, set) {
  if (!order.flights.some(({ type }) => loadTables().aircraft.types[type]?.helicopter)) return [];
  const isOn = wantsPad(order), based = basedRotors(order.flights);
  const lineOf = ({ index }) => [flightTitle(order.flights, index), baseNameOf(app, order.flights[index])].filter(Boolean).join(', ');
  const list = based.map(lineOf).join(' · ');
  return [tick({ label: t('order.farp'), name: 'order.farp', value: isOn, onChange: on => set(on ? withPad(order) : { farp: false }) }),
    isOn ? note(t('order.farp.on')) : based.length > 0 && note(t('order.farp.based', { list })),
    isOn && orderTrucks(app.store?.state, order, yearFor(app.store?.state, order.period), set)].filter(Boolean);
}
