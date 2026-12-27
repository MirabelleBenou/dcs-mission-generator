/** The generator: from an order to a batch of operations. It changes nothing by itself. */

import { distance } from '../core/geo.js';
import { clock } from '../core/views.js';
import { baseInSession, candidateBases } from './bases.js';
import { placeDefence, placeSecond } from './defence.js';
import { clearLastDraw } from './clean.js';
import { furnishAirfield } from './airfield.js';
import { placeFighters } from './fighters.js';
import { chooseApproach, flownM, isOverFriends, routeFlights, settleFlights } from './flights.js';
import { chooseForce, fighterPoints } from './force.js';
import { placeFriends } from './friends.js';
import { drawFront, withFront } from './front.js';
import { GENRES } from './genres.js';
import { givenScene } from './given.js';
import { createGround } from './ground.js';
import { BRUSH_M, FAR_FROM_ASKED_M, SESSION } from '../core/limits.js';
import { longestWayM, neededMin } from '../core/session.js';
import { placeDecoy } from './march.js';
import { kindOfSlot, missionName } from './names.js';
import { chooseScene } from './objective.js';
import { noteDraw, writeOperations } from './operations.js';
import { isInPeriod, readOrder } from './order.js';
import { createRandom } from './random.js';
import { placeColumn } from './roads.js';
import { settleStory, timeFlights, waitForFlights } from './story.js';
import { circleOf, covers, isLongArm } from '../core/threats.js';
import { whyObjective } from './why.js';
import { createWorld } from './world.js';

/** The stage that places each sort of group; every other one is a defence. */
const PLACERS = { patrol: placeColumn, convoy: placeColumn, decoy: placeDecoy, friendly: placeFriends, second: placeSecond };
const ON_ROADS = new Set(['patrol', 'convoy', 'decoy']);
/** At its usual pace, a column is then further than one looks around a waypoint. */
const COLUMN_PASSED_MIN = 4;

/**
 * Draws a mission: the operations that place it, and why. Same input, same output.
 *
 * @param {object} order see ARCHITECTURE.md, section 8
 * @param {{ terrain: object, state: object, tables: object, tries?: Object<string, number> }} context
 *   tries: how many times each slot was asked again; raising one draws that group again and leaves the others where they are
 * @returns {{ operations: { op: string, input: object }[], name: { fr: string, en: string }|null,
 *             refused: { role: string, code: string, params?: object }[], summary: object }}
 */
export function draw(order, { terrain, state, tables, tries = {} }) {
  const read = readOrder(order, clock(state));
  if (read.problem) return nothing('order', read.problem);
  if (!terrain) return nothing('order', { code: 'NO_TERRAIN' });
  const random = (slot, retry = tries[slot] || 0) => createRandom(read.order.seed, slot, retry);
  const cleared = clearLastDraw(state, read.order, { terrain, tables });
  // the world without the last draw
  const bare = createWorld({ ...read.order, objective: cleared.objective }, cleared, { terrain, tables });

  const empty = { ...bare, ground: createGround(terrain, bare.mission, tables) };
  const chosen = sceneOf(empty, random('objective'));
  if (chosen.code) return nothing('objective', chosen, bare.players.refused);
  const settled = settleFlights(empty, chosen);
  const placed = { ...chosen, flights: settled.flights };
  placed.bases = settled.flights.length ? settled.flights.map((f) => f.base) : [chosen.base];

  const front = drawFront(bare, placed);
  const world = { ...bare, mission: withFront(bare.mission, front) };
  const known = knownCircles(world.mission, placed.objective);
  const approach = chooseApproach(random('approach'), world, placed, [...known, ...circlesOf([placed.objective])]);
  const ground = createGround(terrain, world.mission, tables);
  const planned = settleStory({ ...world, ground }, { ...placed, approach });
  if (!planned) return nothing('objective', { code: 'NO_ROAD' }, bare.players.refused);
  const forces = placeForces(world, planned, random, tries);
  const routed = routeFlights(() => random('route'), world, planned, [...known, ...circlesOf(sitesOf(planned, forces))]);
  // the players' routes are known: what is on its way is set by them, around what stands there now
  [...forces.groups, ...forces.groups.flatMap((plan) => plan.guard || [])].forEach((plan) => ground.occupy(plan));
  const scene = waitForFlights({ ...world, ground }, planned, timeFlights(world, planned, routed));
  const flights = timeFlights(world, scene, routed);

  // the reasons speak of the axis that is flown
  const flown = flights.length ? { ...scene, approach: flights[0].route } : scene;
  const written = writeOperations(world, flown, { ...forces, front, removals: cleared.removals, before: state }, flights);
  const refused = [
    ...tooFar(empty, scene, flights), ...bare.players.refused, ...settled.refused, ...forces.refused, ...warnings(world, scene, flights),
  ];
  const summary = { ...summarize(world, flown, forces, flights), ...written.notes };
  return {
    operations: [...written.operations, noteDraw({ order, tries, refused, summary }, written)],
    name: missionName(random('name')),
    refused,
    summary: { ...summary, slots: written.slots },
  };
}

const nothing = (role, { code, params }, more = []) => ({
  operations: [], name: null, refused: [{ role, code, ...(params && { params }) }, ...more], summary: null,
});

function sceneOf(world, random) {
  const { groupId, targetId } = world.order.objective;
  if (groupId !== undefined || targetId !== undefined) return givenScene(world, random);
  return chooseScene(world, random, candidateBases(world, random));
}

/** Everything on the ground and in the air but the players. Each group has its own stream of numbers. */
function placeForces(world, scene, random, tries) {
  const { objective, approach } = scene;
  const { mission, players, order, means } = world;
  const filled = mission.filledAround(objective);
  const ground = createGround(world.terrain, mission, world.tables);
  const airfield = objective.airfield && !filled.has('objective') ? furnishAirfield(objective, { ...world, ground }, approach.ip) : null;
  const parts = [...partsOf(objective), ...(airfield ? [airfield] : [])];
  const spent = parts.reduce((sum, part) => sum + (part.points ?? part.template?.threatPoints ?? 0), 0);
  const budget = world.budgetAt(objective);
  const force = chooseForce(random('force'), {
    kind: scene.kind, defends: GENRES[order.genre].defends, template: objective.template?.id,
    budget, spent, left: Math.max(0, budget - spent), aircraft: players.aircraft, canSuppress: players.canSuppress,
    units: mission.keptUnits + parts.reduce((sum, part) => sum + (part.units ? part.units.length : 0), 0),
    extras: order.extras, covering: rangesOver(mission, objective, airfield), filled,
    baseM: Math.min(...scene.bases.map((b) => distance(b, objective))),
  }, means);
  const wanted = [...force.groups, ...(order.extras.friendly && !filled.has('friendly') ? [{ slot: 'friendly' }] : [])];
  const plans = placeSlots(world, scene, wanted, airfield, random, tries);
  const fighters = force.fighters ? placeFighters(random('fighters'), world, scene, force.fighters) : null;

  const groups = [...plans.values()].filter(Boolean);
  const points = spent + groups.reduce((sum, plan) => sum + pointsOf(plan), 0) + (fighters ? fighterPoints(fighters.count) : 0);
  return {
    airfield, fighters, groups, points,
    unspent: { points: Math.max(0, budget - points), code: force.unspentCode },
    refused: [
      ...(airfield && !objective.level ? [{ role: 'airDefence', code: 'BUDGET_SPENT' }] : []), ...force.refused,
      ...notPlaced(plans), ...(force.fighters && !fighters ? [{ role: 'fighters', code: 'NO_PLACE' }] : []),
    ],
  };
}

/** What reaches far and was there. A column that is the objective is met there with its escort, and not where it starts. */
function knownCircles(mission, { group, x, y }) {
  const isMetElsewhere = Boolean(group) && distance(group, { x, y }) > 1;
  const comesWithIt = (g) => g.id === group.id || (Boolean(g.meta?.site) && g.meta.site === group.meta?.site);
  return mission.threats.filter((t) => isLongArm(t.rangeM))
    .map((t) => circleOf(isMetElsewhere && comesWithIt(mission.group(t.id)) ? { ...t, x, y } : t));
}

/** What makes the objective: itself, the escort of a column, the force that faces it, when we place them. */
const partsOf = ({ guard = [], friends, isThere, ...objective }) => [objective, ...guard, ...(friends && !isThere ? [friends] : [])];

const pointsOf = (plan) => [plan, ...(plan.guard || [])].reduce((sum, group) => sum + (group.points || 0), 0);

/** One more group that finds no place is part of what is not spent; the first of its sort is missing, and that is said. */
const notPlaced = (plans) => [...plans].filter(([slot, plan]) => !plan && slot === kindOfSlot(slot))
  .map(([role]) => ({ role, code: ON_ROADS.has(role) ? 'NO_ROAD' : 'NO_PLACE' }));

/** The ranges that already cover the objective: its own, that of its airfield, those of the groups that were there. */
function rangesOver(mission, objective, airfield) {
  const own = [...[objective, ...(objective.guard || [])].map((part) => part.template?.rangeM), airfield && airfield.rangeM];
  return [...own, ...mission.threatsOver(objective).map((t) => t.rangeM)].filter(Boolean);
}

/**
 * The groups asked again are placed last, around the others: that is what keeps the others still.
 * @returns {Map<string, object|null>} a plan per slot, or null where nothing fits
 */
function placeSlots(world, scene, wanted, airfield, random, tries) {
  const { objective } = scene;
  const plans = new Map();
  const groundWithout = (slot) => {
    const ground = createGround(world.terrain, world.mission, world.tables);
    partsOf(objective).filter((part) => part.units).forEach((part) => ground.occupy(part));
    if (objective.advance?.from) ground.occupy({ ...objective.advance.from, radiusM: objective.advance.radiusM, units: [] });
    if (airfield) ground.occupy({ ...objective, units: airfield.units });
    plans.forEach((plan, other) => { if (plan && other !== slot) ground.occupy(plan); });
    return ground;
  };
  const place = (group, retry, ground) => {
    const placer = PLACERS[kindOfSlot(group.slot)] || placeDefence;
    const plan = placer(random(group.slot, retry), { ...world, ground }, scene, group);
    plans.set(group.slot, plan && { ...group, ...plan });
    return plans.get(group.slot);
  };
  const ground = groundWithout(null);
  wanted.forEach((group) => {
    const plan = place(group, 0, ground);
    if (plan) ground.occupy(plan);
  });
  wanted.filter(({ slot }) => tries[slot]).forEach((group) => place(group, tries[group.slot], groundWithout(group.slot)));
  return plans;
}

/** Every site that the draw places against the players. */
function sitesOf({ objective }, { airfield, groups }) {
  const enemies = groups.filter((plan) => plan.slot !== 'friendly').flatMap((plan) => [plan, ...(plan.guard || [])]);
  const guard = (objective.guard || []).map((group) => ({ ...group, x: objective.x, y: objective.y }));
  return [objective, ...guard, ...enemies, ...(airfield ? [{ ...objective, ...airfield, template: airfield }] : [])];
}

/** The circles that a route should keep out of. */
const circlesOf = (sites) => sites.filter((s) => s.template && isLongArm(s.template.rangeM))
  .map(({ x, y, radiusM, template }) => circleOf({ x, y, radiusM, rangeM: template.rangeM }));

/**
 * A way that the session does not hold, which only happens when the user asked for both ends of it: said before anything else, once, for
 * the flight that lacks the most time, with the session that it takes and the nearest base that would do.
 */
function tooFar(world, { objective }, flights) {
  const { sessionMin } = world.order;
  const late = flights.map((flight) => ({ flight, lengthM: flownM(flight) }))
    .filter(({ flight, lengthM }) => lengthM > longestWayM(flight, sessionMin))
    .map((one) => ({ ...one, minutes: neededMin(one.flight, one.lengthM) ?? Infinity }));
  if (!late.length) return [];
  const { flight, lengthM, minutes } = late.reduce((worst, one) => (one.minutes > worst.minutes ? one : worst));
  // the route of the user is his: another base would not make it shorter
  const base = flight.group && !flight.routable ? null : baseInSession(world, flight, objective);
  const params = { lengthM, sessionMin, neededMin: Number.isFinite(minutes) ? minutes : null, base: base && base.name };
  return [{ role: 'flight', code: 'TOO_FAR_FOR_SESSION', params }];
}

/** What the players should know: said once per cause, whatever the number of flights. */
function warnings({ mission, order, means }, { bases, objective, story: { contact, meeting } }, flights) {
  const { near } = order.objective;
  const farM = near && !objective.given ? Math.round(distance(near, objective)) : 0;
  const isUnderThreat = mission.threats.some((t) => isLongArm(t.rangeM) && bases.some((b) => covers(circleOf(t), b)));
  const avoidableM = Math.round(Math.max(0, ...flights.map((f) => f.route.avoidableM)));
  const isAny = (test) => flights.some(({ route }) => test(route));
  const { atS = Infinity } = contact || meeting || {};
  const lateMin = flights.length ? Math.round((Math.min(...flights.map((f) => f.overS)) - atS) / 60) : 0;
  const isHunted = flights.some((f) => f.role === 'sead' || f.category === 'helicopter');
  const said = (isTrue, role, code, params) => (isTrue ? [{ role, code, ...(params && { params }) }] : []);
  return [
    ...said(!isInPeriod(order.date, order.period), 'order', 'DATE_OUT_OF_PERIOD', { year: means.year }),
    ...said(objective.isNeutral, 'objective', 'OBJECTIVE_NEUTRAL'),
    ...said(farM > FAR_FROM_ASKED_M, 'objective', 'FAR_FROM_ASKED', { distanceM: farM }),
    ...said(isUnderThreat, 'flight', 'BASE_UNDER_THREAT'),
    ...said(order.genre === 'airDefence' && flights.length && !isHunted, 'flight', 'NOBODY_HUNTS_RADARS'),
    ...said(isAny(({ arrivalDeg }) => isOverFriends(objective, arrivalDeg)), 'flight', 'OVER_FRIENDS'),
    ...said(contact && lateMin > contact.holdsMin, 'flight', 'FRIENDS_GONE', { minutes: lateMin, holdsMin: contact?.holdsMin }),
    ...said(!contact && lateMin >= COLUMN_PASSED_MIN, 'flight', 'COLUMN_PASSED', { minutes: lateMin }),
    ...said(isAny((r) => !r.ipSafe), 'flight', 'INITIAL_POINT_UNDER_FIRE'),
    ...said(isAny((r) => !r.exitSafe), 'flight', 'WAY_OUT_UNDER_FIRE'),
    ...said(avoidableM > BRUSH_M, 'flight', 'WAY_UNDER_FIRE', { distanceM: avoidableM }),
    ...flights.filter((f) => f.group && !f.routable).flatMap((f) => said(true, 'flight', 'ROUTE_KEPT', { groupId: f.group.id })),
  ];
}

const leastStartUp = (flights) => Math.min(...flights.map(({ category }) => SESSION[category].startUpMin));

function summarize(world, scene, forces, flights) {
  const { objective, base, kind, story } = scene;
  const { airfield } = base;
  const { meeting, contact, end, start } = story;
  return {
    genre: world.order.genre,
    kind,
    year: world.means.year,
    budget: world.budget,
    threatPoints: forces.points,
    alreadyThere: world.budget - world.budgetAt(objective),
    unspent: forces.unspent,
    base: { airfieldId: airfield ? airfield.id : null, name: airfield ? airfield.name : base.pad?.name ?? null, x: base.x, y: base.y },
    objective: { x: objective.x, y: objective.y, why: whyObjective(world, scene) },
    distanceM: Math.round(distance(base, objective)),
    arrivalDeg: Math.round(scene.approach.arrivalDeg),
    network: world.terrain.roads.coverage(objective),
    flights: flights.map(({ slot, route, overS }) => ({
      slot, lengthM: Math.round(route.lengthM), minutes: Math.round(route.minutes), underFireM: Math.round(route.underFireM),
      ...(overS !== undefined && { overS }),
    })),
    ...(meeting && { meeting }), ...(contact && { contact }), ...(end && { end }), ...(start && { start }),
    ...(GENRES[world.order.genre].keepsHours && { startUpMin: leastStartUp(flights.length ? flights : [world.players]) }),
  };
}
