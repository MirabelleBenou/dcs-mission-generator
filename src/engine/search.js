/** Where an objective may be: within reach, on the side of the enemy, around the place that was asked. */

import { distance } from '../core/geo.js';
import { travel } from './geometry.js';
import { FAR_FROM_ASKED_M } from '../core/limits.js';
import { between } from './random.js';

/** Around the place that was asked, one ring after another. */
export const SEARCH_RINGS_M = [FAR_FROM_ASKED_M, 6000, 12000, 20000];
const BASE_CLEARANCE_M = 6000;

export const hasSide = ({ airfields }, side) => airfields.some((a) => a.side === side);

export const inReach = (world, p, base) => {
  const d = distance(p, base);
  return d >= world.players.reach.minM * 0.7 && d <= world.players.reach.maxM;
};

/** Closer to an enemy airfield than to one of ours, when the mission says whose they are. */
export function isOnEnemySide(world, point, base) {
  const { mission, order, enemy } = world;
  if (distance(point, base) < BASE_CLEARANCE_M) return false;
  if (order.objective.near || !hasSide(mission, enemy)) return true;
  const nearestM = (side) => Math.min(...mission.airfields.filter((a) => a.side === side).map((a) => distance(a, point)));
  return nearestM(enemy) < nearestM(order.side);
}

/** Around the wanted place, wider and wider; or anywhere the players can reach. */
export function drawPoint(random, progress, near, base, reach) {
  if (near) return travel(near, random() * 360, random() * SEARCH_RINGS_M[Math.floor(progress * SEARCH_RINGS_M.length)]);
  return travel(base, random() * 360, between(random, reach.minM, reach.maxM));
}

/** Does a ring around a point, up to a radius, touch this sort of ground? */
export function ringTouches(terrain, point, radiusM, ground) {
  for (let d = Math.min(500, radiusM); d <= radiusM; d += 500) {
    for (let a = 0; a < 360; a += 45) if (terrain.ground(travel(point, a, d)) === ground) return true;
  }
  return false;
}

/** A copy in another order. */
export function shuffle(random, list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
