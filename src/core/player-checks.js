/**
 * What waits for the players: the fire over their base and their way, more of it than they can bear, a way that is too long, the wind. In
 * the form of the other checks, `[{ params, refs }]`, and by the rules of the generator (`threats.js`, `budget.js`, `limits.js`): what it
 * draws is never called wrong here.
 */
import { canSuppress, rangeOf, threatBudget } from './budget.js';
import { distance, lengthInCircle, pathLength } from './geo.js';
import { isAircraft } from './kinds.js';
import {
  BRUSH_M,
  CONCERNS_WITHIN_M,
  FUEL_ON_THE_WAY,
  HELICOPTER_WIND_KMH,
  MEDIUM_RANGE_M,
  OFF_ROUTE_M,
  TIME_ON_TARGET_MIN,
} from './limits.js';
import { circleOf, covers, isLongArm, threatOf, underFire } from './threats.js';
import { roleOf } from './tasks.js';
import { groupById, groups } from './views.js';
import { weatherOnBase } from './weather-base.js';

const groupRef = ({ id }) => ({ kind: 'group', id });
const other = (side) => (side === 'blue' ? 'red' : 'blue');

/** The flights of players to look at: all of them as soon as one was put or changed here, or as anything was. */
export function playerFlights(all) {
  return all.some(({ meta }) => meta) ? all.filter((group) => group.players > 0 && isAircraft(group.category) && !group.dead) : [];
}

const threats = new WeakMap();

/** What a group can do to the players: its points, and the circle of each unit that reaches far. Kept until the group changes. */
function armsOf(group, tables, isAsPlaced) {
  const last = threats.get(group);
  if (last && last.tables === tables && last.isAsPlaced === isAsPlaced) return last.arms;
  const { points, rangeM, radiusM } = threatOf(group, isAsPlaced, tables);
  const circles = group.units
    .map((unit) => ({ x: unit.x, y: unit.y, rangeM: rangeOf([unit], tables) }))
    .filter((unit) => isLongArm(unit.rangeM))
    .map(circleOf);
  const arms = { group, points, rangeM, reach: circleOf({ x: group.x, y: group.y, rangeM, radiusM }), circles };
  threats.set(group, { tables, isAsPlaced, arms });
  return arms;
}

const siteOf = ({ id, meta }) => meta?.site ?? id;

const lists = new WeakMap(),
  lastLists = new WeakMap();

/** Those who fire at a side, worked out once for a state; the same list as for the state before when none of them has changed. */
function enemiesOf(ctx, side) {
  const { state, tables } = ctx,
    known = lists.get(state) ?? {},
    last = lastLists.get(tables) ?? {};
  if (known[side]?.tables === tables) return known[side].enemies;
  const found = findEnemies(ctx, side),
    before = last[side] ?? [];
  const enemies = found.length === before.length && found.every((arms, i) => arms === before[i]) ? before : found;
  lists.set(state, { ...known, [side]: { tables, enemies } });
  lastLists.set(tables, { ...last, [side]: enemies });
  return enemies;
}

/** If neither they nor the flights came here by our hand, what they do to one another is not our affair. */
function findEnemies({ state, tables, flights }, side) {
  const all = groups(state),
    everyone = flights.some(({ meta }) => meta),
    changed = new Set(all.filter(({ meta }) => meta?.touched).map(siteOf));
  return all
    .filter((group) => group.side === other(side) && group.category !== 'static' && !group.dead && (everyone || group.meta))
    .map((group) => armsOf(group, tables, Boolean(group.meta) && !changed.has(siteOf(group))))
    .filter(({ points, rangeM }) => points > 0 || rangeM > 0);
}

/** The place of the objective, or null. */
export function objectivePlace(state) {
  const { objective, targets } = state.meta,
    found = objective && (objective.group ? groupById(state, objective.group) : targets.find(({ id }) => id === objective.target));
  return found ? { x: found.x, y: found.y } : null;
}

/** The point of a segment that is closest to a place. */
export function closestOn(a, b, place) {
  const [dx, dy] = [b.x - a.x, b.y - a.y],
    share = ((place.x - a.x) * dx + (place.y - a.y) * dy) / (dx * dx + dy * dy || 1),
    kept = Math.min(1, Math.max(0, share));
  return { x: a.x + dx * kept, y: a.y + dy * kept };
}

/**
 * Where a flight finds the objective. One that drives is met on its way: where that way comes closest to a point of the flight; `rolls` is
 * then its site, which is no longer where it started.
 */
function meetingPlace(state, { route }) {
  const { objective } = state.meta,
    group = objective?.group && groupById(state, objective.group),
    way = group?.route ?? [];
  if (way.length < 2) return objectivePlace(state);
  const meetings = route
    .slice(1)
    .flatMap((point) => way.slice(1).map((to, i) => closestOn(way[i], to, point)).map((at) => ({ at, away: distance(at, point) })));
  const { at } = meetings.reduce((best, one) => (one.away < best.away ? one : best), { at: objectivePlace(state), away: Infinity });
  return { ...at, rolls: siteOf(group) };
}

const answers = new WeakMap();

/** What a flight meets, worked out once, for as long as neither it, nor the enemies, nor the place where it finds the objective changes. */
function answered(question, flight, enemies, objective) {
  const at = objective && `${objective.x} ${objective.y} ${objective.rolls}`;
  let last = answers.get(flight);
  if (last?.enemies !== enemies || last.at !== at) answers.set(flight, (last = { enemies, at, said: new Map() }));
  if (!last.said.has(question)) last.said.set(question, question(flight, enemies, objective));
  return last.said.get(question);
}

function metByOne({ route }, enemies, objective) {
  const places = objective ? [...route, objective] : route;
  return enemies.filter(({ reach }) => places.some((place) => covers(reach, place, CONCERNS_WITHIN_M)));
}

/** Those that some players would meet: near the objective, over their base or over their way. */
function metBy(state, enemies, flights) {
  const met = new Set(flights.flatMap((flight) => answered(metByOne, flight, enemies, meetingPlace(state, flight))));
  return enemies.filter((arms) => met.has(arms));
}

const sidesOf = (flights) => ['blue', 'red'].map((side) => ({ side, own: flights.filter((flight) => flight.side === side) }));
const bySide = (ctx, find) => sidesOf(ctx.flights).flatMap(({ side, own }) => (own.length ? find(own, enemiesOf(ctx, side), side) : []));
const namesOf = (arms) => arms.map(({ group }) => group.name);

const eachFlight = (ctx, question) =>
  bySide(ctx, (own, enemies) => own.flatMap((flight) => answered(question, flight, enemies, meetingPlace(ctx.state, flight))));
const refsOf = (flight, arms) => [flight, ...arms.map(({ group }) => group)].map(groupRef);

/** A flight that starts within the range of something. */
export const baseUnderFire = (ctx) => eachFlight(ctx, fireOnStart);

function fireOnStart(flight, enemies) {
  const over = enemies.filter(({ reach, circles }) => covers(reach, flight) && circles.some((circle) => covers(circle, flight)));
  return over.length ? [{ params: { name: flight.name, by: namesOf(over) }, refs: refsOf(flight, over) }] : [];
}

/** The legs of a route; the attack is the leg to the objective, and the one that leaves it. */
function legsOf(route, objective) {
  const isThere = (point) => Boolean(objective) && distance(point, objective) < OFF_ROUTE_M;
  return route.slice(1).map((to, i) => ({ from: route[i], to, isAttack: isThere(route[i]) || isThere(to) }));
}

/** Those that reach a way at all: the slow questions are for them. */
const nearLegs = (enemies, legs) =>
  enemies.filter(({ circles, reach }) => circles.length && legs.some(({ from, to }) => lengthInCircle(from, to, reach, reach.reachM) > 0));

/** How far a flight goes under fire without need: what covers the objective is met there, whatever the way. */
export const routeUnderFire = (ctx) => eachFlight(ctx, fireOnWay);

function fireOnWay(flight, enemies, objective) {
  const legs = legsOf(flight.route, objective),
    near = nearLegs(enemies, legs).filter(({ group }) => siteOf(group) !== objective?.rolls),
    fire = (arms) => arms.flatMap(({ circles }) => circles),
    distanceM = Math.round(underFire(legs, fire(near), objective).avoidableM);
  if (distanceM <= BRUSH_M) return [];
  const by = near.filter((arms) => underFire(legs, fire([arms]), objective).avoidableM > BRUSH_M);
  return [{ params: { name: flight.name, distanceM, by: namesOf(by) }, refs: refsOf(flight, by) }];
}

const typesOf = (own) => own.map(({ units, category }) => ({ type: units[0].type, count: units.length, category }));

/** More on their way and at the objective than the players can bear: the points of the enemy, against the budget of the generator. */
export function tooMuchThreat(ctx) {
  const { state, tables } = ctx,
    { difficulty = 'normal' } = state.meta.generator?.order ?? {},
    level = Object.hasOwn(tables.threatWeights.difficulty, difficulty) ? difficulty : 'normal';
  return bySide(ctx, (own, enemies) => {
    const met = metBy(state, enemies, own).filter(({ points }) => points > 0),
      points = Math.round(met.reduce((sum, arms) => sum + arms.points, 0)),
      budget = threatBudget(typesOf(own), {}, level, tables);
    return points > budget ? [{ params: { points, budget }, refs: met.map(({ group }) => groupRef(group)) }] : [];
  });
}

/** Missiles of medium range or more, and no aircraft that can hunt their radar. */
export function noOneForSam(ctx) {
  return bySide(ctx, (own, enemies) => {
    const sites = metBy(ctx.state, enemies, own).filter(({ rangeM }) => rangeM > MEDIUM_RANGE_M);
    if (!sites.length || canSuppress(typesOf(own), {}, ctx.tables)) return [];
    return [{ params: { names: namesOf(sites) }, refs: sites.map(({ group }) => groupRef(group)) }];
  });
}

/** How long a way takes. A flight whose first point has an hour waits for it on the ground: that leg takes its time at the next speed. */
function minutesOf([start, first, next, ...more]) {
  const end = more.at(-1) ?? next ?? first;
  if (!next || !first.timeLocked) return Math.round((end.etaS - start.etaS) / 60);
  return Math.round((distance(start, first) / 1000 / Math.max(1, next.speedKmh)) * 60 + (end.etaS - first.etaS) / 60);
}

/** A way that is longer than the session, or than the fuel. */
export function tooFar({ state, tables, flights }) {
  const { sessionMin } = state.meta.generator?.order ?? {};
  return flights
    .filter(({ route }) => route.length > 1)
    .flatMap((flight) => {
      const { rangeKm = null } = tables.threatWeights.aircraft[flight.units[0].type] ?? {},
        lengthM = Math.round(pathLength(flight.route)),
        minutes = minutesOf(flight.route);
      const said = (why, params) => [{ params: { why, name: flight.name, ...params }, refs: [groupRef(flight)] }];
      if (rangeKm && lengthM > rangeKm * 1000 * FUEL_ON_THE_WAY) return said('fuel', { lengthM, rangeM: rangeKm * 1000 });
      return sessionMin && minutes + TIME_ON_TARGET_MIN > sessionMin ? said('time', { minutes, sessionMin }) : [];
    });
}

/** The roles that go to the objective. */
const STRIKES = ['strike', 'cas'];

/** A flight that strikes, and whose way passes far from the objective. */
export function objectiveOffRoute({ state, flights }) {
  if (!objectivePlace(state)) return [];
  return flights
    .filter(({ route, task }) => route.length > 1 && STRIKES.includes(roleOf(task)))
    .flatMap((flight) => {
      const objective = meetingPlace(state, flight);
      const distanceM = Math.round(Math.min(...flight.route.slice(1).map((point) => distance(point, objective))));
      return distanceM > OFF_ROUTE_M ? [{ params: { name: flight.name, distanceM }, refs: [groupRef(flight)] }] : [];
    });
}

/** Helicopters of players in a wind that they can hardly hold, as it blows on their base. */
export function helicopterWind({ state, flights, terrain }) {
  const { speedKmh } = weatherOnBase(state, terrain).winds[0],
    own = flights.filter(({ category }) => category === 'helicopter');
  return own.length && speedKmh > HELICOPTER_WIND_KMH ? [{ params: { speedKmh: Math.round(speedKmh) }, refs: own.map(groupRef) }] : [];
}
