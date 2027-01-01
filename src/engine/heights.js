/** Who stands high. A terrain without heights answers 0 everywhere: a radar is then as well in one place as in another. */

import { distance, headingTo } from '../core/geo.js';
import { travel } from './geometry.js';

const AROUND_M = 3000;
const LOOK_M = 12000;
const MAST_M = 10;

/** Metres above the mean of what lies three kilometres around; negative in a hollow. */
export function heightAbove(terrain, point) {
  const here = terrain.altitudeM?.(point) ?? null;
  if (here === null) return 0;
  const around = [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => terrain.altitudeM(travel(point, deg, AROUND_M)) ?? here);
  return here - around.reduce((sum, h) => sum + h, 0) / around.length;
}

/** How high the ground stands in the way towards a place, in degrees above the horizontal; 0 when the view is clear. */
export function maskTowards(terrain, point, towards) {
  return Math.max(0, terrain.horizonDeg?.(point, headingTo(point, towards), { heightM: MAST_M, reachM: LOOK_M }) ?? 0);
}

const EYE_M = 3;
const SIGHT_STEP_M = 100;
/** What stands beside either of them hides nobody: so many looks are left out at each end. */
const ENDS = 2;
/** Nobody sees through these. */
const COVER = ['forest', 'town'];
/**
 * The ground stays so far under the line from eye to eye, all along: the doubt refuses. In the one fight that DCS played for us (31
 * December 2026), our heights showed a crest 2.3 to 2.7 m above that line, which was forgiven as less than what they are known to: six
 * tanks and seven others stood 2.7 km apart for twelve minutes, and nobody fired.
 */
const UNDER_LINE_M = 3;

/** Do two places on the ground see each other, as far as the heights, the woods and the houses that we know can tell? */
export function sees(terrain, a, b) {
  // asked for every pair of vehicles: neither a list nor an object is made of the places in between
  const metres = distance(a, b), p = { x: 0, y: 0 };
  const looks = terrain.ground ? Math.max(1, Math.ceil(metres / (SIGHT_STEP_M / 2))) : 0;
  for (let k = ENDS; k <= looks - ENDS; k++) {
    p.x = a.x + (b.x - a.x) * k / looks;
    p.y = a.y + (b.y - a.y) * k / looks;
    if (COVER.includes(terrain.ground(p))) return false;
  }
  const [from, to] = [terrain.altitudeM?.(a) ?? null, terrain.altitudeM?.(b) ?? null];
  if (from === null || to === null) return true;
  const count = Math.ceil(metres / SIGHT_STEP_M);
  for (let i = 1; i < count; i++) {
    const share = i / count;
    p.x = a.x + (b.x - a.x) * share;
    p.y = a.y + (b.y - a.y) * share;
    const ground = terrain.altitudeM(p) ?? from;
    if (ground > from + (to - from) * share + EYE_M - UNDER_LINE_M) return false;
  }
  return true;
}
