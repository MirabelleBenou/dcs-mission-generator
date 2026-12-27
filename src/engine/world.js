/** What the stages read. Nothing here changes during a draw; what a stage decides goes in the scene. */

import { reachOf, farthestM } from './bases.js';
import { canSuppress, countAircraft, cruiseKmh, threatBudget } from '../core/budget.js';
import { readFlights } from './flights.js';
import { FAMILY_OF } from './kinds.js';
import { SESSION } from '../core/limits.js';
import { paceKmh } from '../core/session.js';
import { readMission } from './mission.js';
import { resolverFor } from './templates.js';

/**
 * @typedef {object} World
 * @property {object} order what was asked, every field filled
 * @property {object} terrain
 * @property {object} tables
 * @property {object} state the mission without the last draw: the only one a stage may ask
 * @property {object} mission the same, read once: groups, airfields and their sides, threats, names
 * @property {'blue'|'red'} enemy the side that the players fight
 * @property {import('./force.js').Means} means what the enemy may field
 * @property {Players} players
 * @property {number} budget the points that the players can bear
 * @property {(point: object) => number} budgetAt what is left at a place, once the enemy groups already there are counted
 * @property {object} ground where a unit may stand; it fills up as groups are placed
 *
 * @typedef {object} Players
 * @property {object[]} flights
 * @property {object[]} refused the flights of the order that are not possible
 * @property {number} aircraft how many, or how many are expected
 * @property {'plane'|'helicopter'} category
 * @property {number} kmh the pace of the slowest: see `paceKmh`
 * @property {{ minM: number, maxM: number, mostM: number, longestM: number }} reach see `reachOf`
 * @property {number} startUpMin until the last of them is in the air
 * @property {boolean} canSuppress somebody can hunt a radar
 */

/**
 * @param {object} order a read order
 * @param {ReturnType<typeof import('./clean.js').clearLastDraw>} cleared
 * @param {{ terrain: object, tables: object }} context
 * @returns {Omit<World, 'ground'>}
 */
export function createWorld(order, cleared, { terrain, tables }) {
  const enemy = order.side === 'blue' ? 'red' : 'blue';
  const mission = readMission(cleared, terrain, tables, enemy);
  const owner = { year: Number(order.date.slice(0, 4)), side: enemy, country: mission.countryOf(enemy) };
  const { flights: read, refused } = readFlights(order, mission, tables);
  const flights = read.map((f) => ({ ...f, farthestM: farthestM(f, order.sessionMin) }));
  const budget = threatBudget(flights, order.players, order.difficulty, tables);
  const category = categoryOf(flights, order.players);
  const paces = flights.length ? flights : [{ category, cruiseKmh: cruiseKmh([], order.players, tables) }];
  return {
    order, terrain, tables, mission, enemy, budget,
    state: cleared.state,
    means: {
      ...owner, family: FAMILY_OF[enemy], period: order.period, difficulty: order.difficulty, tables, resolve: resolverFor(owner, tables),
    },
    players: {
      flights, refused, category, kmh: Math.min(...paces.map(paceKmh)),
      aircraft: countAircraft(flights, order.players),
      reach: reachOf(paces, order.sessionMin, category),
      startUpMin: Math.max(...paces.map((f) => SESSION[f.category].startUpMin)),
      canSuppress: order.genre === 'airDefence' && flights.length ? flights.some((f) => f.role === 'sead')
        : canSuppress(flights, order.players, tables),
    },
    budgetAt: (point) => Math.max(0, budget - mission.threatPointsAround(point)),
  };
}

function categoryOf(flights, players) {
  if (!flights.length) return players.kind || 'helicopter';
  return flights.some((f) => f.category === 'helicopter') ? 'helicopter' : 'plane';
}
