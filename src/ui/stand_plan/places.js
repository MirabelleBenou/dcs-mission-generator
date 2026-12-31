/**
 * What a flight can be parked on, as the window of the plan takes it: an airfield, or the deck of a ship that has a plan.
 * @typedef {{ title: string, input: Object, words: string, map: Object, isStill: (flight: Object) => boolean,
 *   seen: (ctx: Object, flight: Object, index: number) => import('./model.js').Seen[], take: Function, beside: Function,
 *   nameOf: (stand: string) => string, plan: () => Promise<Object | null>, credit: (plan: Object | null) => string,
 *   more?: (ctx: Object, flight: Object) => string }} Place
 *   `input`: what `set_start` is told of it; `words`: `airfield` or `deck`, for the sentences; `map`: options of the picture; `isStill`: is
 *   the flight still there; `take`, `beside`: the stands to ask for, or null; `more`: what else to say of who is there
 */
import { planOfDeck } from '../../core/deck-places.js';
import { t } from '../i18n.js';
import { airbaseName } from '../panels/equipment/words.js';
import { plansAddress } from '../rp.js';
import { loadTables } from '../../core/tables.js';
import { groupTitle } from '../titles.js';
import { planOf } from './chart.js';
import { numbersBeside, numbersToTake, placesSeen, shipUnder, withoutNumber } from './deck.js';
import { drawnDeck } from './deck_chart.js';
import { standsBeside, standsSeen, standsToTake } from './model.js';

const AROUND_M = 70; // of the place of an aircraft, on a deck

/** « Plan de Rayak », « Plan d’Akrotiri ». @param {string} base */
export const planName = base => t(/^[AEIOUÀÂÉÈÊÎÔÛ]/i.test(base) ? 'standPlan.ofVowel' : 'standPlan.of', { base });

/** Is there a plan of the ship that this flight starts from? */
export const hasDeckPlan = (state, flight) => {
  const ship = shipUnder(state, flight);
  return Boolean(ship && planOfDeck(loadTables(), ship.type));
};

/** @param {import('../../core/store.js').Store} store @param {import('../../core/views.js').GroupView} flight @returns {Place} */
export const placeOf = (store, flight) => (flight.route[0].airbaseId === null ? deckPlace(store, flight) : fieldPlace(store, flight));

function fieldPlace(store, { route: [{ airbaseId }] }) {
  return { title: planName(airbaseName(store.state, airbaseId)), words: 'airfield', input: { airbaseId }, map: {},
    isStill: ({ route: [start] }) => start.airbaseId === airbaseId, seen: standsSeen, take: standsToTake, beside: standsBeside,
    nameOf: stand => stand, plan: () => planOf(plansAddress(), store.state.theatre, airbaseId),
    credit: plan => t(plan ? 'standPlan.credit' : 'standPlan.none') };
}

const nameOf = number => t('deckPlan.number', { n: number });
/** The two sorts have numbers of their own: that of the other one says whose it is. */
const nameOnDeck = ({ name, number, sort }, category) => (number === null ? name : sort === category ? nameOf(number)
  : t(`deckPlan.number.${sort}`, { n: number }));

function deckPlace(store, flight) {
  const { category } = flight, { id: padId, name, type } = shipUnder(store.state, flight);
  const drawn = drawnDeck(planOfDeck(loadTables(), type));
  return { title: planName(name), words: 'deck', input: { padId },
    map: { top: t('deckPlan.bow'), nearM: AROUND_M, namesK: 0, opens: 'all', quiet: ['next'] },
    isStill: ({ route: [start] }) => start.padUnitId === padId, take: numbersToTake, beside: numbersBeside, nameOf,
    seen: (...asked) => placesSeen(...asked).map(({ stand, ...seen }) => ({ ...seen, stand: { ...stand,
      name: nameOnDeck(stand, category) } })),
    plan: async () => drawn, credit: () => t('standPlan.credit'),
    more: (ctx, now) => {
      const without = withoutNumber(ctx, now).map(({ group, count }) => `${groupTitle(group)} (${count})`);
      return without.length ? t('deckPlan.without', { list: without.join(', ') }) : '';
    } };
}
