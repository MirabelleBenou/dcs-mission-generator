/** Why each group is where it is: codes and values, never a sentence. The screen writes the sentence, in its language. */

import { distance, headingTo } from '../core/geo.js';
import { angleBetween } from './geometry.js';
import { nearestTown } from './place.js';

/** Every reason the generator can give, with the names of its values. */
export const REASONS = {
  NEAR_PLACE: ['place', 'distanceM', 'headingDeg'],
  FLIGHT_FROM_BASE: ['base', 'distanceM', 'minutes'],
  ROAD_NEARBY: ['distanceM'],
  TOWN_NEARBY: ['place', 'distanceM'],
  CHOSEN_BY_YOU: [],
  ALREADY_ON_MAP: ['lengthM', 'widthM'],
  COUNT_UNSURE: [],
  RUNWAY_TARGET: ['airfield', 'runway', 'lengthM'],
  RUNWAY_NOT_COUNTED: [],
  FROM_OBJECTIVE: ['distanceM', 'headingDeg'],
  ON_ARRIVAL_AXIS: [],
  BEHIND_OBJECTIVE: [],
  AROUND_OBJECTIVE: [],
  WEAPON_RANGE: ['rangeM', 'coversObjective'],
  BASE_OUT_OF_REACH: ['base', 'distanceM'],
  GIVES_WARNING: [],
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
  'NOT_FOUND', 'TARGET_FRIENDLY', 'BUDGET_SPENT', 'NOT_IN_SERVICE', 'BASE_UNDER_THREAT', 'OUT_OF_REACH', 'INITIAL_POINT_UNDER_FIRE',
  'WAY_OUT_UNDER_FIRE', 'ROUTE_KEPT',
];

const ON_AXIS_DEG = 60;

/** @returns {{ code: string, params: object }} */
export function because(code, params = {}) {
  return { code, params };
}

const round = (value) => Math.round(value);
const nameOf = (base) => (base.airfield ? base.airfield.name : '');

/** Where it is, from the nearest named place. */
export function nearPlace(terrain, point) {
  const near = nearestTown(terrain, point);
  if (!near) return [];
  const { town, distanceM } = near;
  return [because('NEAR_PLACE', { place: town.name, distanceM: round(distanceM), headingDeg: round(headingTo(town, point)) })];
}

export function whyObjective(world, scene) {
  const { objective, bases, kind } = scene;
  const base = bases[0];
  const metres = distance(base, objective);
  const why = [
    ...(kind === 'given' ? [because('CHOSEN_BY_YOU')] : []),
    ...nearPlace(world.terrain, objective),
    because('FLIGHT_FROM_BASE', { base: nameOf(base), distanceM: round(metres), minutes: round(metres / 1000 / world.cruiseKmh * 60) }),
  ];
  if (objective.airfield) {
    const runway = objective.airfield.runways[0];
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

export function whyDefence(scene, plan) {
  const { objective, bases } = scene;
  const base = bases[0];
  const metres = distance(objective, plan);
  const away = angleBetween(headingTo(objective, plan), headingTo(objective, base));
  const why = plan.ring
    ? [because('AROUND_OBJECTIVE')]
    : [fromObjective(objective, plan)];
  if (!plan.ring && away < ON_AXIS_DEG) why.push(because('ON_ARRIVAL_AXIS'));
  if (!plan.ring && away > 180 - ON_AXIS_DEG) why.push(because('BEHIND_OBJECTIVE'));
  const { rangeM } = plan.template;
  if (rangeM) why.push(because('WEAPON_RANGE', { rangeM, coversObjective: metres < rangeM }));
  if (plan.slot === 'earlyWarning') why.push(because('GIVES_WARNING'));
  if (rangeM >= 3000) why.push(because('BASE_OUT_OF_REACH', { base: nameOf(base), distanceM: round(distance(base, plan)) }));
  why.push(because('FACES_PLAYERS', { headingDeg: round(plan.headingDeg) }));
  if (plan.roadM !== null && plan.roadM !== undefined) why.push(because('ROAD_NEARBY', { distanceM: round(plan.roadM) }));
  return why;
}

export function whyColumn(world, scene, plan) {
  return [
    because('ON_THE_ROAD', { lengthM: round(plan.lengthM), network: world.terrain.roads.coverage(plan) }),
    ...nearPlace(world.terrain, plan),
    because(plan.slot === 'patrol' ? 'BACK_AND_FORTH' : 'DRIVES_TO_OBJECTIVE'),
    fromObjective(scene.objective, plan),
  ];
}

export const whyOnAirfield = (airfield) => [because('ON_AIRFIELD', { airfield: airfield.name })];

export const whyFriends = (world, scene, plan) => [
  because('FRIENDLY_LINE', { distanceM: round(distance(scene.objective, plan)) }), ...nearPlace(world.terrain, plan),
];

export const whyFighters = (scene, flight) => [because('ACROSS_YOUR_AXIS', { distanceM: round(distance(scene.objective, flight)) })];

export function whyRoute(flight) {
  const { route, base, wantedBase } = flight;
  return [
    ...(wantedBase ? [because('OTHER_BASE', { wanted: nameOf(wantedBase), base: nameOf(base) })] : []),
    because('ROUTE', { lengthM: round(route.lengthM), minutes: round(route.minutes) }),
    route.underFireM ? because('ROUTE_UNDER_FIRE', { distanceM: round(route.underFireM) }) : because('ROUTE_AVOIDS_FIRE'),
  ];
}
