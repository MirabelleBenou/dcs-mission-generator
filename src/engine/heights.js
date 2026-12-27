/** Who stands high. A terrain without heights answers 0 everywhere: a radar is then as well in one place as in another. */

import { distance, headingTo } from '../core/geo.js';
import { travel } from './geometry.js';

const AROUND_M = 3000;
const LOOK_M = 12000;
const STEP_M = 500;
const MAST_M = 10;

/** Metres above the mean of what lies three kilometres around; negative in a hollow. */
export function heightAbove(terrain, point) {
  if (!terrain.altitudeM) return 0;
  const around = [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => terrain.altitudeM(travel(point, deg, AROUND_M)));
  return terrain.altitudeM(point) - around.reduce((sum, h) => sum + h, 0) / around.length;
}

/** How high the ground stands in the way towards a place, in degrees above the horizontal; 0 when the view is clear. */
export function maskTowards(terrain, point, towards) {
  if (!terrain.altitudeM) return 0;
  const eyeM = terrain.altitudeM(point) + MAST_M;
  const heading = headingTo(point, towards);
  let highest = 0;
  for (let d = STEP_M; d <= Math.min(LOOK_M, distance(point, towards)); d += STEP_M) {
    highest = Math.max(highest, Math.atan2(terrain.altitudeM(travel(point, heading, d)) - eyeM, d) * 180 / Math.PI);
  }
  return highest;
}
