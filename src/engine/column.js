/** What a patrol, a convoy and a march have in common: vehicles one behind the other on a road. */

import { distance } from '../core/geo.js';
import { groundProblem } from '../core/ground.js';
import { alongPath, legsM, roundM, travel } from './geometry.js';
import { between } from './random.js';
import { isNearRail } from '../core/rails.js';

const SNAP_M = 2500;
const ON_ROAD_M = 30;
/** The game goes the shortest way, by the tracks as by the roads: a way with more tracks than this is only taken for want of another. */
const MOST_ON_TRACKS = 0.25;
const CLEAR_START_M = 60;
/** Two vehicles, from middle to middle. */
const APART_M = 8;
const MILESTONE_M = 200;
/** A column that has stopped leaves the road to the others: its vehicles stand so far beside the middle of it. */
const VERGE_M = 20;
/** Where a hand may want to take a patrol: so far, any way round. In the depth of a forest there is no such place. */
const AROUND = { metres: [1500, 2500, 800], everyDeg: 15 };

/** How far each vehicle of a moving layout is behind the first, and the length of them all. */
export function columnOf({ units }) {
  const behindM = units.map((u) => units[0].x - u.x);
  return { behindM, lengthM: Math.max(...behindM) };
}

/**
 * The vehicles on a path, the first one at a distance along it; null when somebody is in the way, the water, a railway, or one of them:
 * on a road with two carriageways, a path may turn back from one to the other.
 */
export function unitsOnPath({ terrain, ground }, template, points, headM) {
  const { behindM } = columnOf(template);
  const units = template.units.map((unit, i) => {
    const p = alongPath(points, headM - behindM[i]);
    return { ...unit, x: roundM(p.x), y: roundM(p.y), headingDeg: p.headingDeg };
  });
  const isClear = (u) => ground.isClear(u, CLEAR_START_M) && terrain.ground(u) !== 'water' && !isNearRail(terrain, u);
  // a road that turns back on itself would put two of them side by side
  const isApart = (u, i) => units.slice(0, i).every((other) => distance(u, other) >= APART_M);
  return units.every(isClear) && units.every(isApart) ? units : null;
}

/** Is there open ground around, where these vehicles could turn, or be moved to, all of them together? */
export function hasRoomAround(terrain, units) {
  const isOpen = (p) => groundProblem(terrain, 'vehicle', p) === null;
  const holds = (metres, deg) => units.every((u) => isOpen(travel(u, deg, metres)));
  return AROUND.metres.some((metres) => Array.from({ length: 360 / AROUND.everyDeg }, (_, i) => i * AROUND.everyDeg)
    .some((deg) => holds(metres, deg)));
}

/** The vehicles at a halt beside a path, all on one side of it, the first place that holds them; null when there is none. */
export function unitsBeside({ ground }, template, { points, lengthM }) {
  const { behindM, lengthM: columnM } = columnOf(template);
  const lengths = legsM(points);
  for (let headM = columnM; headM <= lengthM; headM += MILESTONE_M) for (const side of [90, -90]) {
    const units = template.units.map((unit, i) => {
      const { headingDeg, ...p } = alongPath(points, headM - behindM[i], lengths), { x, y } = travel(p, headingDeg + side, VERGE_M);
      return { ...unit, x: roundM(x), y: roundM(y), headingDeg };
    });
    if (ground.holds(units)) return units;
  }
  return null;
}

/** Are they mostly roads, all these parts of a way? */
export const isByRoad = (...paths) => {
  const [trackM, lengthM] = ['trackM', 'lengthM'].map((key) => paths.reduce((sum, path) => sum + path[key], 0));
  return trackM <= MOST_ON_TRACKS * lengthM;
};

/** The way by road between two places, with points close enough to miss nothing along it; null when it is too long or leaves the roads. */
export function roadPath({ roads }, from, to, longestM) {
  const path = roads.path(from, to, { longestM });
  if (!path || path.lengthM > longestM || path.offRoadM.some((m) => m > ON_ROAD_M)) return null;
  return { points: path.points, lengthM: path.lengthM, trackM: path.trackM ?? 0, milestones: milestonesOf(path) };
}

function milestonesOf({ points, lengthM }) {
  const count = Math.ceil(lengthM / MILESTONE_M);
  const lengths = legsM(points);
  return Array.from({ length: count + 1 }, (_, i) => alongPath(points, i * lengthM / count, lengths));
}

/** The nearest road; a track only where there is nothing else. */
export const roadOf = ({ roads }, point) => roads.nearest(point, SNAP_M, { tracks: false }) ?? roads.nearest(point, SNAP_M);

/** The road nearest to a point drawn in a ring, or in a sector of it. */
export function roadPoint(random, terrain, around, [minM, maxM], { headingDeg = 180, spreadDeg = 180 } = {}) {
  const heading = headingDeg + between(random, -spreadDeg, spreadDeg);
  return roadOf(terrain, travel(around, heading, between(random, minM, maxM)));
}
