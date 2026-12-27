/** Enemy fighters on patrol behind the objective. */

import { distance } from '../core/geo.js';
import { roundM, travel } from './geometry.js';
import { START_UP_MIN } from '../core/limits.js';
import { between } from './random.js';

const BEHIND_M = [18000, 40000];
const SPREAD_DEG = 60;
const HALF_LEG_M = 25000;
const LEG_M = 2 * HALF_LEG_M;
const BASE_CLEARANCE_M = 30000;
const TRIES = 60;
const ALTITUDE_M = 5000;
const SPEED_KMH = 600;
const METRES_PER_MIN = SPEED_KMH * 1000 / 60;
/** The players are still on the ground: no fighter is on its station before they leave. */
const RUN_IN_M = (START_UP_MIN + 1) * METRES_PER_MIN;
const RUN_IN_STEP_M = 10000;

/** Newest first; the first already in service flies. */
const TYPES = {
  east: { coldWar: ['MiG-21Bis', 'MiG-19P', 'MiG-15bis'], modern: ['MiG-29A', 'MiG-21Bis'] },
  nato: { coldWar: ['F-5E-3', 'F-100D', 'F-86F Sabre'], modern: ['F-16C_50', 'F-5E-3'] },
};

/**
 * A flight that comes from far behind, then goes back and forth across the axis of the players until the session ends.
 * @returns {object|null} centre: the middle of its station; x, y: where it starts
 */
export function placeFighters(random, world, scene, count) {
  const { means, terrain, order } = world;
  const { objective, bases, approach } = scene;
  const service = means.tables.serviceYears.aircraft;
  const type = TYPES[means.family][means.period].find((t) => service[t][0] <= means.year);
  if (!type) return null;
  const axis = approach.arrivalDeg;
  const isGood = (p) => terrain.ground(p) !== 'outside' && !bases.some((b) => distance(b, p) < BASE_CLEARANCE_M);
  for (let i = 0; i < TRIES; i++) {
    const centre = travel(objective, axis + 180 + between(random, -SPREAD_DEG, SPREAD_DEG), between(random, ...BEHIND_M));
    const ends = [90, -90].map((side) => round(travel(centre, axis + side, HALF_LEG_M)));
    if (![centre, ...ends].every(isGood)) continue;
    const runIn = runInTo(ends[0], axis + 180 + between(random, -SPREAD_DEG, SPREAD_DEG), axis + 90, isGood);
    if (!runIn) continue;
    const legs = Math.ceil((order.sessionMin * METRES_PER_MIN - RUN_IN_M) / LEG_M);
    const [start, ...ahead] = [...runIn, ...Array.from({ length: legs + 1 }, (_, k) => ends[k % 2])];
    return {
      type, count, centre, ...start, altM: ALTITUDE_M, speedKmh: SPEED_KMH,
      route: ahead.map((p) => ({ ...p, altM: ALTITUDE_M, speedKmh: SPEED_KMH })),
    };
  }
  return null;
}

const round = ({ x, y }) => ({ x: roundM(x), y: roundM(y) });

/** Where the flight starts, far enough to need the time the players take to leave; it waits back and forth when the map is too small. */
function runInTo(end, headingDeg, acrossDeg, isGood) {
  for (let far = RUN_IN_M; far >= RUN_IN_STEP_M; far -= RUN_IN_STEP_M) {
    const start = travel(end, headingDeg, far);
    const beside = travel(start, acrossDeg, HALF_LEG_M);
    if (!isGood(start)) continue;
    const turns = Math.ceil((RUN_IN_M - far) / LEG_M);
    if (turns && !isGood(beside)) continue;
    return [start, ...Array.from({ length: turns }, () => [beside, start]).flat()].map(round);
  }
  return null;
}
