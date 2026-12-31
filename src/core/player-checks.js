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
import { roadLegs } from './route.js';
import { longestWayM, neededMin, wayLengthM } from './session.js';
import { SILENT_AFTER_S, circleOf, covers, entersAtS, isLongArm, threatOf, underFire } from './threats.js';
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

/** The types of a group whose weapons nobody knows: our tables have nothing of what a mod brings. */
function unknownOf({ category, units }, { threatWeights, vehicles, ships }) {
  if (isAircraft(category)) return [];
  const ofKind = { vehicle: vehicles, ship: ships }[category]?.types ?? {},
    isKnown = (type) => Object.hasOwn(threatWeights.units, type) || Object.hasOwn(ofKind, type);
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

const along = (a, b, share) => ({ x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share });

/** How far along a segment is the point that is closest to a place, from 0 to 1. */
export function shareOf(a, b, place) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  return Math.min(1, Math.max(0, ((place.x - a.x) * dx + (place.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
}

/** The way of an objective that drives, with the group; or null. */
function wayOf(state) {
  const { objective } = state.meta,
    group = objective?.group && groupById(state, objective.group);
  return group?.route.length > 1 ? { group, way: group.route } : null;
}

/** The point of a line that is closest to a place, with how much of the line is behind it, from 0 to 1. */
function closestOn(points, place) {
  let best = { away: Infinity },
    doneM = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]],
      share = shareOf(a, b, place),
      at = along(a, b, share),
      away = distance(at, place);
    if (away < best.away) best = { ...at, away, doneM: doneM + distance(a, b) * share };
    doneM += distance(a, b);
  }
  return { x: best.x, y: best.y, away: best.away, share: doneM ? best.doneM / doneM : 0 };
}

/**
 * Where a flight finds the objective. One that drives is met on its way: where that way comes closest to a point of the flight, on the leg
 * `leg`, `share` of it behind; `rolls` is then its site, which is no longer where it started. With a terrain, a column is looked for on its
 * road, which may bend kilometres away from the straight line between two points.
 */
export function meetingPlace(state, { route }, terrain = null) {
  const { group, way } = wayOf(state) ?? {};
  if (!way) return objectivePlace(state);
  const lines = roadLegs(way, terrain).map(({ points }, leg) => points ?? [way[leg], way[leg + 1]]);
  const meetings = route.slice(1).flatMap((point) => lines.map((points, leg) => ({ ...closestOn(points, point), leg })));
  const { away, ...place } = meetings.reduce((best, one) => (one.away < best.away ? one : best), {
    ...objectivePlace(state),
    away: Infinity,
  });
  return { ...place, rolls: siteOf(group) };
}

/** What the last draw noted of the flights that it set to work together: `{ slot, name, targetId? }`, or nothing. */
const teamIn = ({ meta }) => {
  const flights = meta.generator?.summary?.package?.flights;
  return Array.isArray(flights) ? flights.filter(Boolean) : [];
};
const isPartOf = ({ name, meta }, part) => part.name === name || (Boolean(meta?.slot) && part.slot === meta.slot);

/**
 * What a flight goes for: the group that is its own in a team, as long as it is there; else the objective, where it is met. `silent`: the
 * sites that others of the team hunt, `{ site, fromS }`, and from when they no longer count for those who come behind.
 */
function goalOf(state, flight, terrain) {
  const parts = teamIn(state),
    part = parts.find((one) => isPartOf(flight, one)),
    isObjective = part?.targetId === state.meta.objective?.group,
    own = Number.isInteger(part?.targetId) && !isObjective && groupById(state, part.targetId),
    met = meetingPlace(state, flight, terrain),
    // a column that drives is met on its way by the others: where it starts, it is no danger to this one either
    place = own ? { x: own.x, y: own.y, rolls: met?.rolls } : met;
  const silent = !part || part.role === 'sead' ? [] : parts.filter(({ role }) => role === 'sead').flatMap((one) => huntedBy(state, one));
  return place && silent.length ? { ...place, silent } : place;
}

/** The site that a flight keeps silent from its racetrack, as long as both are there. */
function huntedBy(state, { targetId, onStationS, atS }) {
  const hunted = Number.isInteger(targetId) && groupById(state, targetId);
  return hunted && atS === undefined && Number.isFinite(onStationS) ? [{ site: siteOf(hunted), fromS: onStationS + SILENT_AFTER_S }] : [];
}

/** The way of a flight with its hours, the wait on the ground left out: `entersAtS` asks for it. */
export function flownWay([start, first, ...more]) {
  if (!first) return [];
  const { x, y } = start;
  return [{ x, y, etaS: first.etaS - distance(start, first) / 1000 / Math.max(1, first.speedKmh) * 3600 }, first, ...more];
}

/** The flights of players with those of the AI that work with them: together they bear more, and hunt what the others cannot. */
function withTheirs(state, own) {
  const parts = teamIn(state),
    isInTeam = (group) => parts.some((part) => isPartOf(group, part)),
    isOurs = ({ side, category, players }) => side === own[0].side && isAircraft(category) && !players;
  return own.some(isInTeam) ? [...own, ...groups(state).filter((group) => isOurs(group) && isInTeam(group))] : own;
}

/** Where a meeting place has gone when the objective, or its way, has moved: at the same part of the way. Null when nobody can say. */
export function meetingMoved(state, { leg, share }) {
  if (leg === undefined) return objectivePlace(state);
  const { way = [] } = wayOf(state) ?? {};
  return way.length > leg + 1 ? along(way[leg], way[leg + 1], share) : null;
}

const answers = new WeakMap();

/** What a flight meets, worked out once, for as long as neither it, nor the enemies, nor the place where it finds the objective changes. */
function answered(question, flight, enemies, objective) {
  const at = objective && `${objective.x} ${objective.y} ${objective.rolls} ${JSON.stringify(objective.silent)}`;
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
function metBy({ state, terrain }, enemies, flights) {
  const met = new Set(flights.flatMap((flight) => answered(metByOne, flight, enemies, goalOf(state, flight, terrain))));
  return enemies.filter((arms) => met.has(arms));
}

const sidesOf = (flights) => ['blue', 'red'].map((side) => ({ side, own: flights.filter((flight) => flight.side === side) }));
const bySide = (ctx, find) => sidesOf(ctx.flights).flatMap(({ side, own }) => (own.length ? find(own, enemiesOf(ctx, side), side) : []));
const namesOf = (arms) => arms.map(({ group }) => group.name);

const eachFlight = (ctx, question) =>
  bySide(ctx, (own, enemies) => own.flatMap((flight) => answered(question, flight, enemies, goalOf(ctx.state, flight, ctx.terrain))));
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
const eachFlightWith = (ctx, question, strangers) => [...eachFlight(ctx, question), ...strange(eachFlight(ctx, strangers))];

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
    way = flownWay(flight.route),
    isSilent = ({ group, reach }) =>
      objective?.silent?.some(({ site, fromS }) => site === siteOf(group) && entersAtS(way, reach) >= fromS),
    near = nearLegs(enemies, legs).filter((arms) => siteOf(arms.group) !== objective?.rolls && !isSilent(arms)),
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
function unjudged({ state, terrain, tables }, own, enemies, met) {
  const strangers = own.flatMap((flight) => answered(strangersOnWay, flight, enemies, goalOf(state, flight, terrain))),
    flights = met.length ? own.map((flight) => ({ unknown: unknownAircraft(flight, tables), refs: [groupRef(flight)] })) : [];
  return { strangers: strange(strangers), flights: flights.filter(({ unknown }) => unknown.length) };
}

/** More on their way and at the objective than the players can bear: the points of the enemy, against the budget of the generator. */
export function tooMuchThreat(ctx) {
  const { state, tables } = ctx,
    { difficulty = 'normal' } = state.meta.generator?.order ?? {},
    level = Object.hasOwn(tables.threatWeights.difficulty, difficulty) ? difficulty : 'normal';
  return bySide(ctx, (own, enemies) => {
    const met = metBy(ctx, enemies, own).filter(({ points }) => points > 0),
      { strangers, flights } = unjudged(ctx, own, enemies, met);
    if (flights.length) return [...flights, ...strangers];
    const sum = (arms) => Math.round(arms.reduce((total, { points }) => total + points, 0)),
      points = sum(met.filter(({ group }) => group.category !== 'ship')),
      atSea = sum(met.filter(({ group }) => group.category === 'ship')),
      budget = threatBudget(typesOf(withTheirs(state, own)), {}, level, tables);
    const params = { points, budget, ...(atSea && { why: 'atSea', atSea }) };
    return points + atSea > budget ? [{ params, refs: met.map(({ group }) => groupRef(group)) }] : strangers;
  });
}

/** Missiles of medium range or more, and no aircraft that can hunt their radar. */
export function noOneForSam(ctx) {
  return bySide(ctx, (own, enemies) => {
    if (canSuppress(typesOf(withTheirs(ctx.state, own)), {}, ctx.tables)) return [];
    const sites = metBy(ctx, enemies, own).filter(({ rangeM }) => rangeM > MEDIUM_RANGE_M),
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
        { type } = flight.units[0],
        pace = { ...aircraftFacts(type, tables, flight.category), type, count: flight.units.length };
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
const AWAY = ['cap', 'sead'];

/** A flight that strikes, and whose way passes far from the objective; or the nearest of the players when none of them goes there. */
export function objectiveOffRoute({ state, terrain, flights }) {
  const { side } = groupById(state, state.meta.objective.group) ?? {};
  const ways = flights
    .filter((flight) => flight.route.length > 1 && flight.side !== side) // its own side defends it
    .map((flight) => {
      const objective = goalOf(state, flight, terrain);
      const distanceM = Math.round(Math.min(...flight.route.slice(1).map((point) => distance(point, objective))));
      const role = roleOf(flight.task);
      // the draw gave it a zone of its own: nobody need say that it stands elsewhere
      const isAway = AWAY.includes(role) && flight.meta?.source === 'generated';
      return { flight, distanceM, strikes: STRIKES.includes(role), isAway };
    });
  const far = ways.filter(({ distanceM }) => distanceM > OFF_ROUTE_M),
    said = ({ flight, distanceM }, more) => ({ params: { ...more, name: flight.name, distanceM }, refs: [groupRef(flight)] });
  if (far.some(({ strikes }) => strikes)) return far.filter(({ strikes }) => strikes).map((way) => said(way));
  // a flight that keeps the sky or hunts radars stands elsewhere: that says why nobody goes there
  if (!ways.length || far.length < ways.length || far.some(({ isAway }) => isAway)) return [];
  return [
    said(
      far.reduce((a, b) => (b.distanceM < a.distanceM ? b : a)),
      { why: 'nobody' },
    ),
  ];
}

/** Helicopters of players in a wind that they can hardly hold, as it blows on their base. */
export function helicopterWind({ state, flights, terrain }) {
  const { speedKmh } = weatherOnBase(state, terrain).winds[0],
    own = flights.filter(({ category }) => category === 'helicopter');
  return own.length && speedKmh > HELICOPTER_WIND_KMH ? [{ params: { speedKmh: Math.round(speedKmh) }, refs: own.map(groupRef) }] : [];
}
