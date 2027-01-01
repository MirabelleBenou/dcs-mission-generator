/** Why each group is where it is: codes and values, never a sentence. The screen writes the sentence, in its language. */

import { distance, headingTo } from '../core/geo.js';
import { OUT_OF_RANGE_M } from './aside.js';
import { angleBetween } from './geometry.js';
import { heightAbove } from './heights.js';
import { ARRIVAL_SPREAD_DEG, BRUSH_M, MEDIUM_RANGE_M } from '../core/limits.js';
import { OPEN_GROUND_M } from './landing.js';
import { kindOfSlot } from './names.js';
import { nearestPlace } from './place.js';
import { isLongArm } from '../core/threats.js';

/** Every reason the generator can give, with the names of its values. */
export const REASONS = {
  NEAR_PLACE: ['place', 'distanceM', 'headingDeg'],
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
  HALTED: [],
  DRIVES_TO_OBJECTIVE: [],
  ON_AIRFIELD: ['airfield'],
  FRIENDLY_LINE: ['distanceM'],
  SHIP_FOR_FLIGHTS: ['distanceM'],
  OFF_SHORE: ['distanceM'],
  ACROSS_YOUR_AXIS: ['distanceM'],
  ROUTE: ['lengthM', 'minutes'],
  ROUTE_AVOIDS_FIRE: [],
  ROUTE_UNDER_FIRE: ['distanceM'],
  OTHER_BASE: ['wanted', 'base'],
  FACES_OURS: ['distanceM', 'headingDeg'],
  STRONGER: ['percent'],
  COMES_TO_OURS: ['minutes'],
  WAITS_FOR_PLAYERS: ['distanceM', 'minutes'],
  WAITS_IN_RANGE: ['distanceM'],
  THEN_COMES_TO_OURS: [],
  THEN_GOES_TO_THEM: [],
  COMES_TO_THEM: ['minutes'],
  ROAD_BETWEEN: [],
  WATER_BETWEEN: [],
  ON_ITS_WAY: ['minutes', 'lengthM'],
  ESCORTS_COLUMN: [],
  DECOY: ['distanceM'],
  HIDDEN_BY_GROUND: ['horizonDeg'],
  OVER_AT: ['minutes'],
  HUNTS_FIRST: [],
  OPENS_THE_WAY: ['minutes'],
  KEEPS_THE_SKY: ['distanceM', 'headingDeg'],
  KEEPS_THE_SKY_OF: ['distanceM', 'headingDeg'],
  HUNTS_FROM: ['distanceM'],
  GOES_WITH: [],
  ON_STATION: ['before', 'after'],
  ON_STATION_AT: ['fromS', 'untilS'],
  SILENCED_BEFORE: ['distanceM'],
  FORWARD_PAD: ['distanceM'],
  FAR_FROM_ENEMY: ['distanceM'],
  OUT_OF_THEIR_REACH: [],
  ALONG_THE_FRONT: [],
  MEN_GET_OFF: ['men', 'groups', 'place', 'distanceM', 'headingDeg'],
  MEN_IN_TIME: [],
  MEN_WAIT: ['men', 'type'],
  MEN_AT_THE_BASE: ['base', 'distanceM'],
  OPEN_GROUND: ['clearM'],
  OUT_OF_RANGE_THERE: ['distanceM'],
  BESIDE_THE_WAY: [],
  COMES_TOO_LATE: [],
  TRIPS: ['trips', 'groups'],
  LANDS_AT: ['minutes'],
};

/** Why something was not placed, or what the players should know before they fly. */
export const REFUSALS = [
  'BAD_ORDER', 'GENRE_NOT_YET', 'GENRE_NOT_HERE', 'NO_TERRAIN', 'NO_BASE', 'NO_PLACE', 'NO_BRIDGE', 'NO_BUILDING', 'NO_AIRFIELD', 'NO_ROAD',
  'NO_ROADS_HERE',
  'NO_STAND', 'BASE_FULL', 'SHIP_FAR',
  'NOT_FLYABLE', 'ENEMY_BASE', 'SUPPORT_GONE', 'SUPPORT_KEPT', 'SUPPORT_LATE',
  'NOT_FOUND', 'TARGET_FRIENDLY', 'OBJECTIVE_FLIES', 'BUDGET_SPENT', 'NOT_IN_SERVICE', 'BASE_UNDER_THREAT', 'BASE_UNSEEN',
  'TOO_FAR_FOR_SESSION', 'INITIAL_POINT_UNDER_FIRE', 'WAY_OUT_UNDER_FIRE', 'WAY_UNDER_FIRE', 'ROUTE_KEPT', 'OBJECTIVE_NEUTRAL',
  'FAR_FROM_ASKED', 'ENEMY_BASES_TOO_FAR', 'OBJECTIVE_ON_OUR_SIDE', 'FRIENDS_ACROSS_THE_LINE', 'BASE_ACROSS_THE_LINE',
  'AIRFIELDS_ACROSS_THE_LINE', 'DATE_OUT_OF_PERIOD', 'NOT_FOR_GENRE',
  'NOTHING_IN_CATALOGUE', 'LITTLE_IN_CATALOGUE', 'NOBODY_HUNTS_RADARS', 'OVER_FRIENDS', 'MAY_NOT_SEE',
  'FRIENDS_GONE', 'FORCE_OF_OTHER_SIZE', 'FORCE_CRUSHED', 'FIGHT_KEEPS_ITS_HOUR', 'FIGHT_NOT_SO_SOON',
  'COLUMN_PASSED', 'SITE_FIRST', 'COLUMN_ARRIVES_FIRST', 'COLUMN_MEETS_FRIENDS', 'FRIENDS_ON_THE_WAY',
  'GAVE_WAY', 'ROLE_NOT_POSSIBLE', 'AIRCRAFT_TOO_RECENT', 'ESCORT_AS_CAP', 'NOBODY_TO_COVER', 'NOBODY_STRIKES', 'NO_RADAR_TO_HUNT',
  'NO_FREE_SKY', 'SKY_BEHIND', 'SKY_FURTHER', 'TOO_SHORT_TOGETHER', 'AI_HOME_LATE', 'OWN_HOUR', 'FLIGHT_WITHOUT', 'DRAW_WITHOUT',
  'KEPT_APART', 'KEPT_ELSEWHERE', 'BEYOND_FUEL', 'NOBODY_HAS_ONE', 'NO_SAFE_CIRCUIT', 'NO_TANKER_FOR', 'NOBODY_REFUELS',
  'AI_CANNOT_STRIKE', 'AI_CANNOT_ATTACK', 'UNARMED',
  'WEAPONS_TOO_RECENT', 'OTHER_PACE', 'FARP_POSSIBLE', 'OTHER_KIND', 'OF_OTHER_YEARS', 'SHIP_OF_OTHER_YEARS', 'SHIP_OF_OTHER_SIDE',
  'NOBODY_CARRIES', 'TOO_LOADED_FOR_MEN', 'DROP_ACROSS_THE_LINE', 'NOTHING_TO_OPEN',
];

/** Why points are left: `summary.unspent.code`. */
export const UNSPENT = ['ENOUGH_COVER', 'ENOUGH_UNITS'];

const HIGH_FROM_M = 30;
const HIDDEN_FROM_DEG = 1;

/** @returns {{ code: string, params: object }} */
export function because(code, params = {}) {
  return { code, params };
}

const round = (value) => Math.round(value);
/** An airfield, or the pad that a flight starts beside. */
const nameOf = (base) => (base.airfield || base.pad || { name: '' }).name;

/** Where it is, from the nearest town or airfield. */
function nearPlace(terrain, point) {
  const near = nearestPlace(terrain, point);
  if (!near) return [];
  const { name: place, distanceM, headingDeg } = near;
  return [because('NEAR_PLACE', { place, distanceM: round(distanceM), headingDeg: round(headingDeg) })];
}

function onHeight(terrain, point) {
  const heightM = round(heightAbove(terrain, point));
  return heightM >= HIGH_FROM_M ? [because('HIGH_GROUND', { heightM })] : [];
}

export function whyObjective(world, scene) {
  const { objective, bases } = scene;
  if (objective.pickup) return whyLanding(world, scene);
  const base = bases[0];
  const metres = distance(base, objective);
  const { isKept, sam } = world.order.objective;
  const minutes = round(metres / 1000 / world.players.kmh * 60);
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
  return [...why, ...whyInStory(scene)];
}

const minutesOf = (seconds) => round(seconds / 60);

/** The place where men are taken: how many, from where, and what keeps it safe. `MEN_IN_TIME` says no hour: the mission has it. */
function whyLanding(world, { objective, bases: [base], story: { byS } }) {
  const { pickup, given } = objective, squads = pickup.zones.flatMap((zone) => zone.squads), metres = distance(base, objective);
  return [
    ...(given ? [because(world.order.objective.isKept ? 'KEPT_FROM_LAST_DRAW' : 'CHOSEN_BY_YOU')] : []),
    because('MEN_GET_OFF', { men: squads.reduce((sum, { units }) => sum + units.length, 0), groups: squads.length,
      ...nearPlace(world.terrain, pickup)[0]?.params }),
    ...(byS === undefined ? [] : [because('MEN_IN_TIME')]),
    ...nearPlace(world.terrain, objective),
    because('FLIGHT_FROM_BASE', { base: nameOf(base), distanceM: round(metres), minutes: round(metres / 1000 / world.players.kmh * 60) }),
    because('OPEN_GROUND', { clearM: OPEN_GROUND_M }), because('OUT_OF_RANGE_THERE', { distanceM: OUT_OF_RANGE_M }),
  ];
}

/** The men who wait for a flight. */
export function whyMen(world, { objective: { pickup }, bases: [base] }, { type, lift }) {
  return [
    ...(pickup.isKept ? [because('KEPT_FROM_LAST_DRAW')] : []), because('MEN_WAIT', { men: lift.men, type }),
    pickup.isBeside ? because('MEN_AT_THE_BASE', { base: nameOf(base), distanceM: round(distance(base, pickup)) })
      : because('FLIGHT_FROM_BASE', { base: nameOf(base), distanceM: round(distance(base, pickup)),
        minutes: round(distance(base, pickup) / 1000 / world.players.kmh * 60) }),
    ...nearPlace(world.terrain, pickup),
  ];
}

/** The patrol that reaches the drop-off once the men have had their time: the draw notes its hour in `lift`. */
export const whyLate = (world, { objective }, plan) => [
  because('COMES_TOO_LATE'),
  because('ON_THE_ROAD', { lengthM: round(plan.lengthM), network: world.terrain.roads.coverage(plan) }),
  ...nearPlace(world.terrain, plan), fromObjective(objective, plan),
];

/** What the enemy does there: it faces our troops, or drives to the front. */
function whyInStory({ objective, story: { meeting, contact, end } }) {
  if (contact) {
    const { x, y, stance, ratio, atS, waits } = contact, comes = stance === 'holds';
    const { distanceM, headingDeg } = fromObjective(objective, { x, y }).params;
    const percent = round((ratio - 1) * 100);
    return [
      because('FACES_OURS', { distanceM, headingDeg }), ...(percent > 0 ? [because('STRONGER', { percent })] : []),
      ...(waits ? whyWaiting(waits, comes && 'THEN_COMES_TO_OURS') : []),
      ...(!waits && comes && atS ? [because('COMES_TO_OURS', { minutes: minutesOf(atS) })] : []),
    ];
  }
  return end ? [because('ON_ITS_WAY', { minutes: minutesOf(end.atS - meeting.atS), lengthM: round(distance(meeting, end)) })] : [];
}

/** Of a force that waits for a flight: until when, and what it does `then`, when it is the one that goes to the other. It has no hour. */
function whyWaiting({ distanceM, drivesS }, then) {
  const minutes = minutesOf(drivesS), until = minutes ? 'WAITS_FOR_PLAYERS' : 'WAITS_IN_RANGE';
  return [because(until, { distanceM, ...(minutes && { minutes }) }), ...(then ? [because(then)] : [])];
}

/** The force that the players help. */
export function whyContact(world, { objective, story: { contact } }) {
  const { stance, line, waits, atS } = contact;
  return [
    ...nearPlace(world.terrain, contact), fromObjective(objective, contact),
    ...(waits ? whyWaiting(waits, stance === 'advances' && 'THEN_GOES_TO_THEM') : []),
    ...(!waits && stance === 'advances' ? [because('COMES_TO_THEM', { minutes: minutesOf(atS) })] : []),
    ...(line ? [because(line === 'water' ? 'WATER_BETWEEN' : 'ROAD_BETWEEN')] : []),
  ];
}

export function whyEscort({ template: { rangeM } }) {
  return [because('ESCORTS_COLUMN'), ...(rangeM ? [because('WEAPON_RANGE', { rangeM, coversObjective: true })] : [])];
}

export const whyDecoy = (world, { objective }, plan) => [
  because('DECOY', { distanceM: round(distance(objective, plan)) }), ...nearPlace(world.terrain, plan),
  because('ON_THE_ROAD', { lengthM: round(plan.lengthM), network: world.terrain.roads.coverage(plan) }),
];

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
    : [fromObjective(objective, plan), ...(objective.pickup ? [because('BESIDE_THE_WAY')] : [])];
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
  if (plan.isHalted) return [because('HALTED'), ...nearPlace(world.terrain, plan), fromObjective(scene.objective, plan)];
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

/** Why helicopters start from the fields. */
export const whyPad = (world, { base, objective }) => [
  because('FORWARD_PAD', { distanceM: round(distance(objective, base)) }), ...nearPlace(world.terrain, base),
];

/** @param {{ x: number, y: number, shoreM: number | null }} place  where it was found: `shoreM`, how far the nearest land is */
export const whyFleet = ({ objective }, place) => [because('SHIP_FOR_FLIGHTS', { distanceM: round(distance(objective, place)) }),
  ...(place.shoreM === null ? [] : [because('OFF_SHORE', { distanceM: round(place.shoreM) })]), because('BACK_AND_FORTH')];

export const whyFighters = (scene, flight) => [because('ACROSS_YOUR_AXIS', { distanceM: round(distance(scene.objective, flight.centre)) })];

/** Why a radar aircraft or a tanker goes round there. */
export const whyPost = ({ distanceM }) => [because('FAR_FROM_ENEMY', { distanceM: round(distanceM) }), because('OUT_OF_THEIR_REACH'),
  because('ALONG_THE_FRONT')];

/** @param {number} startS the hour at which the mission starts */
export function whyRoute(flight, objective, startS) {
  const { route, base, wantedBase, overS, role, hiddenDeg } = flight;
  return [
    ...(wantedBase ? [because('OTHER_BASE', { wanted: nameOf(wantedBase), base: nameOf(base) })] : []),
    because('ROUTE', { lengthM: round(route.lengthM), minutes: round(route.minutes) }),
    // who stays on a racetrack does not go to the objective
    ...(route.silencedM > BRUSH_M ? [because('SILENCED_BEFORE', { distanceM: round(route.silencedM) })] : []),
    ...(route.underFireM ? [because('ROUTE_UNDER_FIRE', { distanceM: round(route.underFireM) })]
      : ['cap', 'sead'].includes(flight.part) || route.silencedM ? [] : [because('ROUTE_AVOIDS_FIRE')]),
    ...(hiddenDeg >= HIDDEN_FROM_DEG ? [because('HIDDEN_BY_GROUND', { horizonDeg: round(hiddenDeg) })] : []),
    ...(role === 'sead' ? [because('HUNTS_FIRST')] : []),
    ...(flight.lift ? [because('TRIPS', { trips: flight.lift.trips, groups: flight.lift.groups })] : []),
    ...(overS === undefined ? [] : [because(flight.lift ? 'LANDS_AT' : 'OVER_AT', { minutes: minutesOf(overS) })]),
    ...whyInTeam(flight, objective, startS),
  ];
}

/** Further than this from H, or all on one side of it, a station is told by the clock. */
const NEAR_H_MIN = 60;

/** What a flight does for the others, and when, counted from the hour of the main ones. `around`: whom it serves is sent elsewhere. */
function whyInTeam({ part, target, hours, route, around }, objective, startS) {
  if (!hours || part === 'main') return [];
  const [before, after] = [minutesOf(hours.objectiveS - hours.onStationS), minutesOf(hours.untilS - hours.objectiveS)];
  if (part === 'attack') return [because('OPENS_THE_WAY', { minutes: before })];
  if (part === 'escort') return [because('GOES_WITH')];
  const [a, b] = [route.points[route.key], route.points[route.last]];
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const { distanceM, headingDeg } = fromObjective(around ?? objective, middle).params;
  const place = part === 'cap' ? [because(around ? 'KEEPS_THE_SKY_OF' : 'KEEPS_THE_SKY', { distanceM, headingDeg })]
    : target ? [because('HUNTS_FROM', { distanceM: round(distance(target, middle)) })] : [];
  const isNearH = [before, after].every((minutes) => minutes >= 0 && minutes <= NEAR_H_MIN);
  return [...place, isNearH ? because('ON_STATION', { before, after })
    : because('ON_STATION_AT', { fromS: startS + hours.onStationS, untilS: startS + hours.untilS })];
}
