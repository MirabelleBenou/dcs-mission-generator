/** Where the players fly from, and how far they can go. */

import { distance } from '../core/geo.js';
import { standsFor } from '../core/stands.js';
import { BASE_MARGIN_M } from '../core/limits.js';
import { circleOf, covers } from '../core/threats.js';

const REACH_SHARE = 0.3;
const REACH_MAX_M = { helicopter: 120000, plane: 200000 };
const NEAREST_SHARE = 0.5;
const NEAREST_MAX_M = { helicopter: 45000, plane: 80000 };
const BASES_TO_TRY = 12;
const BASES_NEAR_A_PLACE = 3;
const COVERED_WITHIN_M = 40000;
const NEIGHBOUR_M = 60000;

/** Nearest and farthest objective, from the cruise speed and the time they have. */
export function reachOf(cruiseKmh, sessionMin, category) {
  const maxM = Math.min(cruiseKmh * 1000 * sessionMin / 60 * REACH_SHARE, REACH_MAX_M[category]);
  return { minM: Math.min(maxM * NEAREST_SHARE, NEAREST_MAX_M[category]), maxM };
}

/** Has this airfield room for all these flights at once, whichever stands the first ones take? */
export function hasRoom(world, airfield, flights) {
  let taken = 0;
  return flights.every((f) => {
    const free = standsFor(world, airfield.id, f.category, f.type).filter((s) => s.takenBy === null).length;
    taken += f.count;
    return free >= taken;
  });
}

const isAttacked = (airfield, objective) => Boolean(objective && objective.airfield) && objective.airfield.id === airfield.id;

/**
 * The bases to try, likeliest first: the one of the flights when they have one, otherwise the friendly airfields that have room for all of
 * them, or for the first one when there is none: the others then go to the next airfields.
 * @param {object} [given] an objective that is already chosen
 * @returns {{ x: number, y: number, airfield: object|null }[]}
 */
export function candidateBases(world, random, given) {
  const { mission, order, terrain } = world;
  const { flights, reach } = world.players;
  const placed = flights.find((f) => f.base);
  if (placed) return [placed.base];
  const target = given || order.objective.near;
  const isSafe = (a) => !mission.threats.some((t) => t.rangeM > 0 && covers(circleOf(t), a, BASE_MARGIN_M));
  const score = (a) => {
    // the objective of the last draw is still there: so is the base it was flown from
    if (order.objective.isKept && a.id === mission.last.baseId) return -1;
    if (target) return Math.max(0, reach.minM - distance(a, target), distance(a, target) - reach.maxM) / 1000 + random() * 20;
    return random() - (isCovered(terrain, a) ? 1 : 0);
  };
  const ranked = mission.airfields.filter((a) => a.runways.length && isOpenTo(order.side, a) && !isAttacked(a, given) && isSafe(a))
    .map((airfield) => ({ airfield, score: score(airfield) }))
    .sort((a, b) => ownFirst(a.airfield, b.airfield) || a.score - b.score);
  const usableBy = (guests) => {
    const usable = [];
    for (const { airfield } of ranked) {
      if (usable.length && ownFirst(usable[0].airfield, airfield)) break;
      if (hasRoom(world, airfield, guests)) usable.push(asBase(airfield));
      if (usable.length === (target ? BASES_NEAR_A_PLACE : BASES_TO_TRY)) break;
    }
    return usable;
  };
  const forAll = usableBy(flights);
  return forAll.length || flights.length < 2 ? forAll : usableBy(flights.slice(0, 1));
}

/** A side flies from its own airfields; from a neutral one only when none of them will do. */
const isOpenTo = (side, airfield) => airfield.side === side || airfield.side === null;
const ownFirst = (a, b) => Number(a.side === null) - Number(b.side === null);

export const asBase = (airfield) => ({ x: airfield.x, y: airfield.y, airfield });

/** The other friendly airfields a short flight away, nearest first. */
export function neighboursOf({ mission, order }, base, objective) {
  return mission.airfields.filter((a) => isOpenTo(order.side, a) && a !== base.airfield && distance(a, base) <= NEIGHBOUR_M
    && !isAttacked(a, objective)).sort((a, b) => ownFirst(a, b) || distance(a, base) - distance(b, base)).map(asBase);
}

/** Are the small roads known somewhere within a flight of here? */
function isCovered(terrain, airfield) {
  const steps = [-COVERED_WITHIN_M, 0, COVERED_WITHIN_M];
  return steps.some((dx) => steps.some((dy) => terrain.roads.coverage({ x: airfield.x + dx, y: airfield.y + dy }) === 'fine'));
}
