/** Who stands high. A terrain without heights answers 0 everywhere: a radar is then as well in one place as in another. */

import { headingTo } from '../core/geo.js';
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
