/** The flights of an order, as somebody says them: « F-16 », « helicopters », « from Hama », « covers the first one ». No DOM. */
import { isFlyable } from '../../core/fitness.js';
import { CARRIES, TEAM_ROLES } from '../../core/roles.js';
import { Refusal } from '../../core/refusal.js';
import { fields } from '../../core/ops/define.js';
import { t } from '../i18n.js';
import { readName } from '../names.js';
import { flightsThere, settingOf } from '../panels/asked.js';
import { SUPPORTS } from '../panels/cards.js';
import { castOfSort, isOfSide } from '../panels/cast.js';
import { rank } from '../search.js';
import { anyTypeName } from '../words.js';

const SORTS = ['helicopter', 'plane'];

export const flightSchema = ({ flotillas }) => fields({
  'aircraft?': { type: 'string', minLength: 1 },
  'count?': { type: 'integer', minimum: 1, maximum: 4 },
  'crew?': { enum: ['players', 'ai'] },
  'role?': { enum: TEAM_ROLES },
  'from?': { type: 'string', minLength: 1 },
  'ship?': { enum: flotillas.templates.map(({ id }) => id) },
  'serves?': { type: 'integer', minimum: 0 },
});

/**
 * The flights of the form. `serves`: the place in the list of the one that it covers, escorts, or opens the way for: that is for the AI.
 * @returns {{ cards: object[], told: { key: string, params: object }[] }}  `told`: what becomes of a flight otherwise than it was asked
 */
export function cardsOf(flights, { state, form, env }) {
  const told = [];
  const cards = flights.map((flight, index) => {
    const { aircraft, count = 2, crew, role, from, ship, serves } = flight, isServing = serves !== undefined, served = flights[serves];
    const isLed = served && (served.serves === undefined || served.crew === 'players');
    if (isServing && (serves === index || !isLed || !SUPPORTS.includes(role)))
      throw new Refusal('BAD_VALUE', {
        field: `flights[${index}].serves`, why: 'role cap, sead or escort, for another flight of the list' });
    // who serves another one is of the AI; players who were asked for stay players, and fly for themselves
    const isOfPlayers = crew === 'players' || (crew !== 'ai' && !isServing), isBound = isServing && !isOfPlayers;
    const { type, isCast } = aircraftFor(aircraft, role, !isOfPlayers, { ...settingOf(state, form), seed: `${form.seed} ${index}` }, env);
    if (isServing && crew === undefined) told.push({ key: 'assistant.crew.ai', params: { n: index + 1 } });
    if (isServing && !isBound) told.push({ key: 'assistant.crew.alone', params: { n: index + 1 } });
    return { type, count, airfieldId: from === undefined ? null : airfieldNamed(from, env).id,
      ...(isCast && { cast: true }), ...(role && { role }), ...(!isOfPlayers && { crew: 'ai' }), ...(isBound && { for: serves }),
      ...(ship && { ship: { template: ship } }) };
  });
  return { cards, told };
}

/**
 * The flights of the last order for another year or another side: who was cast is cast again, in the same sort of aircraft.
 * @param {object[]} cards @param {{ side: string, year: number }} was
 * @param {import('../panels/cast.js').Setting} now @param {object} tables
 */
export function ofTheirTime(cards, was, now, tables) {
  if (was.side === now.side && was.year === now.year) return cards;
  const sortOf = (type) => (tables.aircraft.types[type]?.helicopter ? 'helicopter' : 'plane');
  return cards.map((card, i) => (card.cast && card.type
    ? { ...card, type: castOfSort(sortOf(card.type), card.role, { ...now, seed: `${now.seed} ${i}` }, tables) } : card));
}

/** « 2 × F-15C ». */
export const cardText = ({ count, type }) => (type ? `${count} × ${anyTypeName(type)}` : String(count));

/** The flights of an order that are not in the mission: each with its place in the list, from 0. Flights of the user need no order. */
export const notPlaced = (state, { side, flights }) => (flightsThere(state, side).length ? []
  : flights.flatMap((card, index) => (card.placed === undefined ? [{ index, card }] : [])));
export const notPlacedText = ({ index, card }) => t('assistant.notPlaced', { n: index + 1, flight: cardText(card) });

/** « Mi-24 », « F-16C_50 », « helicopter », or nothing: left to the draw. Refused: TYPE_NOT_FOUND, with those that look like it. */
function aircraftFor(wanted, role, isAi, setting, env) {
  const sort = SORTS.find((one) => wanted?.toLowerCase().replace(/s$/, '') === one);
  if (!wanted && !isAi) return { type: null };
  if (wanted && !sort) return { type: aircraftNamed(wanted, { year: setting.year, side: setting.side, isAi }, env) };
  const type = castOfSort(sort ?? (role === CARRIES ? 'helicopter' : 'plane'), role, setting, env.tables);
  if (type) return { type, isCast: true };
  throw new Refusal('NOBODY_HAS_ONE', { aircraft: wanted ?? 'plane', side: setting.side, year: setting.year });
}

/**
 * The type that a name means: one that somebody can fly comes first, for it is the one that is meant; then those that the side flew, those
 * that flew that year, and of these the last one.
 */
export function aircraftNamed(wanted, { year, side, isAi = false }, { tables, language }) {
  const { types } = tables.aircraft, canFly = (type) => isFlyable(tables, types[type].helicopter ? 'helicopter' : 'plane', type);
  const all = Object.keys(types).filter((type) => isAi || types[type].task);
  if (all.includes(wanted)) return wanted;
  const ranks = rank(wanted, all.map((type) => `${readName(types[type]) ?? ''} ${type}`), language);
  const found = all.map((type, i) => ({ type, rank: ranks[i], isFlown: canFly(type) })).filter((one) => one.rank < Infinity)
    .sort((a, b) => b.isFlown - a.isFlown || a.rank - b.rank);
  if (!found.length) throw new Refusal('TYPE_NOT_FOUND', { aircraft: wanted, canBeFlown: isAi ? undefined : all });
  const best = found.filter((one) => one.rank === found[0].rank && one.isFlown === found[0].isFlown).map(({ type }) => type);
  const since = (type) => tables.serviceYears.aircraft[type]?.[1] ?? 0,
    usual = (type) => isOfSide(type, side), flew = (type) => since(type) <= year;
  const some = [usual, flew].reduce((list, test) => (list.some(test) ? list.filter(test) : list), best);
  return some.sort((a, b) => since(b) - since(a))[0];
}

function airfieldNamed(name, { terrain, language }) {
  const all = terrain.airfields, ranks = rank(name, all.map((one) => one.name), language), best = Math.min(...ranks);
  if (best === Infinity) throw new Refusal('PLACE_NOT_FOUND', { place: name, kind: 'airfield' });
  return all[ranks.indexOf(best)];
}
