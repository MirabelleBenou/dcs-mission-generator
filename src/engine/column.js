/** What a patrol, a convoy and a march have in common: vehicles one behind the other on a road. */

import { alongPath, legsM, roundM, travel } from './geometry.js';
import { between } from './random.js';
import { isNearRail } from './rails.js';

const SNAP_M = 2500;
const ON_ROAD_M = 30;
const CLEAR_START_M = 60;
const MILESTONE_M = 200;

/** How far each vehicle of a moving layout is behind the first, and the length of them all. */
export function columnOf({ units }) {
  const behindM = units.map((u) => units[0].x - u.x);
  return { behindM, lengthM: Math.max(...behindM) };
}

/** The vehicles on a path, the first one at a distance along it; null when somebody is in the way, the water, or a railway. */
export function unitsOnPath({ terrain, ground }, template, points, headM) {
  const { behindM } = columnOf(template);
  const units = template.units.map((unit, i) => {
    const p = alongPath(points, headM - behindM[i]);
    return { ...unit, x: roundM(p.x), y: roundM(p.y), headingDeg: p.headingDeg };
  });
  const isClear = (u) => ground.isClear(u, CLEAR_START_M) && terrain.ground(u) !== 'water' && !isNearRail(terrain, u);
  return units.every(isClear) ? units : null;
}

/** The path with points close enough to miss nothing along it; null when it is too long or leaves the roads. */
export function readPath(path, longestM) {
  if (!path || path.lengthM > longestM || path.offRoadM.some((m) => m > ON_ROAD_M)) return null;
  return { points: path.points, lengthM: path.lengthM, milestones: milestonesOf(path) };
}

function milestonesOf({ points, lengthM }) {
  const count = Math.ceil(lengthM / MILESTONE_M);
  const lengths = legsM(points);
  return Array.from({ length: count + 1 }, (_, i) => alongPath(points, i * lengthM / count, lengths));
}

/** The road nearest to a point drawn in a ring, or in a sector of it. */
export function roadPoint(random, terrain, around, [minM, maxM], { headingDeg = 180, spreadDeg = 180 } = {}) {
  const heading = headingDeg + between(random, -spreadDeg, spreadDeg);
  return terrain.roads.nearest(travel(around, heading, between(random, minM, maxM)), SNAP_M);
}
