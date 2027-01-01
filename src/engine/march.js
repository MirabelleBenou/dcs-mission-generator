/** Interdiction: a column on its way to the front, with its escort. The players meet it on the road, and it has to go on after that. */

import { distance, headingTo } from '../core/geo.js';
import { columnOf, isByRoad, roadOf, roadPath, roadPoint, unitsOnPath } from './column.js';
import { bestLevel, escortFor, leastEscort, objectiveGroups } from './force.js';
import { alongPath, angleBetween, roundM, travel } from './geometry.js';
import { COLUMN_EXTRA_M, ROUND_ABOUT_MIN, SESSION, heldOnRoad } from '../core/limits.js';
import { comesInMin } from '../core/session.js';
import { enemyGround } from './line.js';
import { drawPoint, inReach, isAllowed, ringTouches } from './search.js';
import { ARMED_CLEARANCE_M, armedPlaces, isClearOfTroops, isFreeRoad, nearestM, sharedShare } from './troops.js';

/** Most of the points of a coast are in the sea, and most of a desert has no road: they cost little, and there may be many. */
const TRIES = { points: 3000, ways: 120, ends: 8, decoy: 160, starts: 6 };
/** How far the column comes from, and how far it still has to go, from the place where the players meet it. On an island, less will do. */
const BEFORE_M = { drawn: [24000, 38000], path: [22000, 60000] };
const BEFORE_LATE_M = { drawn: [14000, 38000], path: [13000, 60000] };
const AFTER_M = { drawn: [11000, 18000], path: [10500, 28000] };
const SPREAD_DEG = 60;
const CLOSER_M = 4000;
const BASE_CLEARANCE_M = 8000;
/** Nobody attacks a column among the houses. */
const TOWN_CLEARANCE_M = { usual: 1500, late: 500 };
const CLEARING_M = 300;
/** The road goes on through the meeting place: these two points of it, on each side, are not the same stretch. */
const THROUGH = { stepM: 400, apartM: 250, aroundM: 2000, shortcut: 0.9 };
/** The usual pace first. Another one moves the start along the road, when somebody stands there. */
const PACES_KMH = [40, 36, 44, 32, 28, 48, 24, 20];
const GAP_M = 120;
const SAME_WAY_M = 400;
const WINDING_AT_MOST = 2.5;
/** The place not to reach comes this long after the meeting, at least and at most. */
const GOES_ON_MIN = { least: SESSION.helicopter.overMin, most: 25 };
const MEETING_RADIUS_M = 250;

/**
 * A road that goes to the front through a place within reach of the players, and what drives on it. Where it starts depends on the hour of
 * the players: `startMarch` says it.
 * @returns {object} an objective, at the meeting place; `road` is all that it may drive on
 */
export function searchMarch(world, random, kind, base) {
  const { groups, code } = objectiveGroups(kind, world.budget, world.means, {});
  if (code) return { code, ...(code === 'NOT_IN_SERVICE' && { params: { year: world.means.year } }) };
  let spare = null;
  for (let i = 0; i < TRIES.starts; i++) {
    const way = findWay(world, random, base);
    const found = way.code ? way : columnOn(world, random, { way, kind, groups });
    if (found.code) return spare || found;
    // on some roads, nobody finds a clear stretch to start from, or only one that does not come closer
    const started = startMarch(world, found, arrivalAbout(world, way.meeting, base), base);
    if (started && !started.isAlongTheFront) return found;
    if (started) spare ??= found;
  }
  return spare || { code: 'NO_ROAD' };
}

/** What drives on a way: the column, as heavy as the budget lets it be there, and its escort. */
function columnOn(world, random, { way, kind, groups }) {
  const { x, y } = way.meeting;
  const left = world.budgetAt(way.meeting);
  const [{ templateId, points }] = groups;
  // a lighter column with its escort rather than a heavy one without
  const main = bestLevel(templateId, Math.min(points, left - leastEscort(world.means)), world.means)
    || bestLevel(templateId, Math.min(points, left), world.means);
  if (!main) return { code: 'BUDGET_SPENT' };
  const isTrucks = kind === 'convoy' && random() < 0.5;
  const template = world.means.resolve(main.templateId, main.level, isTrucks ? 'A' : 'B');
  const escort = escortFor(world.means, left - main.points);
  return { x, y, radiusM: MEETING_RADIUS_M, template, escort: escort && { slot: 'escort', ...escort }, way, road: way.points };
}

/** A way for the column, or why there is none. It meets nobody before the players do, nor after: a battle of others is not theirs. */
function findWay(world, random, base) {
  const { terrain, order, mission, ground, enemy } = world;
  const { near } = order.objective;
  const troops = armedPlaces(mission, order.side, world.tables);
  let ways = 0;
  let isBarred = false;
  for (let i = 0; i < TRIES.points && ways < TRIES.ways; i++) {
    const progress = Math.max(i / TRIES.points, ways / TRIES.ways);
    const isLate = progress > 0.5;
    const meeting = roadOf(terrain, drawPoint(random, progress, world, base));
    if (!meeting || !isMeetable(world, meeting, base, near)) continue;
    if (nearestM(meeting, troops) < ARMED_CLEARANCE_M) {
      isBarred = true;
      continue;
    }
    if (!isLate && !near && terrain.roads.coverage(meeting) !== 'fine') continue;
    if (isAmongHouses(terrain, meeting, isLate ? TOWN_CLEARANCE_M.late : TOWN_CLEARANCE_M.usual)) continue;
    if (!isLate && isInWoods(terrain, meeting)) continue;
    const fromM = isLate ? BEFORE_LATE_M : BEFORE_M;
    const away = headingTo(base, meeting);
    const isTheirs = enemyGround(world, meeting);
    const isCloser = (p) => isTheirs(p) && distance(p, base) >= BASE_CLEARANCE_M && distance(p, base) <= distance(meeting, base) - CLOSER_M;
    const from = drawEnd(random, terrain, meeting, fromM.drawn, away, isTheirs);
    const to = from && drawEnd(random, terrain, meeting, AFTER_M.drawn, away + 180, isCloser);
    if (!to) continue;
    ways++;
    const before = roadPath(terrain, from, meeting, fromM.path[1]);
    const after = before && roadPath(terrain, meeting, to, AFTER_M.path[1]);
    if (!after || before.lengthM < fromM.path[0] || after.lengthM < AFTER_M.path[0] || turnsBack(before, after)) continue;
    if (!isLate && !isByRoad(before, after)) continue;
    const isBarredAt = (p) => !isTheirs(p) || ground.tooCloseToBase(p, enemy, { marginM: COLUMN_EXTRA_M });
    if ([...before.milestones, ...after.milestones].some(isBarredAt)) continue;
    // the base may be the nearest to the place that was asked: a road that ends further on may still go by it
    if (after.milestones.some((p) => distance(p, base) < BASE_CLEARANCE_M)) continue;
    const points = [...before.points, ...after.points.slice(1)];
    const way = { meeting, points, meetM: before.lengthM, lengthM: before.lengthM + after.lengthM };
    if (!isOnTheWay(terrain, way) || !isFreeRoad(points, mission.standing)) continue;
    if (!isClearOfTroops(points, troops)) {
      isBarred = true;
      continue;
    }
    if (comesCloser(way, drive(way, arrivalAbout(world, meeting, base), PACES_KMH[0]), base)) return way;
  }
  return { code: isBarred ? 'FRIENDS_ON_THE_WAY' : 'NO_ROAD' };
}

const isAmongHouses = (terrain, p, clearanceM) => terrain.ground(p) === 'town'
  || [CLEARING_M, clearanceM].some((radiusM) => ringTouches(terrain, p, radiusM, 'town'));

/** Trees all around hide a column from those who look for it, and stop their weapons. */
const isInWoods = (terrain, p) => [0, 45, 90, 135, 180, 225, 270, 315]
  .filter((deg) => terrain.ground(travel(p, deg, CLEARING_M)) === 'forest').length > 2;

/** Nobody leaves the main road for a side street to be met there: from just before to just after, the way through is the shortest. */
function isOnTheWay({ roads }, { points, meetM }) {
  const [a, b] = [meetM - THROUGH.aroundM, meetM + THROUGH.aroundM].map((metres) => alongPath(points, metres));
  return roads.path(a, b)?.lengthM > 2 * THROUGH.aroundM * THROUGH.shortcut;
}

/** One end of the way, on a road that lies in that direction. */
function drawEnd(random, terrain, meeting, metres, headingDeg, accept = () => true) {
  for (let i = 0; i < TRIES.ends; i++) {
    const end = roadPoint(random, terrain, meeting, metres, { headingDeg, spreadDeg: SPREAD_DEG });
    if (end && accept(end)) return end;
  }
  return null;
}

/** Where the first vehicle is on the way at the start of the mission, and where nobody has stopped it: at what it holds of its speed. */
function drive({ meetM, lengthM }, arrivalS, speedKmh, theatre) {
  const perS = speedKmh * heldOnRoad(theatre) / 3.6;
  return { headM: meetM - perS * arrivalS, endM: Math.min(lengthM, meetM + perS * GOES_ON_MIN.most * 60), perS };
}

/** Towards the players, and not along the front. */
const comesCloser = ({ points }, { headM, endM }, base) => distance(alongPath(points, endM), base)
  < distance(alongPath(points, Math.max(0, headM)), base) - CLOSER_M;

const arrivalAbout = ({ players }, place, base) => (
  comesInMin({ ...players, startUpMin: players.leavingFrom(base) }, base, place) + ROUND_ABOUT_MIN) * 60;

const isMeetable = (world, meeting, base, near) => isAllowed(world, meeting, base) && (Boolean(near) || inReach(world, meeting, base));

/** Does the road come back the way it came at the meeting place? */
const turnsBack = (before, after) => distance(
  alongPath(before.points, before.lengthM - THROUGH.stepM), alongPath(after.points, THROUGH.stepM),
) < THROUGH.apartM;

/**
 * Puts the column on its road, at the distance that brings it to the meeting place at the hour of the players, at a pace that brings it
 * closer to them if there is one.
 * @param {object} objective what `searchMarch` found
 * @param {number} arrivalS the hour of the players over the meeting place, in seconds from the start
 * @returns {object|null} the objective with its units, and `march`: { meeting, end } with their hours; null when nowhere is clear
 */
export function startMarch(world, objective, arrivalS, base) {
  let alongTheFront = null;
  const { way, template, escort } = objective;
  const guardTemplate = escort && world.means.resolve(escort.templateId, escort.level);
  const guardBehindM = columnOf(template).lengthM + GAP_M;
  const tailM = escort ? guardBehindM + columnOf(guardTemplate).lengthM : columnOf(template).lengthM;
  for (const speedKmh of PACES_KMH) {
    const { headM, endM, perS } = drive(way, arrivalS, speedKmh, world.terrain.theatre);
    if (headM < tailM || endM - way.meetM < perS * GOES_ON_MIN.least * 60) continue;
    const units = unitsOnPath(world, template, way.points, headM);
    const guard = escort && unitsOnPath(world, guardTemplate, way.points, headM - guardBehindM);
    if (!units || (escort && !guard)) continue;
    const end = pointAt(way, endM);
    if (!isWayOfDcs(world.terrain, [units[0], way.meeting, end], [way.meetM - headM, endM - way.meetM])) continue;
    const routeTo = (last) => [{ ...pointAt(way, way.meetM), speedKmh }, { ...last, speedKmh }];
    const started = {
      ...objective, units, headingDeg: units[0].headingDeg, route: routeTo(end),
      guard: escort ? [{ ...escort, ...placedAt(guard), template: guardTemplate, route: routeTo(pointAt(way, endM - guardBehindM)) }] : [],
      march: {
        meeting: { x: objective.x, y: objective.y, atS: arrivalS }, end: { ...end, atS: Math.round(arrivalS + (endM - way.meetM) / perS) },
      },
    };
    if (comesCloser(way, { headM, endM }, base)) return started;
    alongTheFront ??= started;
  }
  return alongTheFront && { ...alongTheFront, isAlongTheFront: true };
}

/** From any place on it, DCS looks for the way again: it has to find the same one, or every hour is wrong; and it cuts across the bends. */
const isWayOfDcs = ({ roads }, stops, lengthsM) => lengthsM.every((metres, i) => {
  const path = roads.path(stops[i], stops[i + 1], { longestM: metres + SAME_WAY_M });
  return path && Math.abs(path.lengthM - metres) < SAME_WAY_M && path.lengthM < WINDING_AT_MOST * distance(stops[i], stops[i + 1]);
});

const pointAt = ({ points }, metres) => {
  const { x, y } = alongPath(points, metres);
  return { x: roundM(x), y: roundM(y) };
};

const placedAt = (units) => ({ x: units[0].x, y: units[0].y, units, radiusM: 0 });

const DECOY_M = { from: [9000, 26000], to: [9000, 20000], path: [18000, 60000], apart: 5000, beside: 500 };
/** Two columns on the same road are one column. */
const DECOY_SHARES_AT_MOST = 0.3;

/** A second column, on another road, that comes to the same front at about the same hour. @returns {object|null} */
export function placeDecoy(random, world, scene, group) {
  const { terrain, ground, means, enemy, mission } = world;
  const { objective: { march, road }, bases, placed = [] } = scene;
  const troops = armedPlaces(mission, world.order.side, world.tables);
  const [head] = scene.objective.units ?? [scene.objective];
  const isTheirs = enemyGround(world, scene.objective);
  const towards = headingTo(march.meeting, march.end);
  const template = means.resolve(group.templateId, group.level, 'B');
  const { lengthM: columnM } = columnOf(template);
  for (let i = 0; i < TRIES.decoy; i++) {
    const from = roadPoint(random, terrain, head, DECOY_M.from);
    const to = from && roadPoint(random, terrain, march.end, DECOY_M.to);
    if (!to || angleBetween(headingTo(from, to), towards) > 70 || distance(to, bases[0]) < BASE_CLEARANCE_M) continue;
    const path = roadPath(terrain, from, to, DECOY_M.path[1]);
    if (!path || path.lengthM < DECOY_M.path[0] || path.lengthM > WINDING_AT_MOST * distance(from, to)) continue;
    if (path.milestones.some((p) => !isTheirs(p) || distance(p, march.meeting) < DECOY_M.apart
      || ground.tooCloseToBase(p, enemy, { marginM: COLUMN_EXTRA_M }))) continue;
    if (road && sharedShare(path.milestones, road, DECOY_M.beside) > DECOY_SHARES_AT_MOST) continue;
    if (![mission.standing, placed].every((those) => isFreeRoad(path.points, those)) || !isClearOfTroops(path.points, troops)) continue;
    const units = unitsOnPath(world, template, path.points, columnM);
    if (!units) continue;
    const speedKmh = Math.round(Math.min(45, Math.max(20, (path.lengthM - columnM) / march.end.atS * 3.6 / heldOnRoad(terrain.theatre))));
    return {
      ...placedAt(units), headingDeg: units[0].headingDeg, radiusM: columnM / 2, template, lengthM: path.lengthM, road: path.points,
      route: [{ ...pointAt(path, path.lengthM), speedKmh }],
    };
  }
  return null;
}
