/** Enemy fighters on patrol behind the objective. */

import { distance, headingTo } from '../core/geo.js';
import { roundM, travel } from './geometry.js';
import { between } from './random.js';

const BEHIND_M = [18000, 40000];
const SPREAD_DEG = 60;
const HALF_LEG_M = 10000;
const BASE_CLEARANCE_M = 30000;
const TRIES = 40;
const ALTITUDE_M = 5000;
const SPEED_KMH = 700;
const LEG_COUNT = 8;

/** Newest first; the first already in service flies. */
const TYPES = {
  east: { coldWar: ['MiG-21Bis', 'MiG-19P', 'MiG-15bis'], modern: ['MiG-29A', 'MiG-21Bis'] },
  nato: { coldWar: ['F-5E-3', 'F-100D', 'F-86F Sabre'], modern: ['F-16C_50', 'F-5E-3'] },
};

/** @returns {object|null} a flight that goes back and forth across the axis of the players */
export function placeFighters(random, world, scene, count) {
  const { means, terrain } = world;
  const { objective, bases } = scene;
  const service = means.tables.serviceYears.aircraft;
  const type = TYPES[means.family][means.period].find((t) => service[t][0] <= means.year);
  if (!type) return null;
  const axis = headingTo(objective, bases[0]);
  for (let i = 0; i < TRIES; i++) {
    const centre = travel(objective, axis + 180 + between(random, -SPREAD_DEG, SPREAD_DEG), between(random, ...BEHIND_M));
    const ends = [90, -90].map((side) => travel(centre, axis + side, HALF_LEG_M)).map((p) => ({ x: roundM(p.x), y: roundM(p.y) }));
    if (ends.some((p) => terrain.ground(p) === 'outside') || bases.some((b) => distance(b, centre) < BASE_CLEARANCE_M)) continue;
    return {
      type, count, x: ends[0].x, y: ends[0].y, altM: ALTITUDE_M, speedKmh: SPEED_KMH,
      route: Array.from({ length: LEG_COUNT }, (_, k) => ({ ...ends[(k + 1) % 2], altM: ALTITUDE_M, speedKmh: SPEED_KMH })),
    };
  }
  return null;
}
