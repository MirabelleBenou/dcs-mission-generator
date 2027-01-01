/** What a mission is for. The five genres go through the same stages; here is what each one asks of them. */

import { OBJECTIVE_KINDS } from './kinds.js';

/**
 * @typedef {object} Genre
 * @property {string[]} kinds what it may be about
 * @property {string[]} roles what a flight is for, as `add_flight` takes it: the first that it has weapons for that year
 * @property {Defends} defends
 * @property {boolean} [keepsHours] the flights have an hour to be over the objective
 * @property {string} success the code of what makes the mission a success
 *
 * @typedef {object} Defends what the enemy may field besides the objective
 * @property {boolean} [close] a guard on foot, even around a site of missiles; never one when it is false
 * @property {boolean} [medium] false: no battery of medium range
 * @property {boolean} [convoy] false: no convoy on its way to the objective
 * @property {boolean} [decoy] when it is hard, a second column that is not the one to stop
 * @property {boolean} [covered] when it is hard, another system covers the objective before the fill
 * @property {boolean} [askedFirst] what the players ticked, fighters and patrols, has its share of the budget before all this
 * @property {boolean} [guns] the guns are part of the site: when there are none, it is said
 * @property {boolean} [second] false: no second objective, however many they are
 */

/** @type {Record<string, Genre>} */
export const GENRES = {
  strike: { kinds: OBJECTIVE_KINDS, roles: ['strike'], defends: {}, success: 'DESTROY_OBJECTIVE' },
  support: {
    kinds: ['armour', 'mechanised'], roles: ['cas'], keepsHours: true, success: 'FRIENDS_HOLD',
    defends: { close: false, medium: false },
  },
  interdiction: {
    // the weapons of close support: those that go against vehicles
    kinds: ['convoy', 'mechanised', 'armour'], roles: ['cas'], keepsHours: true, success: 'STOP_BEFORE',
    defends: { close: false, convoy: false, decoy: true },
  },
  airDefence: {
    kinds: ['samSite', 'earlyWarning'], roles: ['sead', 'strike'], keepsHours: true, success: 'SILENCE_SITE',
    defends: { close: true, covered: true, guns: true, askedFirst: true },
  },
  transport: {
    // the men are ours, and the place too: the enemy is beside the way
    kinds: ['troops'], roles: ['transport'], keepsHours: true, success: 'DELIVER',
    defends: { close: false, medium: false, convoy: false, second: false },
  },
};

/** The genres that have a place on a map: among the jungle of some islands, two forces never see each other on open ground. */
export const genresOn = (theatre, { theatres }) =>
  Object.keys(GENRES).filter((genre) => !theatres.theatres[theatre]?.without?.includes(genre));
