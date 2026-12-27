/** Why each group is where it is: codes and values, never a sentence. The screen writes the sentence, in its language. */

import { distance, headingTo } from '../core/geo.js';
import { angleBetween } from './geometry.js';
import { heightAbove } from './heights.js';
import { ARRIVAL_SPREAD_DEG, MEDIUM_RANGE_M } from './limits.js';
import { kindOfSlot } from './names.js';
import { nearestPlace } from './place.js';
import { isLongArm } from './threats.js';

/** Every reason the generator can give, with the names of its values. */
export const REASONS = {
  NEAR_PLACE: ['place', 'distanceM', 'headingDeg'],
  FAR_FROM_PLACE: ['place', 'distanceM', 'headingDeg'],
  FLIGHT_FROM_BASE: ['base', 'distanceM', 'minutes'],
  ROAD_NEARBY: ['distanceM'],
  CHOSEN_BY_YOU: [],
  KEPT_FROM_LAST_DRAW: [],
  MEDIUM_RANGE_ASKED: [],
  ALREADY_ON_MAP: ['lengthM', 'widthM'],
  COUNT_UNSURE: [],
  RUNWAY_TARGET: ['airfield', 'runway', 'lengthM'],
  RUNWAY_NOT_COUNTED: [],
  SECOND_OBJECTIVE: ['distanceM', 'headingDeg'],
  FROM_OBJECTIVE: ['distanceM', 'headingDeg'],
  ON_ARRIVAL_AXIS: [],
  BEHIND_OBJECTIVE: [],
  AROUND_OBJECTIVE: [],
  WEAPON_RANGE: ['rangeM', 'coversObjective'],
  BASE_OUT_OF_REACH: ['base', 'distanceM'],
  GIVES_WARNING: [],
  HIGH_GROUND: ['heightM'],
  FACES_PLAYERS: ['headingDeg'],
  ON_THE_ROAD: ['lengthM', 'network'],
  BACK_AND_FORTH: [],
  DRIVES_TO_OBJECTIVE: [],
  ON_AIRFIELD: ['airfield'],
  FRIENDLY_LINE: ['distanceM'],
  ACROSS_YOUR_AXIS: ['distanceM'],
  ROUTE: ['lengthM', 'minutes'],
  ROUTE_AVOIDS_FIRE: [],
  ROUTE_UNDER_FIRE: ['distanceM'],
  OTHER_BASE: ['wanted', 'base'],
};

/** Why something was not placed, or what the players should know before they fly. */
export const REFUSALS = [
  'BAD_ORDER', 'GENRE_NOT_YET', 'NO_TERRAIN', 'NO_BASE', 'NO_PLACE', 'NO_BRIDGE', 'NO_BUILDING', 'NO_AIRFIELD', 'NO_ROAD', 'NO_STAND',
  'NOT_FLYABLE', 'ENEMY_BASE',
  'NOT_FOUND', 'TARGET_FRIENDLY', 'OBJECTIVE_FLIES', 'BUDGET_SPENT', 'NOT_IN_SERVICE', 'BASE_UNDER_THREAT', 'OUT_OF_REACH',
  'INITIAL_POINT_UNDER_FIRE', 'WAY_OUT_UNDER_FIRE', 'WAY_UNDER_FIRE', 'ROUTE_KEPT', 'OBJECTIVE_NEUTRAL', 'FAR_FROM_ASKED',
  'DATE_OUT_OF_PERIOD',
];

/** Why points are left: `summary.unspent.code`. */
export const UNSPENT = ['ENOUGH_COVER', 'ENOUGH_UNITS'];

/** Further than this, a place says where to look and no longer where it is. */
const NEAR_PLACE_M = 10000;
const HIGH_FROM_M = 30;

/** @returns {{ code: string, params: object }} */
export function because(code, params = {}) {
  return { code, params };
}

const round = (value) => Math.round(value);
const nameOf = (base) => (base.airfield ? base.airfield.name : '');

/** Where it is, from the nearest town or airfield. */
function nearPlace(terrain, point) {
  const near = nearestPlace(terrain, point);
  if (!near) return [];
  const { name: place, distanceM, headingDeg } = near;
  const code = distanceM > NEAR_PLACE_M ? 'FAR_FROM_PLACE' : 'NEAR_PLACE';
  return [because(code, { place, distanceM: round(distanceM), headingDeg: round(headingDeg) })];
}

function onHeight(terrain, point) {
  const heightM = round(heightAbove(terrain, point));
  return heightM >= HIGH_FROM_M ? [because('HIGH_GROUND', { heightM })] : [];
}

export function whyObjective(world, scene) {
  const { objective, bases } = scene;
  const base = bases[0];
  const metres = distance(base, objective);
  const { isKept, sam } = world.order.objective;
  const minutes = round(metres / 1000 / world.players.cruiseKmh * 60);
  const why = [
    ...(objective.given ? [because(isKept ? 'KEPT_FROM_LAST_DRAW' : 'CHOSEN_BY_YOU')] : []),
    ...(sam === 'medium' && objective.template && objective.template.rangeM > MEDIUM_RANGE_M ? [because('MEDIUM_RANGE_ASKED')] : []),
    ...(objective.airfield ? [] : nearPlace(world.terrain, objective)),
    ...(objective.template ? onHeight(world.terrain, objective) : []),
    because('FLIGHT_FROM_BASE', { base: nameOf(base), distanceM: round(metres), minutes }),
  ];
  if (objective.airfield) {
    const { runway } = objective;
    const { name: airfield } = objective.airfield;
    why.push(because('RUNWAY_TARGET', { airfield, runway: runway.name || '', lengthM: round(runway.lengthM) }));
    why.push(because('RUNWAY_NOT_COUNTED'));
  } else if (objective.target) {
    const { lengthM = 0, widthM = 0 } = objective.target;
    why.push(because('ALREADY_ON_MAP', { lengthM: round(lengthM), widthM: round(widthM) }), because('COUNT_UNSURE'));
  } else if (objective.roadM !== undefined && objective.roadM !== null) {
    why.push(because('ROAD_NEARBY', { distanceM: round(objective.roadM) }));
  }
  return why;
}

const fromObjective = (objective, plan) => because('FROM_OBJECTIVE', {
  distanceM: round(distance(objective, plan)), headingDeg: round(headingTo(objective, plan)),
});

/** A second objective says where it is, and from which first one. */
export function whySecond(world, { objective }, plan) {
  const { distanceM, headingDeg } = fromObjective(objective, plan).params;
  return [because('SECOND_OBJECTIVE', { distanceM, headingDeg }), ...nearPlace(world.terrain, plan),
    because('ROAD_NEARBY', { distanceM: round(plan.roadM) })];
}

export function whyDefence(world, scene, plan) {
  const { objective, bases, approach } = scene;
  const base = bases[0];
  const metres = distance(objective, plan);
  const away = angleBetween(headingTo(objective, plan), approach.arrivalDeg);
  const why = plan.ring
    ? [because('AROUND_OBJECTIVE')]
    : [fromObjective(objective, plan)];
  if (!plan.ring && away < ARRIVAL_SPREAD_DEG) why.push(because('ON_ARRIVAL_AXIS'));
  if (!plan.ring && away > 180 - ARRIVAL_SPREAD_DEG) why.push(because('BEHIND_OBJECTIVE'));
  const { rangeM } = plan.template;
  if (rangeM) why.push(because('WEAPON_RANGE', { rangeM, coversObjective: metres < rangeM }));
  if (plan.slot === 'earlyWarning') why.push(because('GIVES_WARNING'), ...onHeight(world.terrain, plan));
  if (isLongArm(rangeM)) why.push(because('BASE_OUT_OF_REACH', { base: nameOf(base), distanceM: round(distance(base, plan)) }));
  why.push(because('FACES_PLAYERS', { headingDeg: round(plan.headingDeg) }));
  if (plan.roadM !== null && plan.roadM !== undefined) why.push(because('ROAD_NEARBY', { distanceM: round(plan.roadM) }));
  return why;
}

export function whyColumn(world, scene, plan) {
  return [
    because('ON_THE_ROAD', { lengthM: round(plan.lengthM), network: world.terrain.roads.coverage(plan) }),
    ...nearPlace(world.terrain, plan),
    because(kindOfSlot(plan.slot) === 'patrol' ? 'BACK_AND_FORTH' : 'DRIVES_TO_OBJECTIVE'),
    fromObjective(scene.objective, plan),
  ];
}

export const whyOnAirfield = (airfield) => [because('ON_AIRFIELD', { airfield: airfield.name })];

export const whyFriends = (world, scene, plan) => [
  because('FRIENDLY_LINE', { distanceM: round(distance(scene.objective, plan)) }), ...nearPlace(world.terrain, plan),
];

export const whyFighters = (scene, flight) => [because('ACROSS_YOUR_AXIS', { distanceM: round(distance(scene.objective, flight.centre)) })];

export function whyRoute(flight) {
  const { route, base, wantedBase } = flight;
  return [
    ...(wantedBase ? [because('OTHER_BASE', { wanted: nameOf(wantedBase), base: nameOf(base) })] : []),
    because('ROUTE', { lengthM: round(route.lengthM), minutes: round(route.minutes) }),
    route.underFireM ? because('ROUTE_UNDER_FIRE', { distanceM: round(route.underFireM) }) : because('ROUTE_AVOIDS_FIRE'),
  ];
}
