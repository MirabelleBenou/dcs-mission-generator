/** Where the players fly from, and how far they can go. */

import { distance } from '../core/geo.js';
import { standTakes } from './airfield.js';

const REACH_SHARE = 0.3;
const REACH_MAX_M = { helicopter: 120000, plane: 200000 };
const NEAREST_SHARE = 0.5;
const NEAREST_MAX_M = { helicopter: 45000, plane: 80000 };
const THREAT_MARGIN_M = 4000;
const STANDS_IN_USE_M = 15;
const BASES_TO_TRY = 12;
const COVERED_WITHIN_M = 40000;
const NEIGHBOUR_M = 60000;

/** Nearest and farthest objective, from the cruise speed and the time they have. */
export function reachOf(cruiseKmh, sessionMin, category) {
  const maxM = Math.min(cruiseKmh * 1000 * sessionMin / 60 * REACH_SHARE, REACH_MAX_M[category]);
  return { minM: Math.min(maxM * NEAREST_SHARE, NEAREST_MAX_M[category]), maxM };
}

/** Stands of an airfield where nothing is parked yet, for one kind of aircraft. */
export const freeStands = (airfield, category, ground) => airfield.stands
  .filter((s) => standTakes(s, category) && ground.isClear(s, STANDS_IN_USE_M)).length;

/** Has this airfield room for all these flights at once? */
export function hasRoom(airfield, flights, ground) {
  const wanted = { plane: 0, helicopter: 0 };
  flights.forEach((f) => { wanted[f.category] += f.count; });
  const planes = freeStands(airfield, 'plane', ground);
  const all = airfield.stands.filter((s) => ground.isClear(s, STANDS_IN_USE_M)).length;
  return wanted.plane <= planes && wanted.helicopter <= freeStands(airfield, 'helicopter', ground)
    && wanted.plane + wanted.helicopter <= all;
}

/**
 * The bases to try, likeliest first: the one of the flights when they have one, otherwise the friendly airfields that have room.
 * @param {{ x: number, y: number }} [given] an objective that is already chosen
 * @returns {{ x: number, y: number, airfield: object|null }[]}
 */
export function candidateBases(world, random, given) {
  const { mission, order, ground, terrain, reach, flights } = world;
  const placed = flights.find((f) => f.base);
  if (placed) return [placed.base];
  const target = given || order.objective.near;
  const ours = mission.hasSide(order.side) ? order.side : null;
  const usable = mission.airfields.filter((a) => a.side === ours && a.runways.length && hasRoom(a, flights, ground)
    && !mission.threats.some((t) => distance(t, a) < t.rangeM + THREAT_MARGIN_M));
  const score = (a) => {
    if (target) return Math.max(0, reach.minM - distance(a, target), distance(a, target) - reach.maxM) / 1000 + random() * 20;
    return random() - (isCovered(terrain, a) ? 1 : 0);
  };
  return usable.map((airfield) => ({ airfield, score: score(airfield) })).sort((a, b) => a.score - b.score)
    .slice(0, BASES_TO_TRY).map(({ airfield }) => asBase(airfield));
}

export const asBase = (airfield) => ({ x: airfield.x, y: airfield.y, airfield });

/** The other friendly airfields a short flight away, nearest first. */
export function neighboursOf({ mission, order }, base) {
  const ours = mission.hasSide(order.side) ? order.side : null;
  return mission.airfields.filter((a) => a.side === ours && a.id !== base.airfield.id && distance(a, base) <= NEIGHBOUR_M)
    .sort((a, b) => distance(a, base) - distance(b, base)).map(asBase);
}

/** Are the small roads known somewhere within a flight of here? */
function isCovered(terrain, airfield) {
  const steps = [-COVERED_WITHIN_M, 0, COVERED_WITHIN_M];
  return steps.some((dx) => steps.some((dy) => terrain.roads.coverage({ x: airfield.x + dx, y: airfield.y + dy }) === 'fine'));
}
