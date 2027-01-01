/** Where an objective may be: within reach, on the side of the enemy, around the place that was asked. */

import { distance } from '../core/geo.js';
import { isInSession } from './bases.js';
import { isByShip, isInWindow, isNearEnough } from './decks.js';
import { travel } from './geometry.js';
import { drawPointAtLine, drawPointOfFight, furtherToLineM, isBeyondLine, isFoughtOnLine } from './line.js';
import { FAR_FROM_ASKED_M } from '../core/limits.js';
import { between } from './random.js';

/** Around the place that was asked, one ring after another. */
export const SEARCH_RINGS_M = [FAR_FROM_ASKED_M, 6000, 12000, 20000];
/** Two forces that see each other for certain are rarer than anything else: further, rather than no mission at all. */
const RINGS_IN_SIGHT_M = [...SEARCH_RINGS_M, 32000];
const BASE_CLEARANCE_M = 6000;
/** How much further than the session allows, when a base has nothing of the enemy within reach. */
const FURTHER_M = 150000;
/** How many squares of land are looked at for one that is as far as wanted. */
const LAND_TRIES = 200;

export const hasSide = ({ airfields }, side) => airfields.some((a) => a.side === side);

/** Where the players may go without a place having been asked: not too near, nor too far. */
export const inReach = (world, p, base) => {
  const d = distance(p, base);
  const { minM, maxM } = world.players.reach;
  const furtherM = world.isTooFar ? Math.max(FURTHER_M, furtherToLineM(world, base)) : 0;
  return d >= minM * 0.7 && d <= maxM + furtherM && isPossible(world, p, base) && isKnown(world, p);
};

/**
 * A place that the players reach in the session, unless they asked for one that they do not: `isTooFar`. `isForTeam`, while it is looked
 * for: one for which the others of a team have an airfield of their own at hand.
 */
export const isPossible = (world, p, base) => isByShip(world, p) && (world.shipReaches?.(p) ?? true)
  && isWithinShip(world, p, base) && isInWindow(world, p, base.airfield)
  && (world.isTooFar || (isInSession(world, p, base) && (world.isForTeam?.(base, p) ?? true)));
/** From a ship that nobody chose, helicopters only go to what is near. */
const isWithinShip = ({ players: { flights, category } }, p, { airfield }) => !airfield || flights.some((f) => f.base)
  || isNearEnough(airfield, { category }, p);
export const isAllowed = (world, p, base) => isPossible(world, p, base) && isOnEnemySide(world, p, base) && isKnown(world, p);
/** Where a map has no road that we know, there is nothing to attack: at its edges, DCS has bare ground. */
export const isKnown = ({ terrain }, p) => terrain.roads.coverage(p) !== 'none';

/**
 * Closer to an enemy airfield than to one of ours, when the mission says whose they are; `isAnywhere`: the only ones that the enemy has are
 * out of reach from there. Where a line parts the two sides, it says it alone.
 */
export function isOnEnemySide(world, point, base) {
  const { mission, order, enemy } = world;
  if (distance(point, base) < BASE_CLEARANCE_M) return false;
  if (world.line) return isBeyondLine(world, point, base);
  if (order.objective.near || world.isAnywhere || !hasSide(mission, enemy)) return true;
  const nearestM = (side) => Math.min(...mission.airfields.filter((a) => a.side === side).map((a) => distance(a, point)));
  return nearestM(enemy) < nearestM(order.side);
}

/** Around the wanted place, wider and wider; or anywhere the players can reach, and further and further when there is nothing there. */
export function drawPoint(random, progress, world, base) {
  const { order: { genre, objective: { near } }, players: { reach }, isTooFar } = world;
  const rings = genre === 'support' ? RINGS_IN_SIGHT_M : SEARCH_RINGS_M, ringM = rings[Math.floor(progress * rings.length)];
  const { islands } = world.terrain;
  if (near && !isFoughtOnLine(world)) {
    return (islands && drawLand(random, islands, near, [0, ringM])) ?? travel(near, random() * 360, random() * ringM);
  }
  const atLine = near ? drawPointOfFight(random, world, near, ringM) : drawPointAtLine(random, progress, world, base);
  if (atLine) return atLine;
  return drawWithin(random, world.terrain, base, [reach.minM, reach.maxM + (isTooFar ? progress * FURTHER_M : 0)]);
}

/** A point so far from a place, at least and at most; of the land, on a map of islands. */
export const drawWithin = (random, { islands }, place, [leastM, mostM]) => (
  (islands && drawLand(random, islands, place, [leastM, mostM])) ?? travel(place, random() * 360, between(random, leastM, mostM)));

/** A point of the islands, this far from a place at least and at most: anywhere around it, all would fall in the sea. */
function drawLand(random, { sideM, middles }, place, [leastM, mostM]) {
  for (let i = 0; i < LAND_TRIES && middles.length; i++) {
    const { x, y } = middles[Math.floor(random() * middles.length)];
    const point = { x: x + (random() - 0.5) * sideM, y: y + (random() - 0.5) * sideM }, metres = distance(point, place);
    if (metres >= leastM && metres <= mostM) return point;
  }
  return null;
}

/** Every 45 degrees, a metre away: asked for at every place that is tried. */
const AROUND = Array.from({ length: 8 }, (_, i) => travel({ x: 0, y: 0 }, i * 45, 1));

/** Does a ring around a point, up to a radius, touch this sort of ground? */
export function ringTouches(terrain, point, radiusM, ground) {
  for (let d = Math.min(500, radiusM); d <= radiusM; d += 500) {
    for (const one of AROUND) if (terrain.ground({ x: point.x + d * one.x, y: point.y + d * one.y }) === ground) return true;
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
