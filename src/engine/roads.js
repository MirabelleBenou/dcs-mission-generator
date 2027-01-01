/** Patrols and convoys: columns that start on a road and stay on it. */

import { distance, headingTo } from '../core/geo.js';
import { columnOf, hasRoomAround, isByRoad, roadOf, roadPath, roadPoint, unitsBeside, unitsOnPath } from './column.js';
import { angleBetween, roundM, startOfPath } from './geometry.js';
import { ARRIVAL_SPREAD_DEG, COLUMN_EXTRA_M } from '../core/limits.js';
import { enemyGround } from './line.js';
import { kindOfSlot } from './names.js';
import { isFreeRoad } from './troops.js';

const TRIES = 150;
/** With a front line, no road that crosses it will do. */
const TRIES_AT_LINE = 400;
const MAX_DETOUR = 2;
const BASE_CLEARANCE_M = 12000;
/** Past this distance from the objective, the sector towards the base of the players is theirs. */
const ENEMY_GROUND_M = 6000;
/** Out of the fight that goes on there. */
const FRIENDS_CLEARANCE_M = 3000;

const COLUMNS = {
  patrol: { fromM: [3000, 12000], toM: [2500, 12000], lengthM: [6000, 16000], layout: 'B' },
  convoy: { fromM: [9000, 26000], toM: [0, 2500], lengthM: [7000, 42000], layout: 'A' },
};
/** Around a place where men are taken: this far from it, and where the patrol is looked for. */
const AWAY_FROM_MEN_M = { least: 5000, ring: [5500, 19000] };
const PATROL_KMH = 30;
/** A convoy slows down rather than arrive before the players; at a walking pace it would look stuck. */
const CONVOY_KMH = { most: 40, good: 25, least: 15 };
/** The convoy is still on the road this long after the players reach the objective. */
const STILL_DRIVING_MIN = 15;

/**
 * A column on the road network: a patrol goes back and forth until the session ends, a convoy drives to the objective. It drives over
 * nobody, be he there already or placed before it. A patrol needs open ground around: where none of its ways has any, it stays beside the
 * first of them that has a verge, `isHalted`; and where there is no verge either, it is not placed.
 * @returns {object|null}
 */
export function placeColumn(random, world, scene, group) {
  const { terrain, ground, means, enemy, mission } = world;
  const { objective, bases, approach, placed = [] } = scene;
  const sort = kindOfSlot(group.slot);
  const towardsBase = headingTo(objective, bases[0]);
  const { friends } = objective;
  const isOfEnemy = enemyGround(world, objective);
  const isTheirs = (p) => !isOfEnemy(p) || (friends && distance(friends, p) < FRIENDS_CLEARANCE_M)
    || (distance(objective, p) > ENEMY_GROUND_M && angleBetween(headingTo(objective, p), towardsBase) < ARRIVAL_SPREAD_DEG);
  // where our men climb aboard and get off, nobody fires before the hour that they have: it goes back and forth further away
  const landings = objective.pickup ? [...objective.marks, ...objective.pickup.zones] : [];
  const spec = landings.length ? { ...COLUMNS[sort], fromM: AWAY_FROM_MEN_M.ring, toM: AWAY_FROM_MEN_M.ring } : COLUMNS[sort];
  const isNearMen = (p) => landings.some((mark) => distance(mark, p) < AWAY_FROM_MEN_M.least);
  const template = means.resolve(group.templateId, group.level, spec.layout);
  const { lengthM: columnM } = columnOf(template);
  const drivesMin = world.players.startUpMin + approach.minutesToObjective + STILL_DRIVING_MIN;
  const goal = sort === 'convoy' ? roadOf(terrain, objective) : null;
  const tries = world.line ? TRIES_AT_LINE : TRIES;
  const closedIn = [];
  for (let i = 0; i < tries; i++) {
    const from = roadPoint(random, terrain, objective, spec.fromM);
    const to = from && (i % 3 < 2 && goal ? goal : roadPoint(random, terrain, objective, spec.toM));
    if (!to || isTheirs(from) || distance(from, to) < spec.lengthM[0] || distance(from, to) > spec.lengthM[1]) continue;
    if (bases.some((b) => distance(b, from) < BASE_CLEARANCE_M)) continue;
    const path = roadPath(terrain, from, to, Math.min(spec.lengthM[1], distance(from, to) * MAX_DETOUR));
    if (path && i < tries / 2 && !isByRoad(path)) continue;
    const way = path && (sort === 'convoy' ? cutNearest(path, objective) : path);
    const isBad = (p) => isTheirs(p) || isNearMen(p) || ground.tooCloseToBase(p, enemy, { marginM: COLUMN_EXTRA_M });
    if (!way || way.milestones.some(isBad)) continue;
    const drivenM = way.lengthM - columnM;
    const speedKmh = sort === 'patrol' ? PATROL_KMH : convoySpeed(drivenM, drivesMin, i < tries / 2);
    if (!speedKmh || drivenM < spec.lengthM[0] / 2) continue;
    if (!isFreeRoad(way.points, mission.standing) || !isFreeRoad(way.points, placed)) continue;
    const units = unitsOnPath(world, template, way.points, columnM);
    if (!units) continue;
    if (sort === 'patrol' && !hasRoomAround(terrain, units)) {
      closedIn.push(way);
      continue;
    }
    const [head] = units;
    const legs = sort === 'patrol' ? Math.ceil(world.order.sessionMin / 60 * speedKmh * 1000 / drivenM) : 1;
    return {
      x: head.x, y: head.y, headingDeg: head.headingDeg, units, radiusM: columnM / 2, template, lengthM: way.lengthM,
      route: routeOf(head, way.points[way.points.length - 1], legs, speedKmh),
    };
  }
  for (const way of closedIn) {
    const units = unitsBeside(world, template, way);
    if (!units) continue;
    const [{ x, y, headingDeg }] = units;
    return { x, y, headingDeg, units, radiusM: columnM / 2, template, isHalted: true };
  }
  return null;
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

function routeOf(start, end, legs, speedKmh) {
  const there = { x: roundM(end.x), y: roundM(end.y) };
  const back = { x: start.x, y: start.y };
  return Array.from({ length: legs }, (_, i) => ({ ...(i % 2 ? back : there), speedKmh }));
}
