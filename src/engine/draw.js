/** The generator: from an order to a batch of operations. It changes nothing by itself. */

import { distance } from '../core/geo.js';
import { clock } from '../core/views.js';
import { candidateBases, reachOf } from './bases.js';
import { canSuppress, cruiseKmh, threatBudget } from './budget.js';
import { placeDefence } from './defence.js';
import { furnishAirfield } from './airfield.js';
import { placeFighters } from './fighters.js';
import { readFlights, routeFlights, settleFlights } from './flights.js';
import { chooseForce, fighterPoints } from './force.js';
import { placeFriends } from './friends.js';
import { givenScene } from './given.js';
import { createGround } from './ground.js';
import { FAMILY_OF } from './kinds.js';
import { readMission } from './mission.js';
import { missionName } from './names.js';
import { chooseScene } from './objective.js';
import { writeOperations } from './operations.js';
import { readOrder } from './order.js';
import { createRandom } from './random.js';
import { placeColumn } from './roads.js';
import { resolverFor } from './templates.js';
import { whyObjective } from './why.js';

const THREAT_RANGE_M = 3000;
const ON_ROADS = new Set(['patrol', 'convoy']);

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
  const world = createWorld(read.order, { terrain, state, tables });

  const scene = sceneOf(world, random('objective'));
  if (scene.code) return nothing('objective', scene, world.unknownFlights);
  const settled = settleFlights(world, world.flights, scene.base);
  scene.bases = settled.flights.length ? settled.flights.map((f) => f.base) : [scene.base];

  const forces = placeForces(world, scene, random, tries);
  const threats = [...world.mission.threats, ...sitesWithRange(scene, forces)].filter((t) => t.rangeM > THREAT_RANGE_M);
  const flights = routeFlights(() => random('route'), world, scene, settled.flights, threats);
  const { operations, slots } = writeOperations(world, scene, forces, flights);
  return {
    operations,
    name: missionName(random('name')),
    refused: [...world.unknownFlights, ...settled.refused, ...forces.refused, ...warnings(world, scene, flights)],
    summary: { ...summarize(world, scene, forces, flights), slots },
  };
}

const nothing = (role, { code, params }, more = []) => ({
  operations: [], name: null, refused: [{ role, code, ...(params && { params }) }, ...more], summary: null,
});

/** Everything the stages read: the order, the ground, what is already there, the means of the enemy and of the players. */
function createWorld(order, { terrain, state, tables }) {
  const enemy = order.side === 'blue' ? 'red' : 'blue';
  const mission = readMission(state, terrain, tables, { enemy, keep: order.objective.groupId });
  const owner = { year: Number(order.date.slice(0, 4)), side: enemy, country: mission.countryOf(enemy) };
  const means = {
    ...owner, family: FAMILY_OF[enemy], period: order.period, difficulty: order.difficulty, tables, resolve: resolverFor(owner, tables),
  };
  const { flights, refused } = readFlights(order, mission, tables);
  const budget = threatBudget(flights, order.players, order.difficulty, tables);
  const speed = cruiseKmh(flights, order.players, tables);
  return {
    order, terrain, state, tables, mission, means, flights, budget,
    unknownFlights: refused,
    ground: createGround(terrain, mission, tables),
    cruiseKmh: speed,
    reach: reachOf(speed, order.sessionMin, categoryOf(flights, order.players)),
    canSuppress: canSuppress(flights, order.players, tables),
    /** What is left at a place, once the enemy groups already there are counted. */
    budgetAt: (point) => Math.max(0, budget - mission.threatPointsAround(point)),
  };
}

function categoryOf(flights, players) {
  if (!flights.length) return players.kind || 'helicopter';
  return flights.some((f) => f.category === 'helicopter') ? 'helicopter' : 'plane';
}

function sceneOf(world, random) {
  const { groupId, targetId } = world.order.objective;
  if (groupId !== undefined || targetId !== undefined) return givenScene(world, random);
  return chooseScene(world, random, candidateBases(world, random));
}

/** Everything on the ground and in the air but the players. Each group has its own stream of numbers. */
function placeForces(world, scene, random, tries) {
  const { objective } = scene;
  const airfield = objective.airfield && furnishAirfield(objective.airfield, objective.level, world.means, world, scene.bases[0]);
  const spent = (objective.template ? objective.template.threatPoints : 0) + (airfield ? airfield.points : 0);
  const force = chooseForce(random('force'), {
    kind: scene.kind, left: Math.max(0, world.budgetAt(objective) - spent), canSuppress: world.canSuppress,
    extras: world.order.extras, covering: rangesOver(world, objective, airfield),
  }, world.means);
  const plans = placeSlots(world, scene, slotsOf(world, force), airfield, random, tries);
  const fighters = force.fighters ? placeFighters(random('fighters'), world, scene, force.fighters) : null;

  const placed = force.groups.filter((g) => plans.get(g.slot));
  const missing = [...plans].filter(([, plan]) => !plan)
    .map(([slot]) => ({ role: slot, code: ON_ROADS.has(slot) ? 'NO_ROAD' : 'NO_PLACE' }));
  if (force.fighters && !fighters) missing.push({ role: 'fighters', code: 'NO_PLACE' });
  return {
    airfield, fighters,
    groups: [...plans].filter(([, plan]) => plan).map(([slot, plan]) => ({ slot, ...plan })),
    points: spent + placed.reduce((sum, g) => sum + g.points, 0) + (fighters ? fighterPoints(fighters.count) : 0),
    refused: [...(airfield && !objective.level ? [{ role: 'airDefence', code: 'BUDGET_SPENT' }] : []), ...force.refused, ...missing],
  };
}

/** The ranges that already cover the objective: its own, that of its airfield, those of the groups that were there. */
function rangesOver({ mission }, objective, airfield) {
  const own = [objective.template && objective.template.rangeM, airfield && airfield.reachM];
  return [...own, ...mission.threatsOver(objective).map((t) => t.rangeM)].filter(Boolean);
}

/** The groups to place, each with the stage that places it. */
function slotsOf(world, force) {
  const slots = force.groups.map((group) => {
    const placeIt = ON_ROADS.has(group.slot) ? placeColumn : placeDefence;
    return { slot: group.slot, place: (stream, at, scene) => placeIt(stream, at, scene, group.slot, group) };
  });
  if (world.order.extras.friendly) slots.push({ slot: 'friendly', place: placeFriends });
  return slots;
}

/**
 * The groups asked again are placed last, around the others: that is what keeps the others still.
 * @returns {Map<string, object|null>} a plan per slot, or null where nothing fits
 */
function placeSlots(world, scene, slots, airfield, random, tries) {
  const { objective } = scene;
  const plans = new Map();
  const groundWithout = (slot) => {
    const ground = createGround(world.terrain, world.mission, world.tables);
    if (objective.airfield) ground.claim(objective.airfield);
    if (objective.units) ground.occupy(objective);
    if (airfield) ground.occupy({ ...objective, units: [...airfield.defence, ...airfield.stores, ...airfield.parked] });
    plans.forEach((plan, other) => { if (plan && other !== slot) ground.occupy(plan); });
    return ground;
  };
  const ground = groundWithout(null);
  slots.forEach(({ slot, place }) => {
    const plan = place(random(slot, 0), { ...world, ground }, scene);
    plans.set(slot, plan);
    if (plan) ground.occupy(plan);
  });
  slots.filter(({ slot }) => tries[slot])
    .forEach(({ slot, place }) => plans.set(slot, place(random(slot), { ...world, ground: groundWithout(slot) }, scene)));
  return plans;
}

/** Every circle the players should keep out of. */
function sitesWithRange({ objective }, { airfield, groups }) {
  const circle = ({ x, y, radiusM, template }) => ({ x, y, rangeM: template.rangeM && template.rangeM + radiusM });
  const sites = groups.filter((g) => g.slot !== 'friendly').map(circle);
  if (objective.template) sites.push(circle(objective));
  if (airfield) sites.push({ x: objective.x, y: objective.y, rangeM: airfield.reachM });
  return sites;
}

/** What the players should know: said once per cause, whatever the number of flights. */
function warnings({ mission }, { bases }, flights) {
  const codes = new Set();
  if (mission.threats.some((t) => bases.some((b) => distance(t, b) < t.rangeM))) codes.add('BASE_UNDER_THREAT');
  flights.forEach(({ route }) => {
    if (!route.inTime) codes.add('OUT_OF_REACH');
    if (!route.ipSafe) codes.add('INITIAL_POINT_UNDER_FIRE');
    if (!route.exitSafe) codes.add('WAY_OUT_UNDER_FIRE');
  });
  const kept = flights.filter((f) => f.group && !f.routable).map((f) => ({ code: 'ROUTE_KEPT', params: { groupId: f.group.id } }));
  return [...[...codes].map((code) => ({ code })), ...kept].map((warning) => ({ role: 'flight', ...warning }));
}

function summarize(world, scene, forces, flights) {
  const { objective, base, kind } = scene;
  const { airfield } = base;
  return {
    kind,
    year: world.means.year,
    budget: world.budget,
    threatPoints: forces.points,
    alreadyThere: world.budget - world.budgetAt(objective),
    base: { airfieldId: airfield ? airfield.id : null, name: airfield ? airfield.name : null, x: base.x, y: base.y },
    objective: { x: objective.x, y: objective.y, why: whyObjective(world, scene) },
    distanceM: Math.round(distance(base, objective)),
    network: world.terrain.roads.coverage(objective),
    flights: flights.map(({ slot, route }) => ({ slot, lengthM: Math.round(route.lengthM), minutes: Math.round(route.minutes) })),
  };
}
