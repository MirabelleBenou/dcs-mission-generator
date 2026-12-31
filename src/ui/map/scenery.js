/** What is already on the map of DCS and can be marked as a target. Pure: the tests run it in Node. */
import { distance, offset } from '../../core/geo.js';
import { hasGround } from '../../core/ground.js';

/** How far from the finger we look, in metres. */
export const REACH_M = { bridge: 2500, building: 400, runway: 4000 };
const BRIDGE_WIDTH_M = 14;
const FREE_M = 30;
export const SCENERY_KINDS = ['bridge', 'building', 'runway', 'free'];

/**
 * The closest thing of this kind, as the fields of `add_target`, or null.
 * @param {Object|null} terrain  only a free target does without it
 * @param {'bridge'|'building'|'runway'|'free'} kind
 * @param {{ x: number, y: number }} point
 * @param {number} [reachM]
 * @returns {{ pos: { x: number, y: number }, headingDeg: number, lengthM: number, widthM: number, airfieldId?: number } | null}
 */
export function sceneryNear(terrain, kind, point, reachM = REACH_M[kind]) {
  if (kind === 'free') return { pos: { x: point.x, y: point.y }, headingDeg: 0, lengthM: FREE_M, widthM: FREE_M };
  if (!hasGround(terrain)) return null;
  if (kind === 'building') return asTarget(terrain.buildings.near(point, reachM)[0]);
  if (kind === 'bridge') return asTarget(closest(terrain.bridges, point, reachM), { widthM: BRIDGE_WIDTH_M });
  const runways = terrain.airfields.flatMap(({ id, runways: all }) => all.map(runway => ({ ...runway, airfieldId: id })));
  const runway = closest(runways, point, reachM);
  return asTarget(runway, runway && { airfieldId: runway.airfieldId });
}

function closest(things, point, reachM) {
  let best = null, least = reachM;
  for (const thing of things) {
    const far = distance(thing, point);
    if (far <= least) [best, least] = [thing, far];
  }
  return best;
}

function asTarget(thing, more = {}) {
  if (!thing) return null;
  const { x, y, headingDeg, lengthM, widthM } = thing;
  return { pos: { x, y }, headingDeg, lengthM, widthM, ...more };
}

/** The four corners of a target, a little larger than it is. */
export function outlineOf({ x, y, headingDeg, lengthM, widthM }, marginM = 4) {
  const ahead = lengthM / 2 + marginM, right = widthM / 2 + marginM;
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, r]) => offset({ x, y }, headingDeg ?? 0, a * ahead, r * right));
}

/** The three points to aim at on a runway: a third, a half and two thirds of its length. */
export const aimPoints = ({ x, y, headingDeg, lengthM }) => (
  [-1 / 6, 0, 1 / 6].map(part => offset({ x, y }, headingDeg ?? 0, part * lengthM)));
