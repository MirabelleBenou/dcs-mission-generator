/**
 * What a flight can be parked on, as the window of the plan takes it: an airfield, or the deck of a ship that has a plan.
 * @typedef {{ title: string, input: Object, words: string, map: Object, isStill: (flight: Object) => boolean,
 *   seen: (ctx: Object, flight: Object, index: number) => import('./model.js').Seen[], take?: Function, beside?: Function,
 *   standsOf: (ctx: Object, flight: Object) => (string | null)[], plan: () => Promise<Object | null>,
 *   credit: (plan: Object | null) => string,
 *   more?: (ctx: Object, flight: Object) => string }} Place
 *   `input`: what `set_start` is told of it; `words`: `airfield` or `deck`, for the sentences; `map`: options of the picture; `isStill`: is
 *   the flight still there; `take`, `beside`: the stands to ask for, or null, left out where nothing is chosen; `standsOf`: the name of
 *   the stand of each aircraft; `more`: what else to say of who is there
 */
import { planOfDeck } from '../../core/deck-places.js';
import { t } from '../i18n.js';
import { airbaseName } from '../panels/equipment/words.js';
import { plansAddress } from '../rp.js';
import { loadTables } from '../../core/tables.js';
import { groupTitle } from '../titles.js';
import { planOf } from './chart.js';
import { deckNotes, expectedOf, placesSeen, shipUnder } from './deck.js';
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
    standsOf: (_, { units }) => units.map(({ stand }) => stand), plan: () => planOf(plansAddress(), store.state.theatre, airbaseId),
    credit: plan => t(plan ? 'standPlan.credit' : 'standPlan.none') };
}

/** What the sheet of a flight and the plan say beside the places: the numbers that the file holds for nothing, what was never tried. */
export function deckCautions(notes) {
  const unused = notes.unused.map(({ n, number }) => t('deckPlan.unused.one', { n, number })).join(', ');
  const never = notes.unseen.map(one => t(`deckPlan.unseen.${one}`)).join(', ');
  const unverified = notes.unverified.join(', ');
  return [unverified && t('deckPlan.unverified', { list: unverified }), unused && t('deckPlan.unused', { list: unused }),
    never && t('deckPlan.unseen', { list: never })].filter(Boolean);
}

function deckPlace(store, flight) {
  const { id: padId, name, type } = shipUnder(store.state, flight);
  const drawn = drawnDeck(planOfDeck(loadTables(), type));
  return { title: planName(name), words: 'deck', input: { padId },
    map: { top: t('deckPlan.bow'), nearM: AROUND_M, namesK: 0, opens: 'all', quiet: ['next'] },
    isStill: ({ route: [start] }) => start.padUnitId === padId,
    standsOf: (ctx, now) => expectedOf(ctx, now)
      .map(({ place }) => place?.spot ?? null),
    seen: placesSeen, plan: async () => drawn, credit: () => t('standPlan.credit'),
    more: (ctx, now) => {
      const notes = deckNotes(ctx, now);
      const spotsOf = spots => [...new Set(spots.map(spot => spot ?? t('deckPlan.unverified.short')))].join(', ');
      const others = notes.others.map(({ group, spots }) => `${groupTitle(group)} (${spotsOf(spots)})`).join(', ');
      return [others && t('deckPlan.others', { list: others }), ...deckCautions(notes)].filter(Boolean).join(' ');
    } };
}
