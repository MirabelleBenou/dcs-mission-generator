/**
 * « Transport », in the settings of a group of infantry: who takes it, and where. One touch on the map writes the whole of it: the orders
 * of a flight of the AI, or the sentence of the triggers for one of players. In those of a flight: whom it takes.
 */
import { carriageOf, carriedBy } from '../../core/carriage.js';
import { distance } from '../../core/geo.js';
import { closestLanding } from '../../core/landing.js';
import { runOperation } from '../../core/ops/registry.js';
import { Refusal } from '../../core/refusal.js';
import { loadTables } from '../../core/tables.js';
import { hasCabin, isInfantry, menFor, menRoom, squadSizes, wasSeenToCarry } from '../../core/transport.js';
import { ownerOf } from '../../core/triggers/ours.js';
import { startValues } from '../../core/triggers/recipes.js';
import { tooRecent } from '../../core/roles.js';
import { clock, groupById, groups } from '../../core/views.js';
import { countryFor } from '../countries.js';
import { el } from '../dom.js';
import { language, t } from '../i18n.js';
import { button, message, note, numberField, section, select } from '../kit.js';
import { refusalText } from '../refusals.js';
import { distanceText, wayText } from '../units.js';
import { anyTypeName, listText, number } from '../words.js';
import { pickOnMap } from './equipment/pick.js';
import { typeChoices } from './order_card.js';
import { act, sayWarnings } from './run.js';
import { openById, problems } from './triggers/sentence.js';
import { showPlaces, showSentence } from './triggers/on_map.js';
import { change, listed } from './triggers/write.js';
import { fullName, nameOf } from './triggers/words.js';

const NEW = { players: 'new players', ai: 'new ai' };
const SQUAD = 8, MOST_AIRCRAFT = 4, WHOLE = 99;
/**
 * What was chosen the last time stays for the next group. `who`: the id of a flight, or one of `NEW`; `menEach`: null as long as nobody
 * said it: a squad, or what the cabin takes.
 */
const chosen = { work: null, who: null, type: null, count: 1, menEach: null, manKg: null };

const isHelicopter = ({ category }) => category === 'helicopter';
const countText = ({ units: [{ type }, ...others] }) => `${others.length + 1}\u00a0×\u00a0${anyTypeName(type)}`;
/** The AI climbs aboard what has a cabin; the triggers do it for any helicopter. */
const isShut = flight => !flight.players && flight.units.some(({ type }) => hasCabin(loadTables(), type) === false);
const whoText = flight => t(`carry.flight.${flight.players ? 'players' : isShut(flight) ? 'noCabin' : 'ai'}`,
  { name: fullName(flight), what: countText(flight) });

/** @param {import('../app.js').App} app @param {import('../../core/views.js').GroupView} group  one on the ground */
export function carrySection(app, group) {
  const { state } = app.store, tables = loadTables();
  if (!isInfantry(tables, group) || ownerOf(state, tables, group.id)) return null;
  const carriage = carriageOf(state, tables, group.id);
  return section({ id: 'group.carry', title: t('carry.title'), open: Boolean(carriage),
    summary: carriage ? nameOf(state, { kind: 'group', id: carriage.flightId }) : t('carry.onFoot'),
    body: () => (carriage ? carried(app, group, carriage) : asking(app, group)) });
}

// ---- who, and where

function asking(app, group) {
  const { state } = app.store, flights = groups(state).filter(one => isHelicopter(one) && one.side === group.side);
  if (chosen.work !== app.work.id) Object.assign(chosen, { work: app.work.id, who: null });
  const able = flights.filter(flight => !isShut(flight));
  const isKnown = Object.values(NEW).includes(chosen.who) || able.some(({ id }) => id === chosen.who);
  if (!isKnown) chosen.who = (able.find(({ players }) => players) ?? able[0])?.id ?? NEW.players;
  const isNew = typeof chosen.who === 'string', again = changes => {
    Object.assign(chosen, changes);
    app.show(app.panel);
  };
  const there = flights.map(flight => ({ value: String(flight.id), label: whoText(flight), disabled: isShut(flight) })),
    fresh = Object.entries(NEW).map(([who, value]) => ({ value, label: t(`carry.new.${who}`) }));
  const who = select({ label: t('carry.who'), name: 'carry.who', value: String(chosen.who),
    options: [...(there.length ? [{ group: t('carry.there'), options: there }] : []), { group: t('carry.new'), options: fresh }],
    onChange: value => again({ who: Object.values(NEW).includes(value) ? value : Number(value) }) });
  const type = isNew ? typeOf(app, group) : groupById(state, chosen.who).units[0].type;
  const isAi = isNew ? chosen.who === NEW.ai : !groupById(state, chosen.who).players;
  const menEach = eachOf(type, isAi), count = group.units.length, squads = squadSizes(count, menEach);
  // a flight that takes others already has a weight for each man, and a place to go
  const [others] = isNew ? [] : carriedBy(state, loadTables(), chosen.who).filter(({ to }) => to), manKg = manKgOf(app, others);
  return [
    who,
    isNew && newFlight(app, group, again),
    el('div', { class: 'mg-two' },
      numberField({ label: t('carry.menEach'), name: 'carry.menEach', value: menEach, min: 1, max: isAi ? roomOf(type) : WHOLE,
        onChange: men => again({ menEach: men }) }),
      numberField({ label: t('carry.manKg'), name: 'carry.manKg', unit: 'kg', value: manKg, min: 50, max: 200, step: 5,
        onChange: value => again({ manKg: value }) })),
    note(t(squads.length > 1 ? 'carry.squads' : 'carry.oneSquad', { men: count, squads: squads.length, kg: number(squads[0] * manKg) })),
    cabinNote(type, isAi),
    others && el('p', {}, saidOf(state, others)),
    others && button({ label: t('carry.withOthers'), icon: 'target', primary: true, name: 'carry.withOthers',
      onClick: () => sayRefused(take(app, group)) }),
    button({ label: t(others ? 'carry.pick.elsewhere' : 'carry.pick'), icon: 'map', primary: !others, name: 'carry.pick',
      onClick: () => pickDrop(app, taking(app, group)) }),
  ].filter(Boolean);
}

/** What was chosen, or what the sentence of the flight says already, or the usual weight. */
const manKgOf = (app, others) => chosen.manKg ?? sentenceOf(app, others)?.values.manKg ?? loadTables().transports.manKg;
const sentenceOf = (app, carriage) => (carriage?.how === 'sentence'
  ? listed(app).sentences.find(({ id }) => id === carriage.sentenceId) : undefined);
const sayRefused = why => why && message(why, { kind: 'error' });
const roomOf = type => menRoom(loadTables(), type) || WHOLE;
/** How many men go in each aircraft: what was said, and for the AI no more than its cabin takes. */
const eachOf = (type, isAi) => (isAi || chosen.menEach === null ? menFor(loadTables(), type, chosen.menEach ?? SQUAD) : chosen.menEach);

/** What DCS says of the cabin of this type, as far as it counts for who flies it. */
function cabinNote(type, isAi) {
  const tables = loadTables(), cabin = hasCabin(tables, type), n = menRoom(tables, type), name = anyTypeName(type);
  if (cabin) return n !== null && note(t('carry.room', { type: name, n }));
  if (isAi) return note(t('task.cabin.unknown'));
  return cabin === false && note(t('carry.noCabin.players', { type: name }));
}

const isFlown = type => loadTables().aircraft.types[type]?.helicopter;
/** The type that was chosen, or the first transport that the country of the men has. */
function typeOf({ store: { state } }, group) {
  const { types } = loadTables().aircraft, all = chosen.who === NEW.ai, isOffered = type => isFlown(type)
    && (all ? hasCabin(loadTables(), type) !== false : types[type].task);
  if (chosen.type && isOffered(chosen.type)) return chosen.type;
  const year = Number(clock(state).date.slice(0, 4)), tables = loadTables(), isLate = type => Boolean(tooRecent(type, year, tables));
  // of that year first, and among them those that were seen to do it
  const wanted = Object.keys(types).filter(type => isOffered(type) && types[type].task === 'Transport')
    .sort((a, b) => isLate(a) - isLate(b) || wasSeenToCarry(tables, b) - wasSeenToCarry(tables, a));
  return wanted.find(type => countryOfType(state, group, type) === group.country) ?? wanted.find(type => countryOfType(state, group, type))
    ?? wanted[0];
}

const countryOfType = (state, { side }, type) => countryFor(state, loadTables(), { side, category: 'helicopter', types: [type] });

/** The helicopters that a new flight can have; for the AI, those without a cabin are greyed, under the reason. */
function typesFor(isAi) {
  const isShutType = type => isAi && hasCabin(loadTables(), type) === false;
  const shut = Object.keys(loadTables().aircraft.types).filter(type => isFlown(type) && isShutType(type))
    .map(type => ({ value: type, label: anyTypeName(type), disabled: true })).sort((a, b) => a.label.localeCompare(b.label));
  return [...typeChoices(type => isFlown(type) && !isShutType(type), { all: isAi }),
    ...(shut.length ? [{ group: t('carry.type.noCabin'), options: shut }] : [])];
}

const newFlight = (app, group, again) => el('div', { class: 'mg-two' },
  select({ label: t('flight.type'), name: 'carry.type', search: true, value: typeOf(app, group),
    options: typesFor(chosen.who === NEW.ai), onChange: type => again({ type }) }),
  numberField({ label: t('flight.count'), name: 'carry.count', value: chosen.count, min: 1, max: MOST_AIRCRAFT,
    onChange: count => again({ count }) }));

/**
 * The finger shows where they get off; where an aircraft cannot land, the closest place where it can is proposed.
 * @param {{ write: (to: Object) => string, op: string, inputAt: (to: Object) => Object }} what  `write` returns the reason of a refusal,
 *   or ''; `op` and `inputAt`: the same, to try a place without writing anything
 */
const pickDrop = (app, { write, op, inputAt }) => pickOnMap(app, { text: t('carry.where'), onTouch: ({ point }) => {
  const to = { x: Math.round(point.x), y: Math.round(point.y) }, why = write(to);
  if (!why) return '';
  const { store: { state, terrain } } = app, ctx = { state, terrain, tables: loadTables() };
  const refusalAt = place => {
    try {
      runOperation(ctx, op, inputAt(place));
      return null;
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      return error.code;
    }
  };
  const place = refusalAt(to) === 'BAD_GROUND' ? closestLanding(ctx, state, to, spot => !refusalAt(spot)) : null;
  return place ? { text: `${why} ${t('ensemble.elsewhere.shown', { way: wayText(to, place) })}`,
    action: { label: t('ensemble.elsewhere.do'), run: () => write(place) } } : why;
} });

/** What the chosen flight is asked to do; without `to`, it goes where it takes others already. Null when no country has the aircraft. */
function inputFor(app, group, to) {
  const { state } = app.store, isNew = typeof chosen.who === 'string', type = isNew && typeOf(app, group);
  const country = isNew && countryOfType(state, group, type);
  if (isNew && !country) return null;
  const flight = isNew ? { flight: { type, count: chosen.count, player: chosen.who === NEW.players, country } } : { flightId: chosen.who };
  return { groupIds: [group.id], ...flight, ...(to && { to }), ...(chosen.menEach !== null && { menEach: chosen.menEach }),
    ...(chosen.manKg !== null && { manKg: chosen.manKg }) };
}

/** Writes it all in one step. @returns {string} the reason of a refusal, or '' */
function take(app, group, to) {
  const input = inputFor(app, group, to);
  return input ? carry(app, input) : t('tool.noCountry', { side: t(`side.${group.side}`) });
}
const taking = (app, group) => ({ write: to => take(app, group, to), op: 'carry_troops', inputAt: to => inputFor(app, group, to) });

function carry(app, input) {
  const result = app.store.run('carry_troops', { ...input, language: language() }, 'op.carry');
  if (!result.ok) return refusalText(result.error);
  sayWarnings(result.warnings.filter(({ code }) => code === 'MORE_SQUADS_THAN_AIRCRAFT'));
  return '';
}

// ---- who takes them now

/** « FLT-01 emmène HOM-1 et HOM-2 à 24 km. » */
function saidOf(state, { flightId, troops, from, to }) {
  const name = id => nameOf(state, { kind: 'group', id });
  return t(to ? 'carry.said' : 'carry.said.nowhere', { flight: name(flightId), troops: listText(troops.map(name)),
    distance: to && from ? distanceText(distance(from, to)) : '' });
}

function carried(app, group, carriage) {
  const { state } = app.store, { sentenceId, flightId, troops } = carriage, flight = groupById(state, flightId);
  const sentence = sentenceOf(app, carriage);
  const again = to => ({ groupIds: troops, flightId, to, menEach: WHOLE });
  const elsewhere = sentence ? { write: to => change(app, sentence, 'to', to), op: 'set_trigger',
    inputAt: to => ({ sentenceId, values: { to } }) } : { write: to => carry(app, again(to)), op: 'carry_troops', inputAt: again };
  const trips = Math.ceil(troops.length / flight.units.length);
  return [
    el('p', {}, saidOf(state, carriage)),
    trips > 1 && note(t(sentence ? 'carry.trips' : 'carry.trips.ai', { squads: troops.length, n: flight.units.length })),
    sentence ? note(t('carry.unseen')) : note(byAiText(flight.units[0].type)),
    sentence && problems(app, sentence),
    el('div', { class: 'mg-row' },
      routeButton(app, flight),
      sentence && button({ label: t('carry.open'), icon: 'triggers', name: 'carry.open', onClick: () => openById(app, sentenceId) }),
      button({ label: t('triggers.show'), icon: 'map', name: 'carry.show', onClick: () => (sentence ? showSentence(app, sentence)
        : showPlaces(app, [carriage.from, carriage.to].filter(Boolean))) }),
      button({ label: t('carry.elsewhere'), icon: 'target', name: 'carry.elsewhere', onClick: () => pickDrop(app, elsewhere) }),
      button({ label: t('carry.leave'), icon: 'trash', name: 'carry.leave',
        onClick: () => act(app, 'leave_troops', { groupIds: [group.id] }, 'op.leave') })),
  ].filter(Boolean);
}

/** What a flight of the AI does, and whether somebody saw it do so. */
function byAiText(type) {
  const tables = loadTables(), cabin = hasCabin(tables, type);
  if (!cabin) return cabin === null ? t('task.cabin.unknown') : t('refusal.NO_CABIN', { type: anyTypeName(type) });
  return t(wasSeenToCarry(tables, type) ? 'carry.byAi' : 'carry.byAi.untried');
}

/** For players whose flight has no route: the two points that it needs, in one step. */
function routeButton(app, flight) {
  const { state } = app.store, one = carriedBy(state, loadTables(), flight.id).find(({ from, to }) => from && to);
  if (!one || !flight.players || flight.route.length > 1) return null;
  const words = { ...startValues(loadTables(), 'troopsCarried', language()), ...sentenceOf(app, one)?.values };
  const points = [[one.from, words.fromMark], [one.to, words.toMark]].map(([pos, name], afterIndex) => ({ op: 'add_waypoint',
    input: { groupId: flight.id, afterIndex, point: { pos: { x: pos.x, y: pos.y }, name: name.toUpperCase() } } }));
  return button({ label: t('carry.route'), icon: 'flight', primary: true, name: 'carry.route',
    onClick: () => act(app, 'apply_batch', { label: 'op.carryRoute', operations: points }, 'op.carryRoute') });
}

/** Whom a flight takes, each with the way to it; nothing when it takes nobody. */
export function carriedSection(app, flight) {
  if (!isHelicopter(flight)) return null;
  const { state } = app.store, all = carriedBy(state, loadTables(), flight.id);
  if (!all.length) return null;
  const names = all.flatMap(({ troops }) => troops).map(id => nameOf(state, { kind: 'group', id }));
  return section({ id: 'flight.carry', title: t('carry.title'), summary: t('carry.takes', { troops: listText(names) }), body: () =>
    [...all.flatMap(one => [el('p', {}, saidOf(state, one)), sentenceOf(app, one) && problems(app, sentenceOf(app, one)),
      el('div', { class: 'mg-row' }, ...one.troops.map(id =>
        button({ label: nameOf(state, { kind: 'group', id }), icon: 'target', name: `carry.group.${id}`,
          onClick: () => app.session.selection.set({ kind: 'group', id }) })))]), routeButton(app, flight)].filter(Boolean) });
}
