/** Is a unit in sight, and if not, what hides it? No DOM. */
import { hitBuilding } from './buildings.js';
import { hitTree } from './trees.js';
import { length, minus, times } from './vectors.js';

const EYE_ROOM_M = 4;                          // what touches the eye does not hide the rest

/**
 * The way is walked from the target to the eye: the steps are the shortest near the target, where a bank or a wall is what hides it.
 * @param {number[]} target @param {number[]} eye
 * @param {{ ground: import('./ground.js').Ground, buildings: Object[], trees: Object[] }} place
 * @returns {'building' | 'ground' | 'trees' | null}
 */
export function hiddenBy(target, eye, { ground, buildings, trees }) {
  const way = minus(eye, target), far = length(way) - EYE_ROOM_M, direction = times(way, 1 / length(way));
  if (hitBuilding(buildings, target, direction, far).building) return 'building';
  if (ground.hit(target, direction, far) < far) return 'ground';
  return hitTree(trees, ground, target, direction, far) ? 'trees' : null;
}
