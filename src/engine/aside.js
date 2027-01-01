/** The enemy of a mission of transport: beside the way, where one can go round it, and never where the men wait or get off. */

import { distance } from '../core/geo.js';
import { BASE_MARGIN_M, COLUMN_EXTRA_M, HELD_SHARE } from '../core/limits.js';
import { columnOf, roadOf, roadPath, roadPoint, unitsOnPath } from './column.js';
import { distanceToPath, startOfPath } from './geometry.js';
import { NOBODY } from './ground.js';
import { DEFENCES } from './kinds.js';
import { stopsOf } from './lift.js';
import { ACROSS_M } from './line.js';
import { findSite } from './place.js';
import { findTemplate, inUse } from './templates.js';
import { isFreeRoad } from './troops.js';

/** A weapon stays so much further from a mark than it reaches. */
export const OUT_OF_RANGE_M = 1500;
/** Seen from the drop-off, on the side of the enemy and on both flanks of the way. */
const SPREAD_DEG = 125;
/** First as close as it may be, then further. */
const FURTHER_M = [2500, 5500, 9000];
/** When nothing holds there, further still, and away from any road. */
const FURTHEST_M = 18000;
const LEAST_M = { usual: 3500, earlyWarning: 12000 };
/** Its circle bites the straight way by this share of its reach at least, or it would be there for nothing. */
const BITES = 0.9;
const ROAD_WITHIN_M = 2500;
/** One that was moved off the ways leaves them this much. */
const OFF_THE_WAY_M = 800;

/** Is this place on the side of the enemy: across the line, or further than the drop-off is from where the players come? */
const isTheirs = ({ line, enemy }, { objective, bases: [base] }) => (line ? (p) => line.depthM(p, enemy) >= ACROSS_M
  : (p) => distance(p, objective) < distance(p, objective.pickup) && distance(p, objective) < distance(p, base));

/** Every mark, those of the drop-off and those of the men. */
const marksOf = ({ marks, pickup }) => [...marks, ...pickup.zones];

/**
 * One group that fires on the way, or that watches it. The first places looked at are those from where it reaches the straight way: the
 * players then go round it.
 * @returns {object|null} a plan without its reasons
 */
export function placeAside(random, world, scene, group) {
  const { objective, bases, approach } = scene, isEnemys = isTheirs(world, scene), marks = marksOf(objective);
  // moved off the ways that the players had found: they will find them again
  const isMoved = Boolean(scene.off?.slots.includes(group.slot));
  const ways = [[objective.pickup, objective], [objective, bases[0]], ...(scene.off?.ways ?? [])];
  const isOff = (p, reachM) => !isMoved || ways.every((way) => distanceToPath(p, way) > reachM + OFF_THE_WAY_M);
  const way = ways[0], layouts = random() < 0.5 ? ['A', 'B'] : ['B', 'A'];
  const leastM = LEAST_M[group.slot] ?? LEAST_M.usual;
  const looks = [...(isMoved ? [] : FURTHER_M.map((furtherM) => [true, furtherM])),
    ...[...FURTHER_M, FURTHEST_M].map((metres) => [false, metres])];
  for (const [isOnTheWay, furtherM] of looks) for (const layout of layouts) {
    const template = world.means.resolve(group.templateId, group.level, layout), reachM = template.rangeM + template.radiusM;
    if (template.moving || (isOnTheWay && !template.rangeM)) continue;
    // an airfield that the line gives them is nobody's in the mission as long as nobody flies from it: they stand off that one too
    const isOffBases = (p) => !world.ground.tooCloseToBase(p, NOBODY, { marginM: template.radiusM });
    const accept = (p) => isEnemys(p) && isOffBases(p) && marks.every((mark) => distance(p, mark) >= reachM + OUT_OF_RANGE_M)
      && bases.every((base) => distance(p, base) >= reachM + BASE_MARGIN_M)
      && (!isOnTheWay || distanceToPath(p, way) < reachM * BITES) && isOff(p, reachM);
    const minM = Math.max(leastM, reachM + OUT_OF_RANGE_M);
    const area = { centre: objective, minM, maxM: minM + furtherM, headingDeg: objective.outDeg, spreadDeg: SPREAD_DEG };
    const rules = { side: world.enemy, face: approach.ip, roadWithinM: furtherM === FURTHEST_M ? undefined : ROAD_WITHIN_M,
      wantsView: group.slot === 'earlyWarning', accept };
    const site = findSite(random, world, template, area, rules);
    if (site) return { ...site, template };
  }
  return null;
}

// ---------------------------------------------------------------- the patrol that comes too late for the men

const TRIES = 240;
const FROM_M = [9000, 34000];
const LATE_SPREAD_DEG = [70, 110];
/** From here on it fires at who is at the drop-off. */
export const FIRES_WITHIN_M = 4000;
/** It starts this far from every mark at least. */
const STARTS_OFF_M = 7000;
const MOST_DETOUR = 2;
/** After the hour by which the men have to be there; then, no longer than that. */
const AFTER_S = [3 * 60, 15 * 60];
const KMH = { least: 12, most: 40 };
const SAFE_KMH = 1;

/**
 * In a hard mission, a patrol drives to the drop-off by the road, and is in range of it a few minutes after the hour that the men had.
 * @param {number} byS that hour, from the start of the mission
 * @returns {object|null} a plan, with `comesS`, when it is there
 */
function placeLate(random, world, scene, group, byS) {
  const { terrain, means, enemy, ground, mission } = world, { objective, bases } = scene;
  const template = means.resolve(group.templateId, group.level, 'B'), { lengthM: columnM } = columnOf(template);
  const isEnemys = isTheirs(world, scene), marks = marksOf(objective), goal = roadOf(terrain, objective);
  if (!goal) return null;
  const isNear = (p) => marks.some((mark) => distance(p, mark) < FIRES_WITHIN_M);
  for (let i = 0; i < TRIES; i++) {
    const spreadDeg = LATE_SPREAD_DEG[i < TRIES / 2 ? 0 : 1];
    const from = roadPoint(random, terrain, objective, FROM_M, { headingDeg: objective.outDeg, spreadDeg });
    if (!from || !isEnemys(from) || marks.some((mark) => distance(from, mark) < STARTS_OFF_M)) continue;
    if (bases.some((base) => distance(base, from) < STARTS_OFF_M)) continue;
    const path = roadPath(terrain, from, goal, distance(from, goal) * MOST_DETOUR);
    if (!path) continue;
    const { milestones, points, lengthM } = path, stepM = lengthM / (milestones.length - 1);
    // it stops where its road passes closest to the place
    const nearest = milestones.reduce((best, p, k) => (distance(p, objective) < distance(milestones[best], objective) ? k : best), 0);
    const way = startOfPath(points, nearest * stepM), reached = milestones.slice(0, nearest + 1).findIndex(isNear);
    if (reached < 0) continue;
    const drivenM = reached * stepM - columnM;
    // the fastest that keeps it away until then, and no slower than what still looks like a patrol
    const speedKmh = Math.min(KMH.most, Math.floor(drivenM / 1000 / (byS + AFTER_S[0]) * 3600 / HELD_SHARE.road) - SAFE_KMH);
    const comesS = drivenM / 1000 / (speedKmh * HELD_SHARE.road) * 3600;
    if (speedKmh < KMH.least || comesS > byS + AFTER_S[1]) continue;
    if (milestones.slice(0, nearest + 1).some((p) => ground.tooCloseToBase(p, enemy, { marginM: COLUMN_EXTRA_M }))) continue;
    if (!isFreeRoad(way, mission.standing) || !isFreeRoad(way, scene.placed ?? [])) continue;
    const units = unitsOnPath(world, template, way, columnM);
    if (!units) continue;
    const [head] = units, { x, y } = way.at(-1);
    return { ...group, x: head.x, y: head.y, headingDeg: head.headingDeg, units, radiusM: columnM / 2, template, lengthM: nearest * stepM,
      points: template.threatPoints, route: [{ x, y, speedKmh }], road: way, comesS: Math.round(comesS) };
  }
  return null;
}

/** What comes too late: the patrol of the enemy, as light as it can be; null when it had none that year, or when it is too dear. */
export function lateGroup({ means }, budget) {
  const templateId = DEFENCES[means.family].patrol.find((id) => inUse(findTemplate(id, means.tables), means.year));
  const points = templateId && means.resolve(templateId, 'easy', 'B').threatPoints;
  return templateId && points <= budget ? { slot: 'late', templateId, level: 'easy', points } : null;
}

/** The men are on the ground by then, or it is too late: so much after the last of them gets off, when everybody does as was reckoned. */
const SPARE_S = 10 * 60;
/** An hour is given to the five minutes of the clock. */
const ROUND_S = 5 * 60;

/** The same for a flight that keeps its way: its stop, and its other trips, straight there and back. */
function staysAtS(flight, lift) {
  const { PICK, OBJ } = stopsOf(flight), { trips } = flight.lift;
  const onwardS = lift ? distance(lift.from, lift.to) / 1000 / flight.kmh * 3600 : 0;
  return OBJ + (trips - 1) * (PICK + OBJ + 2 * onwardS);
}

/**
 * The hour by which the men have to be on the ground, once the ways are known, and in a hard mission the patrol that is there after it.
 * Nothing of it changes what stands there already.
 * @returns {object} the scene, with `byS` in its story
 */
export function withHour(world, random, scene, forces, flights) {
  const { order } = world, { late: group } = forces, carrying = flights.filter((f) => f.lift && f.part === 'main');
  const staysS = (f) => f.route.points.find(({ name }) => name === 'OBJ')?.waitS ?? staysAtS(f, world.mission.liftOf(f));
  const lastS = (f) => (f.hours?.onStationS ?? f.overS) + staysS(f);
  const latestS = carrying.length ? Math.max(...carrying.map(lastS)) : order.sessionMin * 30;
  const byS = Math.ceil((order.startS + latestS + SPARE_S) / ROUND_S) * ROUND_S - order.startS;
  const told = { ...scene, story: { ...scene.story, byS } };
  if (!group) return told;
  const plan = placeLate(random, world, { ...scene, placed: forces.groups.flatMap(({ units }) => units) }, group, byS);
  if (plan) {
    forces.groups.push(plan);
    forces.points += plan.points;
  } else forces.refused.push({ role: 'late', code: 'NO_ROAD' });
  return told;
}
