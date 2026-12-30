/** Enemy fighters on patrol behind the objective. */

import { distance } from '../core/geo.js';
import { roundM, travel } from './geometry.js';
import { START_UP_MIN } from '../core/limits.js';
import { enemyGround } from './line.js';
import { between } from './random.js';

const BEHIND_M = [18000, 40000];
const SPREAD_DEG = 60;
const HALF_LEG_M = 25000;
const LEG_M = 2 * HALF_LEG_M;
const BASE_CLEARANCE_M = 30000;
const TRIES = 60;
/** A front line bends, and leaves less sky on its other side. */
const [TRIES_AT_LINE, WIDER_AT_LINE_DEG] = [240, 100];
const ALTITUDE_M = 5000;
const SPEED_KMH = 600;
const METRES_PER_MIN = SPEED_KMH * 1000 / 60;
/** The players are still on the ground: no fighter is on its station before they leave. */
const RUN_IN_M = (START_UP_MIN + 1) * METRES_PER_MIN;
const RUN_IN_STEP_M = 10000;
const COMES_FROM_M = 80000;

/** Newest first; the first already in service flies. */
const TYPES = {
  east: { coldWar: ['MiG-21Bis', 'MiG-19P', 'MiG-15bis'], modern: ['MiG-29A', 'MiG-21Bis'] },
  nato: { coldWar: ['F-5E-3', 'F-100D', 'F-86F Sabre'], modern: ['F-16C_50', 'F-5E-3'] },
};

/**
 * A flight that comes from far behind, then goes back and forth across the axis of the players: until the session ends, or during a few
 * minutes when somebody of ours is there to meet it.
 * @param {{ fromS: number, untilS: number }} [stay] when it is on its station; without it, from before the players leave
 * @returns {object|null} centre: the middle of its station; x, y: where it starts, at `startS` when that is not at once
 */
export function placeFighters(random, world, scene, count, stay = null) {
  const { means, terrain, order } = world;
  const { objective, bases, approach } = scene;
  const service = means.tables.serviceYears.aircraft;
  const type = TYPES[means.family][means.period].find((t) => service[t][0] <= means.year);
  if (!type) return null;
  const axis = approach.arrivalDeg;
  const isTheirs = enemyGround(world, objective);
  const isGood = (p) => isTheirs(p) && terrain.ground(p) !== 'outside' && !bases.some((b) => distance(b, p) < BASE_CLEARANCE_M);
  for (let i = 0; i < (world.line ? TRIES_AT_LINE : TRIES); i++) {
    const spreadDeg = i < TRIES ? SPREAD_DEG : WIDER_AT_LINE_DEG;
    const centre = travel(objective, axis + 180 + between(random, -spreadDeg, spreadDeg), between(random, ...BEHIND_M));
    const ends = [90, -90].map((side) => round(travel(centre, axis + side, HALF_LEG_M)));
    if (![centre, ...ends].every(isGood)) continue;
    const from = axis + 180 + between(random, -SPREAD_DEG, SPREAD_DEG);
    const runIn = stay ? comeFrom(ends[0], from, isGood) : runInTo(ends[0], from, axis + 90, isGood);
    if (!runIn) continue;
    const onStationM = stay ? (stay.untilS - stay.fromS) / 60 * METRES_PER_MIN : order.sessionMin * METRES_PER_MIN - RUN_IN_M;
    const legs = Math.ceil(onStationM / LEG_M);
    const back = stay ? runIn : [];
    const [start, ...ahead] = [...runIn, ...Array.from({ length: legs + 1 }, (_, k) => ends[k % 2]), ...back];
    const startS = stay && Math.max(0, Math.round(stay.fromS - distance(start, ends[0]) / METRES_PER_MIN * 60));
    return {
      type, count, centre, ...start, altM: ALTITUDE_M, speedKmh: SPEED_KMH, ...(startS && { startS }),
      route: ahead.map((p) => ({ ...p, altM: ALTITUDE_M, speedKmh: SPEED_KMH })),
    };
  }
  return null;
}

/** From as far as the map allows: whoever has a radar sees it come. */
function comeFrom(end, headingDeg, isGood) {
  for (let far = COMES_FROM_M; far >= RUN_IN_STEP_M; far -= RUN_IN_STEP_M) {
    const start = travel(end, headingDeg, far);
    if (isGood(start)) return [round(start)];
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
