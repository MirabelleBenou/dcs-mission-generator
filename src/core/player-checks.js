/**
 * What waits for the players: the fire over their base and their way, more of it than they can bear, a way that is too long, the wind. In
 * the form of the other checks, `[{ params, refs }]`, and by the rules of the generator (`threats.js`, `budget.js`, `limits.js`): what it
 * draws is never called wrong here. What our tables do not know is given as `{ unknown, refs }`: nobody can say then that all is well.
 */
import { aircraftFacts, canSuppress, rangeOf, threatBudget } from './budget.js';
import { distance, lengthInCircle } from './geo.js';
import { isAircraft } from './kinds.js';
import {
  BRUSH_M,
  CONCERNS_WITHIN_M,
  FUEL_ON_THE_WAY,
  HELICOPTER_WIND_KMH,
  MEDIUM_RANGE_M,
  OFF_ROUTE_M,
} from './limits.js';
import { longestWayM, neededMin, wayLengthM } from './session.js';
import { circleOf, covers, isLongArm, threatOf, underFire } from './threats.js';
import { roleOf } from './tasks.js';
import { groupById, groups, weather } from './views.js';

const groupRef = ({ id }) => ({ kind: 'group', id });
const other = (side) => (side === 'blue' ? 'red' : 'blue');

/** The flights of players to look at: all of them as soon as one was put or changed here, or as anything was. */
export function playerFlights(all) {
  return all.some(({ meta }) => meta) ? all.filter((group) => group.players > 0 && isAircraft(group.category) && !group.dead) : [];
}

const threats = new WeakMap();

/** The types of a group whose weapons nobody knows: our tables have no ship, and none of what a mod brings. */
function unknownOf({ category, units }, { threatWeights, vehicles }) {
  if (isAircraft(category)) return [];
  const isKnown = (type) => Object.hasOwn(threatWeights.units, type) || (category === 'vehicle' && Object.hasOwn(vehicles.types, type));
  return [...new Set(units.map(({ type }) => type))].filter((type) => !isKnown(type));
}

/** The longest range of our tables: what they do not know is not thought to reach further. */
const longestM = ({ threatWeights }) => Math.max(...Object.values(threatWeights.units).map(({ rangeM = 0 }) => rangeM));

/**
 * What a group can do to the players: its points, and the circle of each unit that reaches far; `unknown`, its types that nobody knows, and
 * `mayReach`, how far they may. Kept until the group changes.
 */
function armsOf(group, tables, isAsPlaced) {
  const last = threats.get(group);
  if (last && last.tables === tables && last.isAsPlaced === isAsPlaced) return last.arms;
  const { points, rangeM, radiusM } = threatOf(group, isAsPlaced, tables);
  const circles = group.units
    .map((unit) => ({ x: unit.x, y: unit.y, rangeM: rangeOf([unit], tables) }))
    .filter((unit) => isLongArm(unit.rangeM))
    .map(circleOf);
  const { x, y } = group,
    unknown = unknownOf(group, tables),
    mayReach = unknown.length ? circleOf({ x, y, rangeM: longestM(tables), radiusM }) : null;
  const arms = { group, points, rangeM, reach: circleOf({ x, y, rangeM, radiusM }), circles, unknown, mayReach };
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
    .filter(({ points, rangeM, unknown }) => points > 0 || rangeM > 0 || unknown.length > 0);
}

/** The place of the objective, or null. */
export function objectivePlace(state) {
  const { objective, targets } = state.meta,
    found = objective && (objective.group ? groupById(state, objective.group) : targets.find(({ id }) => id === objective.target));
  return found ? { x: found.x, y: found.y } : null;
}

const answers = new WeakMap();

/** What a flight meets, worked out once, for as long as neither it, nor the enemies, nor the objective changes. */
function answered(question, flight, enemies, objective) {
  const at = objective && `${objective.x} ${objective.y}`;
  let last = answers.get(flight);
  if (last?.enemies !== enemies || last.at !== at) answers.set(flight, (last = { enemies, at, said: new Map() }));
  if (!last.said.has(question)) last.said.set(question, question(flight, enemies, objective));
  return last.said.get(question);
}

const metOnWay = ({ route }, enemies) => enemies.filter(({ reach }) => route.some((point) => covers(reach, point, CONCERNS_WITHIN_M)));

/** Those that some players would meet: near the objective, over their base or over their way. */
function metBy(enemies, flights, objective) {
  const met = new Set(flights.flatMap((flight) => answered(metOnWay, flight, enemies, objective)));
  return enemies.filter((arms) => met.has(arms) || (objective && covers(arms.reach, objective, CONCERNS_WITHIN_M)));
}

const sidesOf = (flights) => ['blue', 'red'].map((side) => ({ side, own: flights.filter((flight) => flight.side === side) }));
const bySide = (ctx, find) => sidesOf(ctx.flights).flatMap(({ side, own }) => (own.length ? find(own, enemiesOf(ctx, side), side) : []));
const namesOf = (arms) => arms.map(({ group }) => group.name);

const eachFlight = (ctx, question) => {
  const objective = objectivePlace(ctx.state);
  return bySide(ctx, (own, enemies) => own.flatMap((flight) => answered(question, flight, enemies, objective)));
};
const refsOf = (flight, arms) => [flight, ...arms.map(({ group }) => group)].map(groupRef);

/** Enemies of which nobody knows whether they reach the players: once each. */
const strange = (arms) => [...new Set(arms)].map(({ group, unknown }) => ({ unknown, refs: [groupRef(group)] }));

const strangersAtStart = (flight, enemies) => enemies.filter(({ mayReach }) => mayReach && covers(mayReach, flight));

function strangersOnWay(flight, enemies, objective) {
  const legs = legsOf(flight.route, objective),
    isMet = (circle) => covers(circle, flight) || legs.some(({ from, to }) => lengthInCircle(from, to, circle, circle.reachM) > 0);
  return enemies.filter(({ mayReach }) => mayReach && isMet(mayReach));
}

/** What a question finds for each flight of players, and the strangers that it could not judge. */
function eachFlightWith(ctx, question, strangers) {
  const objective = objectivePlace(ctx.state),
    met = bySide(ctx, (own, enemies) => own.flatMap((flight) => answered(strangers, flight, enemies, objective)));
  return [...eachFlight(ctx, question), ...strange(met)];
}

/** A flight that starts within the range of something. */
export const baseUnderFire = (ctx) => eachFlightWith(ctx, fireOnStart, strangersAtStart);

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
export const routeUnderFire = (ctx) => eachFlightWith(ctx, fireOnWay, strangersOnWay);

function fireOnWay(flight, enemies, objective) {
  const legs = legsOf(flight.route, objective),
    near = nearLegs(enemies, legs),
    fire = (arms) => arms.flatMap(({ circles }) => circles),
    distanceM = Math.round(underFire(legs, fire(near), objective).avoidableM);
  if (distanceM <= BRUSH_M) return [];
  const by = near.filter((arms) => underFire(legs, fire([arms]), objective).avoidableM > BRUSH_M);
  return [{ params: { name: flight.name, distanceM, by: namesOf(by) }, refs: refsOf(flight, by) }];
}

const typesOf = (own) => own.map(({ units, category }) => ({ type: units[0].type, count: units.length, category }));

/** The types of a flight that our table of the players' aircraft does not have. */
const unknownAircraft = ({ units }, { threatWeights: { aircraft } }) =>
  [...new Set(units.map(({ type }) => type))].filter((type) => !Object.hasOwn(aircraft, type));

/** What nobody can judge of what these flights meet: enemies, and the flights themselves when there is something to meet. */
function unjudged({ state, tables }, own, enemies, met) {
  const objective = objectivePlace(state),
    strangers = own.flatMap((flight) => answered(strangersOnWay, flight, enemies, objective)),
    flights = met.length ? own.map((flight) => ({ unknown: unknownAircraft(flight, tables), refs: [groupRef(flight)] })) : [];
  return { strangers: strange(strangers), flights: flights.filter(({ unknown }) => unknown.length) };
}

/** More on their way and at the objective than the players can bear: the points of the enemy, against the budget of the generator. */
export function tooMuchThreat(ctx) {
  const { state, tables } = ctx,
    { difficulty = 'normal' } = state.meta.generator?.order ?? {},
    level = Object.hasOwn(tables.threatWeights.difficulty, difficulty) ? difficulty : 'normal';
  return bySide(ctx, (own, enemies) => {
    const met = metBy(enemies, own, objectivePlace(state)).filter(({ points }) => points > 0),
      { strangers, flights } = unjudged(ctx, own, enemies, met);
    if (flights.length) return [...flights, ...strangers];
    const points = Math.round(met.reduce((sum, arms) => sum + arms.points, 0)),
      budget = threatBudget(typesOf(own), {}, level, tables);
    return points > budget ? [{ params: { points, budget }, refs: met.map(({ group }) => groupRef(group)) }] : strangers;
  });
}

/** Missiles of medium range or more, and no aircraft that can hunt their radar. */
export function noOneForSam(ctx) {
  return bySide(ctx, (own, enemies) => {
    if (canSuppress(typesOf(own), {}, ctx.tables)) return [];
    const sites = metBy(enemies, own, objectivePlace(ctx.state)).filter(({ rangeM }) => rangeM > MEDIUM_RANGE_M),
      { strangers, flights } = unjudged(ctx, own, enemies, sites);
    if (flights.length || !sites.length) return [...flights, ...strangers];
    return [{ params: { names: namesOf(sites) }, refs: sites.map(({ group }) => groupRef(group)) }];
  });
}

/** A way that is longer than the fuel lets, or than the session, or than anybody flies: `minutes` is the session that it would take. */
export function tooFar({ state, tables, flights }) {
  const { sessionMin } = state.meta.generator?.order ?? {};
  return flights
    .filter(({ route }) => route.length > 1)
    .flatMap((flight) => {
      const { aircraft } = tables.threatWeights,
        unknown = unknownAircraft(flight, tables),
        rangeKm = Math.min(...flight.units.map(({ type }) => aircraft[type]?.rangeKm ?? Infinity)),
        lengthM = wayLengthM(flight.route),
        pace = aircraftFacts(flight.units[0].type, tables, flight.category);
      const refs = [groupRef(flight)],
        said = (why, params) => [{ params: { why, name: flight.name, ...params }, refs }];
      if (lengthM > rangeKm * 1000 * FUEL_ON_THE_WAY) return said('fuel', { lengthM, rangeM: rangeKm * 1000 });
      if (sessionMin && lengthM > longestWayM(pace, sessionMin)) {
        const minutes = neededMin(pace, lengthM);
        return minutes === null ? said('distance', { lengthM }) : said('time', { lengthM, minutes, sessionMin });
      }
      return unknown.length ? [{ unknown, refs }] : [];
    });
}

/** The roles that go to the objective. */
export const STRIKES = ['strike', 'cas'];

/** A flight that strikes, and whose way passes far from the objective; or the nearest of the players when none of them goes there. */
export function objectiveOffRoute({ state, flights }) {
  const objective = objectivePlace(state),
    { side } = groupById(state, state.meta.objective.group) ?? {};
  const ways = flights
    .filter((flight) => flight.route.length > 1 && flight.side !== side) // its own side defends it
    .map((flight) => {
      const distanceM = Math.round(Math.min(...flight.route.slice(1).map((point) => distance(point, objective))));
      return { flight, distanceM, strikes: STRIKES.includes(roleOf(flight.task)) };
    });
  const far = ways.filter(({ distanceM }) => distanceM > OFF_ROUTE_M),
    said = ({ flight, distanceM }, more) => ({ params: { ...more, name: flight.name, distanceM }, refs: [groupRef(flight)] });
  if (far.some(({ strikes }) => strikes)) return far.filter(({ strikes }) => strikes).map((way) => said(way));
  if (!ways.length || far.length < ways.length) return [];
  return [
    said(
      far.reduce((a, b) => (b.distanceM < a.distanceM ? b : a)),
      { why: 'nobody' },
    ),
  ];
}

/** Helicopters of players in a wind that they can hardly hold. */
export function helicopterWind({ state, flights }) {
  const { speedKmh } = weather(state).winds[0],
    own = flights.filter(({ category }) => category === 'helicopter');
  return own.length && speedKmh > HELICOPTER_WIND_KMH ? [{ params: { speedKmh: Math.round(speedKmh) }, refs: own.map(groupRef) }] : [];
}
