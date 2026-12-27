/** Where the players fly from, and how far they can go. */

import { distance } from '../core/geo.js';
import { standsFor } from '../core/stands.js';

const REACH_SHARE = 0.3;
const REACH_MAX_M = { helicopter: 120000, plane: 200000 };
const NEAREST_SHARE = 0.5;
const NEAREST_MAX_M = { helicopter: 45000, plane: 80000 };
const THREAT_MARGIN_M = 4000;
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

/**
 * The bases to try, likeliest first: the one of the flights when they have one, otherwise the friendly airfields that have room.
 * @param {{ x: number, y: number }} [given] an objective that is already chosen
 * @returns {{ x: number, y: number, airfield: object|null }[]}
 */
export function candidateBases(world, random, given) {
  const { mission, order, terrain, reach, flights } = world;
  const placed = flights.find((f) => f.base);
  if (placed) return [placed.base];
  const target = given || order.objective.near;
  const isSafe = (a) => !mission.threats.some((t) => distance(t, a) < t.rangeM + THREAT_MARGIN_M);
  const score = (a) => {
    if (target) return Math.max(0, reach.minM - distance(a, target), distance(a, target) - reach.maxM) / 1000 + random() * 20;
    return random() - (isCovered(terrain, a) ? 1 : 0);
  };
  const ranked = mission.basesFor(order.side).filter((a) => a.runways.length && isSafe(a))
    .map((airfield) => ({ airfield, score: score(airfield) })).sort((a, b) => a.score - b.score);
  const usable = [];
  for (const { airfield } of ranked) {
    if (hasRoom(world, airfield, flights)) usable.push(asBase(airfield));
    if (usable.length === (target ? BASES_NEAR_A_PLACE : BASES_TO_TRY)) break;
  }
  return usable;
}

export const asBase = (airfield) => ({ x: airfield.x, y: airfield.y, airfield });

/** The other friendly airfields a short flight away, nearest first. */
export function neighboursOf({ mission, order }, base) {
  return mission.basesFor(order.side).filter((a) => a !== base.airfield && distance(a, base) <= NEIGHBOUR_M)
    .sort((a, b) => distance(a, base) - distance(b, base)).map(asBase);
}

/** Are the small roads known somewhere within a flight of here? */
function isCovered(terrain, airfield) {
  const steps = [-COVERED_WITHIN_M, 0, COVERED_WITHIN_M];
  return steps.some((dx) => steps.some((dy) => terrain.roads.coverage({ x: airfield.x + dx, y: airfield.y + dy }) === 'fine'));
}
