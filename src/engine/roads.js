/** Patrols and convoys: columns that start on a road and stay on it. */

import { distance, headingTo } from '../core/geo.js';
import { alongPath, angleBetween, roundM, startOfPath, travel } from './geometry.js';
import { ARRIVAL_SPREAD_DEG, COLUMN_EXTRA_M, SESSION } from '../core/limits.js';
import { kindOfSlot } from './names.js';
import { between } from './random.js';

const TRIES = 150;
const SNAP_M = 2500;
const ON_ROAD_M = 30;
const MAX_DETOUR = 2;
const CLEAR_START_M = 60;
const BASE_CLEARANCE_M = 12000;
const MILESTONE_M = 200;
/** Past this distance from the objective, the sector towards the base of the players is theirs. */
const ENEMY_GROUND_M = 6000;

const COLUMNS = {
  patrol: { fromM: [3000, 12000], toM: [2500, 12000], lengthM: [6000, 16000], layout: 'B' },
  convoy: { fromM: [9000, 26000], toM: [0, 2500], lengthM: [7000, 42000], layout: 'A' },
};
const PATROL_KMH = 30;
/** A convoy slows down rather than arrive before the players; at a walking pace it would look stuck. */
const CONVOY_KMH = { most: 40, good: 25, least: 15 };
/** The convoy is still on the road this long after the players reach the objective. */
const STILL_DRIVING_MIN = 15;

/**
 * A column on the road network: a patrol goes back and forth until the session ends, a convoy drives to the objective.
 * @returns {object|null}
 */
export function placeColumn(random, world, scene, group) {
  const { terrain, ground, means, enemy } = world;
  const { objective, bases, approach } = scene;
  const sort = kindOfSlot(group.slot);
  const towardsBase = headingTo(objective, bases[0]);
  const isTheirs = (p) => distance(objective, p) > ENEMY_GROUND_M
    && angleBetween(headingTo(objective, p), towardsBase) < ARRIVAL_SPREAD_DEG;
  const spec = COLUMNS[sort];
  const template = means.resolve(group.templateId, group.level, spec.layout);
  const column = template.units.map((u) => ({ unit: u, behindM: template.units[0].x - u.x }));
  const columnM = column[column.length - 1].behindM;
  const drivesMin = SESSION[world.players.category].startUpMin + approach.minutesToObjective + STILL_DRIVING_MIN;
  const goal = sort === 'convoy' ? terrain.roads.nearest(objective, SNAP_M) : null;
  for (let i = 0; i < TRIES; i++) {
    const from = roadPoint(random, terrain, objective, spec.fromM);
    const to = from && (i % 3 < 2 && goal ? goal : roadPoint(random, terrain, objective, spec.toM));
    if (!to || isTheirs(from) || distance(from, to) < spec.lengthM[0] || distance(from, to) > spec.lengthM[1]) continue;
    if (bases.some((b) => distance(b, from) < BASE_CLEARANCE_M)) continue;
    const path = readPath(terrain.roads.path(from, to), Math.min(spec.lengthM[1], distance(from, to) * MAX_DETOUR));
    const way = path && (sort === 'convoy' ? cutNearest(path, objective) : path);
    if (!way || way.milestones.some((p) => isTheirs(p) || ground.tooCloseToBase(p, enemy, { marginM: COLUMN_EXTRA_M }))) continue;
    const drivenM = way.lengthM - columnM;
    const speedKmh = sort === 'patrol' ? PATROL_KMH : convoySpeed(drivenM, drivesMin, i < TRIES / 2);
    if (!speedKmh || drivenM < spec.lengthM[0] / 2) continue;
    const units = column.map(({ unit, behindM }) => onPath(unit, way.points, columnM - behindM));
    if (!units.every((u) => ground.isClear(u, CLEAR_START_M) && terrain.ground(u) !== 'water')) continue;
    const [head] = units;
    const legs = sort === 'patrol' ? Math.ceil(world.order.sessionMin / 60 * speedKmh * 1000 / drivenM) : 1;
    return {
      x: head.x, y: head.y, headingDeg: head.headingDeg, units, radiusM: columnM / 2, template, lengthM: way.lengthM,
      route: routeOf(head, way.points[way.points.length - 1], legs, speedKmh),
    };
  }
  return null;
}

/** The path with points close enough to miss nothing along it; null when it is too long or leaves the roads. */
function readPath(path, longestM) {
  if (!path || path.lengthM > longestM || path.offRoadM.some((m) => m > ON_ROAD_M)) return null;
  const count = Math.ceil(path.lengthM / MILESTONE_M);
  const milestones = Array.from({ length: count + 1 }, (_, i) => alongPath(path.points, i * path.lengthM / count));
  return { points: path.points, lengthM: path.lengthM, milestones };
}

/** The convoy stops where its road passes closest to the objective, not further on. */
function cutNearest({ points, lengthM, milestones }, objective) {
  const nearest = milestones.reduce((best, p, i) => (distance(p, objective) < distance(milestones[best], objective) ? i : best), 0);
  const cutM = nearest * lengthM / (milestones.length - 1);
  return cutM > 0 ? { points: startOfPath(points, cutM), lengthM: cutM, milestones: milestones.slice(0, nearest + 1) } : null;
}

/** The speed that keeps the convoy on the road until then; null when even a slow one would be there first. */
function convoySpeed(lengthM, minutes, isEarlyTry) {
  const speedKmh = Math.min(CONVOY_KMH.most, Math.floor(lengthM / 1000 / minutes * 60));
  return speedKmh >= CONVOY_KMH[isEarlyTry ? 'good' : 'least'] ? speedKmh : null;
}

function roadPoint(random, terrain, around, [minM, maxM]) {
  return terrain.roads.nearest(travel(around, random() * 360, between(random, minM, maxM)), SNAP_M);
}

function onPath(unit, points, atM) {
  const p = alongPath(points, atM);
  return { ...unit, x: roundM(p.x), y: roundM(p.y), headingDeg: p.headingDeg };
}

function routeOf(start, end, legs, speedKmh) {
  const there = { x: roundM(end.x), y: roundM(end.y) };
  const back = { x: start.x, y: start.y };
  return Array.from({ length: legs }, (_, i) => ({ ...(i % 2 ? back : there), speedKmh }));
}
