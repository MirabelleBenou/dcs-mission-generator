/** What the stages read. Nothing here changes during a draw; what a stage decides goes in the scene. */

import { NEAREST_BASE_M, farthestM, reachOf } from './bases.js';
import { canSuppress, countAircraft, cruiseKmh, threatBudget } from '../core/budget.js';
import { readFlights } from './flights.js';
import { withLine } from './front.js';
import { FAMILY_OF } from './kinds.js';
import { withLift } from './lift.js';
import { lineOf } from './line.js';
import { longestWayM, paceKmh, startUpMinOf } from '../core/session.js';
import { soonestTogetherMin } from './hours.js';
import { readMission } from './mission.js';
import { readTeam, strikesGround } from './team.js';
import { resolverFor } from './templates.js';

/** How much further than the nearest base a mission must be able to go, to have a choice of places. */
const ROOM = 1.3;

/**
 * @typedef {object} World
 * @property {object} order what was asked, every field filled
 * @property {object} terrain
 * @property {object} tables
 * @property {object} state the mission without the last draw: the only one a stage may ask
 * @property {object} mission the same, read once: groups, airfields and their sides, threats, names
 * @property {ReturnType<typeof import('./line.js').lineOf>} line what parts the two sides, on a map that has it, or null
 * @property {'blue'|'red'} enemy the side that the players fight
 * @property {import('./force.js').Means} means what the enemy may field
 * @property {Players} players
 * @property {number} budget the points that the players can bear
 * @property {(point: object) => number} budgetAt what is left at a place, once the enemy groups already there are counted
 * @property {object} ground where a unit may stand; it fills up as groups are placed
 *
 * @typedef {object} Players
 * @property {object[]} flights those that go over the objective together: all of them, unless they work together each in his part
 * @property {object[]} others the rest of a team: see `team.js`
 * @property {boolean} isTeam
 * @property {object[]} refused the flights of the order that are not possible, and the parts that cannot be
 * @property {number} aircraft how many the enemy meets from the ground, or how many are expected
 * @property {boolean} huntsOnly somebody hunts radars and does nothing else
 * @property {'plane'|'helicopter'} category
 * @property {number} kmh the pace of the slowest: see `paceKmh`
 * @property {{ minM: number, maxM: number, mostM: number, longestM: number }} reach see `reachOf`
 * @property {number} startUpMin until the last of them is in the air, as long as nobody knows from where
 * @property {(base: object) => number} leavingFrom the same, from a base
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
  const line = lineOf(tables.theatres.theatres[cleared.state.theatre], terrain);
  const mission = withLine(readMission(cleared, terrain, tables, enemy), line);
  const owner = { year: Number(order.date.slice(0, 4)), side: enemy, country: mission.countryOf(enemy) };
  const { flights: read, refused } = readFlights(order, mission, tables);
  const team = readTeam(order, read, tables);
  // whoever is loaded too heavily to take a squad stays out of it, and that is said
  const isCarrying = order.genre === 'transport', mayLead = team.flights.filter((f) => f.part === 'main');
  const lifted = isCarrying ? withLift({ tables, state: cleared.state }, mayLead, order) : [];
  const leaders = isCarrying ? lifted.filter((f) => f.lift) : mayLead;
  const tooLoaded = lifted.filter((f) => !leaders.includes(f));
  // when nobody goes over the objective, the first one decides where the mission is
  const first = leaders.length ? leaders : isCarrying ? [] : team.flights.slice(0, 1);
  const soonestMin = team.isTeam ? soonestTogetherMin(order.sessionMin) : 0;
  const waitsUntilMin = isRoomLeft(first, order.sessionMin, soonestMin) ? soonestMin : 0;
  const flights = first.map((f) => {
    // who only starts at the hour that somebody gave him has less time, unless that leaves no place at all
    const leftMin = order.sessionMin - (f.opensS ?? 0) / 60;
    const longestM = longestWayM(f, isRoomLeft([f], leftMin, waitsUntilMin) ? leftMin : order.sessionMin, waitsUntilMin);
    return { ...f, longestM, farthestM: farthestM(longestM) };
  });
  // who keeps the sky does not bring more tanks: he brings fighters
  const strikers = team.flights.filter(strikesGround);
  const budget = threatBudget(strikers.length ? strikers : flights, order.players, order.difficulty, tables);
  const category = categoryOf(flights, order.players);
  const opensMin = Math.max(0, ...flights.map((f) => (f.opensS ?? 0) / 60));
  const leftMin = isRoomLeft(first, order.sessionMin - opensMin, waitsUntilMin) ? order.sessionMin - opensMin : order.sessionMin;
  const paces = flights.length ? flights : [{ category, cruiseKmh: cruiseKmh([], order.players, tables) }];
  return {
    order, terrain, tables, mission, line, enemy, budget,
    state: cleared.state,
    means: {
      ...owner, family: FAMILY_OF[enemy], period: order.period, difficulty: order.difficulty, tables, resolve: resolverFor(owner, tables),
    },
    players: {
      flights, category, kmh: Math.min(...paces.map(paceKmh)), isTeam: team.isTeam,
      others: team.flights.filter((f) => !(isCarrying ? mayLead : first).includes(f)),
      refused: [...refused, ...team.refused,
        ...tooLoaded.map(({ type }) => ({ role: 'flight', code: 'TOO_LOADED_FOR_MEN', params: { type } }))],
      aircraft: countAircraft(strikers.length ? strikers : flights, order.players),
      huntsOnly: team.flights.some((f) => f.part === 'sead'),
      reach: withinFleet(order, reachOf(paces, leftMin, category, waitsUntilMin)),
      startUpMin: leaveMin(paces, null), leavingFrom: ({ airfield = null }) => leaveMin(paces, airfield),
      canSuppress: (team.isTeam || order.genre === 'airDefence') && flights.length ? team.flights.some((f) => f.role === 'sead')
        : canSuppress(flights, order.players, tables),
    },
    budgetAt: (point) => Math.max(0, budget - mission.threatPointsAround(point)),
  };
}

const leaveMin = (paces, airfield) => Math.max(...paces.map((f) => startUpMinOf(f, airfield) + (f.opensS ?? 0) / 60));

/** From a ship of the draw, the objective is no further than the ship was placed for. */
const withinFleet = ({ fleet }, reach) => (fleet ? { ...reach, minM: Math.max(reach.minM, fleet.reachM[0]),
  maxM: Math.min(reach.maxM, fleet.reachM[1]) } : reach);

/** Those who come last wait for the others: the objective is close enough for them to be back in time, unless no place would be left. */
const isRoomLeft = (flights, sessionMin, soonestMin) => flights.every((f) => (
  farthestM(longestWayM(f, sessionMin, soonestMin)) > ROOM * NEAREST_BASE_M[f.category]));

function categoryOf(flights, players) {
  if (!flights.length) return players.kind || 'helicopter';
  return flights.some((f) => f.category === 'helicopter') ? 'helicopter' : 'plane';
}
