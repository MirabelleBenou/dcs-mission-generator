/** Patrols and convoys: columns that start on a road and stay on it. */

import { distance, headingTo } from '../core/geo.js';
import { alongPath, angleBetween, roundM, travel } from './geometry.js';
import { between } from './random.js';

const TRIES = 120;
const SNAP_M = 2500;
const ON_ROAD_M = 30;
const MAX_DETOUR = 2;
const CLEAR_START_M = 60;
const BASE_CLEARANCE_M = 12000;
const MAX_LEGS = 6;
const MILESTONE_M = 400;
/** Past this distance from the objective, the sector the players come from is theirs. */
const ENEMY_GROUND_M = 6000;
const PLAYERS_SECTOR_DEG = 60;

const COLUMNS = {
  patrol: { fromM: [3000, 12000], toM: [2500, 12000], lengthM: [4000, 16000], speedKmh: 30, layout: 'B' },
  convoy: { fromM: [9000, 22000], toM: [0, 2500], lengthM: [7000, 35000], speedKmh: 40, layout: 'A' },
};

/**
 * A column on the road network: a patrol goes back and forth, a convoy drives to the objective.
 * @returns {object|null}
 */
export function placeColumn(random, world, scene, slot, group) {
  const { terrain, ground, means } = world;
  const { objective, bases } = scene;
  const axis = headingTo(objective, bases[0]);
  const isTheirs = (p) => distance(objective, p) > ENEMY_GROUND_M && angleBetween(headingTo(objective, p), axis) < PLAYERS_SECTOR_DEG;
  const spec = COLUMNS[slot];
  const template = means.resolve(group.templateId, group.level, spec.layout);
  const column = template.units.map((u) => ({ unit: u, behindM: template.units[0].x - u.x }));
  const columnM = column[column.length - 1].behindM;
  for (let i = 0; i < TRIES; i++) {
    const from = roadPoint(random, terrain, objective, spec.fromM);
    const to = from && roadPoint(random, terrain, objective, spec.toM);
    if (!to || isTheirs(from) || distance(from, to) < spec.lengthM[0] || distance(from, to) > spec.lengthM[1]) continue;
    if (bases.some((b) => distance(b, from) < BASE_CLEARANCE_M)) continue;
    const path = terrain.roads.path(from, to);
    const longest = Math.min(spec.lengthM[1], distance(from, to) * MAX_DETOUR);
    if (!path || path.lengthM > longest || path.offRoadM.some((m) => m > ON_ROAD_M)) continue;
    if (milestones(path).some((p) => isTheirs(p) || ground.tooCloseToBase(p, means.side))) continue;
    const units = column.map(({ unit, behindM }) => onPath(unit, path.points, columnM - behindM));
    if (!units.every((u) => ground.isClear(u, CLEAR_START_M) && terrain.ground(u) !== 'water')) continue;
    const head = units[0];
    return {
      x: head.x, y: head.y, headingDeg: head.headingDeg, units, radiusM: columnM / 2, template,
      lengthM: path.lengthM, loop: slot === 'patrol',
      route: routeOf(slot, head, path.points[path.points.length - 1], path.lengthM, spec.speedKmh, world.order.sessionMin),
    };
  }
  return null;
}

/** Points of a path, close enough to miss nothing that lies along it. */
function milestones({ points, lengthM }) {
  const count = Math.ceil(lengthM / MILESTONE_M);
  return Array.from({ length: count + 1 }, (_, i) => alongPath(points, i * lengthM / count));
}

function roadPoint(random, terrain, around, [minM, maxM]) {
  return terrain.roads.nearest(travel(around, random() * 360, between(random, minM, maxM)), SNAP_M);
}

function onPath(unit, points, atM) {
  const p = alongPath(points, atM);
  return { ...unit, x: roundM(p.x), y: roundM(p.y), headingDeg: p.headingDeg };
}

/** Back and forth until the session ends, or one way. */
function routeOf(slot, start, end, lengthM, speedKmh, sessionMin) {
  const there = { x: roundM(end.x), y: roundM(end.y) };
  const back = { x: start.x, y: start.y };
  const legs = slot === 'patrol' ? Math.min(MAX_LEGS, Math.ceil(sessionMin / 60 * speedKmh * 1000 / lengthM)) : 1;
  return Array.from({ length: legs }, (_, i) => ({ ...(i % 2 ? back : there), speedKmh, onRoad: true }));
}
