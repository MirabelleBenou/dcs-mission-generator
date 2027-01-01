/** Where and how a flight starts: airfield, stands, pad, engines, on the ground or in the air. */
import { distance } from '../../../core/geo.js';
import { deckTakes, shipInfo } from '../../../core/hulls.js';
import { standRef } from '../../../core/stands.js';
import { loadTables } from '../../../core/tables.js';
import { groupOfUnit, groups } from '../../../core/views.js';
import { baseOperations, comesHome } from '../../bases.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { baseOption, baseTitle } from '../../names.js';
import { button, message, note, numberField, section, segmented, select, showField } from '../../kit.js';
import { refusalText } from '../../refusals.js';
import { keepOpen } from '../../rp.js';
import { groupTitle } from '../../titles.js';
import { standsOfFlight } from '../../stand_plan/model.js';
import { deckNotes, expectedOf } from '../../stand_plan/deck.js';
import { deckCautions, hasDeckPlan, planName } from '../../stand_plan/places.js';
import { openStandPlan } from '../../stand_plan/window.js';
import { sideName } from '../../words.js';
import { act, tryTo } from '../run.js';
import { hourField, hourOf } from './hours.js';
import { pickOnMap } from './pick.js';
import { airbaseName } from './words.js';

const WAYS = ['parking', 'runway', 'ground', 'air'];
const ENGINES = { parking: ['parkingCold', 'parkingHot'], ground: ['groundCold', 'groundHot'] };
const PAD = 'Heliports';

const wayOf = type => WAYS.find(way => ENGINES[way]?.includes(type) || way === type) ?? 'air';
/** The base of a point, as a value of the list: an airfield, or the unit that is a pad. */
const baseOf = ({ airbaseId, padUnitId }) => (padUnitId !== null ? `pad ${padUnitId}` : airbaseId !== null ? `base ${airbaseId}` : null);
const baseInput = base => {
  const [kind, id] = base.split(' ');
  return kind === 'pad' ? { padId: Number(id) } : { airbaseId: Number(id) };
};

/** @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group */
export function startSection(app, group) {
  return section({ id: 'group.start', title: t('start.title'), open: false, summary: summaryOf(app, group),
    body: () => startBody(app, group) });
}

/** The deck that a flight starts from: 'catapult' for planes on a ship that has some, else 'deck'; null on land. */
function deckOf({ store }, { category, route: [{ padUnitId }] }) {
  const ship = padUnitId === null ? null : groupOfUnit(store.state, padUnitId);
  if (ship?.category !== 'ship') return null;
  const { type } = ship.units.find(({ id }) => id === padUnitId);
  return category === 'plane' && shipInfo(loadTables(), type)?.deck === 'catapult' ? 'catapult' : 'deck';
}

/** A start from a ship has its own words. */
function deckStart(type, deck) {
  return t(`flight.start.deck.${type === 'runway' ? (deck === 'catapult' ? 'catapult' : 'ready') : type}`);
}

function summaryOf(app, group) {
  const { store } = app, { route: [{ type, airbaseId, padUnitId, etaS }], units } = group;
  const { state } = store;
  const way = wayOf(type), named = loadTables().theatres.theatres[state.theatre]?.airports[airbaseId], base = named && baseTitle(named);
  const deck = deckOf(app, group);
  const where = deck ? null : padUnitId !== null ? t('flight.pad') : base;
  const stands = [...new Set(units.map(({ stand }) => stand).filter(Boolean))];
  const how = deck && way !== 'air' && way !== 'ground' ? deckStart(type, deck) : t(`flight.start.${way === 'air' ? 'air' : type}`);
  return [how, where,
    way === 'parking' && padUnitId === null && stands.length > 0
      && t('start.stands.short', { n: stands.length, stands: stands.join(', ') }),
    etaS > 0 && t('start.at', { hour: hourOf(store, etaS) })]
    .filter(Boolean).join(', ');
}

/**
 * A button that gives back to a flight the base that the draw had given it, when somebody chose another one; null when nobody did. The next
 * draw then moves it again with the others.
 */
export function baseOfDraw(app, group) {
  const { id, meta, route: [first] } = group;
  const { generator } = app.store.state.meta, drawn = generator?.summary?.routes?.find(({ groupId }) => groupId === id)?.start?.airbaseId;
  if (meta?.source !== 'generated' || meta.locked || drawn === undefined || first.airbaseId === drawn) return null;
  const back = () => act(app, 'apply_batch', { label: 'op.start', operations: toBase(group, `base ${drawn}`) }, 'op.start');
  return el('div', { class: 'mg-choices' }, el('button', { type: 'button', class: 'mg-choice', name: 'start.baseOfDraw',
    onclick: back },
  el('span', {}, t('start.baseOfDraw')), el('small', {}, airbaseName(app.store.state, drawn))));
}

/**
 * The sentence of a refusal, for the field. When it is a deck that does not take the aircraft of a flight, the page says it too, with a
 * button that goes to the base of this flight.
 * @param {{ code: string, params: Object }} error
 * @returns {string}
 */
export function offerBase(app, error) {
  const text = refusalText(error), { groupId } = error.params ?? {};
  if (error.code === 'WRONG_PAD' && groupId !== undefined) {
    message(text, { kind: 'error', action: { label: t('list.unposed.change'), run: () => showBase(app, groupId) } });
  }
  return text;
}

/** The sheet of a flight, with its base in hand. */
function showBase({ session }, id) {
  keepOpen('group.start', true);
  session.selection.set({ kind: 'group', id });
  setTimeout(() => {
    const head = document.querySelector('.mg-panel [data-fold="group.start"] .ui-fold-head');
    if (head?.getAttribute('aria-expanded') === 'false') head.click();
    showField('start.base');
  }, 50);
}

/** Another base for where it starts, and for where it comes back when that was the same one: the map does no other. */
function toBase(group, value) {
  const [kind, id] = value.split(' ');
  const isPad = kind === 'pad', isDeck = isPad && group.route[0].type === 'runway'; // no other pad is offered to who leaves a runway
  return baseOperations(group, comesHome(group) ? 'both' : 'start', { isPad, isDeck, id: Number(id) });
}

function startBody(app, group) {
  const { route: [first], units, category } = group, way = wayOf(first.type), bases = basesFor(app, group), now = baseOf(first);
  const set = input => tryTo(app, 'set_start', { groupId: group.id, ...input }, 'op.start');
  const deck = deckOf(app, group);
  const hot = first.type.endsWith('Hot'), startOf = next => ENGINES[next]?.[Number(hot)] ?? next;
  const toWay = next => {
    if (next === way) return '';
    const fields = bases.filter(({ pad, deck }) => next === 'parking' || !pad || deck);
    const base = fields.find(({ value }) => value === now) ?? fields[0];
    if (!['parking', 'runway'].includes(next)) return set({ start: next === 'ground' ? startOf(next) : next });
    return base ? set({ start: startOf(next), ...baseInput(base.value) }) : t('start.noBase');
  };
  const offered = bases.filter(({ pad, deck }) => way === 'parking' || !pad || deck);
  const some = (title, wanted) => ({ group: title, options: offered.filter(wanted) });
  const lists = [some(t('start.bases', { side: sideName(group.side) }), ({ pad, side }) => !pad && side === group.side),
    some(t('start.bases.neutral'), ({ pad, side }) => !pad && side !== group.side), some(t('start.pads'), ({ pad, deck }) => pad && !deck),
    some(t('start.decks'), ({ deck }) => deck)];
  const strange = now && !offered.some(({ value }) => value === now) ? [{ value: now, label: t('start.base.kept') }] : [];
  return [
    segmented({ label: t('start.way'), name: 'start.way', value: way, onChange: toWay,
      // there is no ground on a ship
      options: WAYS.filter(value => value !== 'ground' || !deck)
        .map(value => ({ value, label: t(`start.way.${value === 'runway' ? runwayOf(app, first) : value}`) })) }),
    ENGINES[way] && segmented({ label: t('start.engines'), name: 'start.engines', value: hot ? 'hot' : 'cold',
      options: ['cold', 'hot'].map(value => ({ value, label: t(`start.engines.${value}`) })),
      onChange: value => set({ start: ENGINES[way][Number(value === 'hot')] }) }),
    now && select({ label: t('start.base'), name: 'start.base', search: true, value: now,
      categories: { key: 'bases', list: ['field', 'deck', 'pad'].map(id => ({ id, label: t(`cats.bases.${id}`) })),
        of: value => kindOfBase(lists, value) },
      options: [...strange, ...lists.filter(({ options }) => options.length)],
      onChange: base => tryTo(app, 'apply_batch', { label: 'op.start', operations: toBase(group, base) }, 'op.start') }),
    way === 'parking' && first.padUnitId === null && standFields(app, group, set),
    way === 'parking' && hasDeckPlan(app.store.state, group) && deckFields(app, group),
    way === 'ground' && numberField({ label: t('units.heading'), name: 'start.heading',
      value: Math.round(units[0].headingDeg) % 360, min: 0,
      max: 359, unit: '°', bare: true, onChange: headingDeg => set({ start: first.type, headingDeg }) }),
    !now && button({ label: t('start.place'), icon: 'map', name: 'start.place', onClick: () => pickOnMap(app, {
      text: t(category === 'helicopter' && way === 'ground' ? 'pick.start.ground' : 'pick.start'),
      onTouch: ({ point }) => set({ start: way === 'air' ? 'air' : first.type, pos: { x: point.x, y: point.y } }) }) }),
    note(t(deck && way === 'runway' ? `start.text.${runwayOf(app, first)}` : deck && way === 'parking' ? 'start.text.onDeck'
      : `start.text.${way}`)),
    ...hourFields(app, group, set),
  ];
}

/** What a start from the runway is on a ship: its catapults, or its deck when it has none. */
function runwayOf({ store }, { padUnitId }) {
  const ship = padUnitId === null ? null : groupOfUnit(store.state, padUnitId);
  if (ship?.category !== 'ship') return 'runway';
  const { type } = ship.units.find(({ id }) => id === padUnitId);
  return shipInfo(loadTables(), type)?.deck === 'catapult' ? 'catapult' : 'deck';
}

/** Seconds after the start of the mission; a flight that somebody brings later counts its hours from there. */
function hourFields(app, { route: [{ type, etaS }], players, lateActivation }, set) {
  if (lateActivation) return [note(t('start.hour.late'))];
  return [
    hourField(app, { label: t('start.hour'), name: 'start.hour', value: etaS, fromStart: true,
      onChange: startS => set({ start: type === 'turningPoint' ? 'air' : type, startS: startS ?? 0 }) }),
    etaS > 0 && note(players ? `⚠ ${t('start.hour.players', { hour: hourOf(app.store, etaS) })}` : t('start.hour.ai')),
  ];
}

/** The airfields that are not the enemy's, and for a helicopter the pads of its side, the closest first. */
function basesFor({ store }, flight) {
  const { side, category, route: [first] } = flight;
  const { airbases } = store.run('list_airbases', { limit: 1000 }), far = place => (place.x === undefined ? 0 : distance(place, first));
  const fields = airbases.filter(base => base.side === side || base.side === 'neutrals')
    .map(base => ({ ...baseOption(`base ${base.id}`, base.name), side: base.side,
      far: far(base) + (base.side === side ? 0 : FAR_AWAY_M) }));
  const pads = category !== 'helicopter' ? [] : groups(store.state)
    .filter(group => group.category === 'static' && group.side === side)
    .flatMap(group => group.units.filter(({ kind }) => kind === PAD).map(unit =>
      ({ value: `pad ${unit.id}`, label: groupTitle(group), side, pad: true, far: far(unit) })));
  const tables = loadTables(), { units: [{ type }] } = flight;
  const decks = groups(store.state).filter(group => group.category === 'ship' && group.side === side)
    .flatMap(group => group.units.filter(ship => deckTakes(tables, ship.type, category, type))
      .map(ship => ({ value: `pad ${ship.id}`, label: ship.name, side, pad: true, deck: true, far: far(ship) })));
  return [...fields, ...pads, ...decks].sort((a, b) => a.far - b.far);
}

const FAR_AWAY_M = 1e7;      // an airfield of the side comes before a neutral one, wherever it is

/** The stand of each aircraft: those that it fits on and that nobody has. The plan of the airfield shows them. */
function standFields(app, group, set) {
  const { units, route: [{ type, airbaseId }] } = group, answer = app.store.run('list_stands', { airbaseId, type: units[0].type });
  if (!answer.ok) return note(t('refusal.NO_TERRAIN_DATA'));
  const byName = new Intl.Collator('en', { numeric: true }).compare;
  const free = answer.stands.filter(({ takenBy }) => takenBy === null || takenBy === group.id).map(({ name }) => name);
  const names = [...new Set(free)].sort(byName), all = units.map(({ stand }) => stand);
  const open = (i, name) => openPlan(app, group, i, name), whole = planButton(app, group, airbaseName(app.store.state, airbaseId));
  if (units.length > names.length || all.includes(null)) return el('div', {}, note(t('start.stands.none')), whole);
  const field = app.store.terrain.airfields.find(({ id }) => id === airbaseId);
  // the others keep the very stand they are on, when two have one name
  const kept = standsOfFlight(app.store.terrain, group).map((stand, i) => (stand ? standRef(field, stand) : all[i]));
  const choose = (i, stand) => set({ start: type, airbaseId,
    stands: all.map((name, k) => (k === i ? stand : name === stand ? kept[i] : kept[k])) });
  return el('div', {}, el('div', { class: 'mg-two' }, ...units.map((unit, i) => el('div', { class: 'mg-standline' },
    select({ label: t('start.stand', { n: i + 1 }), search: true, name: `start.stand.${i}`, value: unit.stand,
      onChange: stand => choose(i, stand), options: [...new Set([unit.stand, ...names])].map(value => ({ value, label: value })) }),
    el('button', { type: 'button', class: 'mg-button', name: `start.plan.${i}`, 'aria-label': t('start.stand.plan.of', { n: i + 1 }),
      onclick: () => open(i, `start.plan.${i}`) }, t('start.stand.plan'))))), whole);
}

/** Opens the plan. Focus goes back to the button that did, which has been written again meanwhile. */
const openPlan = (app, group, i, name) => openStandPlan(app, group.id, i,
  () => document.querySelector(`.mg-panel [name="${name}"]`)?.focus());
const planButton = (app, group, base) => el('div', { class: 'mg-standopen' }, button({ label: planName(base), icon: 'map',
  name: 'start.plan', onClick: () => openPlan(app, group, 0, 'start.plan') }));

/** Where each aircraft is expected on its deck, and the plan that shows it. */
function deckFields(app, group) {
  const { route: [{ padUnitId }] } = group, ship = groupOfUnit(app.store.state, padUnitId).units.find(({ id }) => id === padUnitId);
  const ctx = { state: app.store.state, tables: loadTables() };
  const said = expectedOf(ctx, group)
    .map(({ place, isUnverified }, i) => t(place ? 'start.deck.place' : isUnverified ? 'start.deck.unverified' : 'start.deck.none',
      { n: i + 1, stand: place?.spot })).join(' · ');
  return el('div', {}, note(said), ...deckCautions(deckNotes(ctx, group)).map(text => note(text)), planButton(app, group, ship.name));
}

/** Where a base of the list stands: the lists are the bases of the side, the neutral ones, the pads and the decks, in this order. */
function kindOfBase(lists, value) {
  const at = lists.findIndex(({ options }) => options.some(one => one.value === value));
  return ['field', 'field', 'pad', 'deck'][at] ?? '';
}
