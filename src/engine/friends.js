/** Friendly troops on the players' side of the objective: a line to know, not to hit. */

import { distance, headingTo } from '../core/geo.js';
import { driveOf } from './drive.js';
import { DEFENCES, FAMILY_OF } from './kinds.js';
import { distanceToPath } from './geometry.js';
import { ourGround, placeOnWay } from './line.js';
import { findSite } from './place.js';
import { findTemplate, inUse, resolverFor } from './templates.js';
import { ARMED_CLEARANCE_M } from './troops.js';

const AREA = { minM: 9000, maxM: 18000, spreadDeg: 40 };
/** Behind a front line, where the players cross it, when nothing of ours can stand as close as that to the objective. */
const AT_LINE = { minM: 1000, maxM: 14000 };
/** A column drives to where they would stand: beside its road, then. */
const BESIDE_DEG = 75;
const ENEMY_CLEARANCE_M = 5000;
const ROAD_WITHIN_M = 2500;

/** @returns {object|null} a company that faces the objective, out of reach of its guns */
export function placeFriends(random, world, scene) {
  const { means, order, enemy } = world;
  const id = DEFENCES[FAMILY_OF[order.side]].line.find((t) => inUse(findTemplate(t, means.tables), means.year));
  if (!id) return null;
  const owner = { year: means.year, side: order.side, country: world.mission.countryOf(order.side) };
  const template = resolverFor(owner, means.tables)(id, 'easy');
  const enemies = world.mission.groups.filter((g) => g.side === enemy && g.category === 'vehicle');
  // a column of an earlier draw that somebody kept is on its way too
  const roads = [...scene.roads, ...enemies.map((g) => driveOf(world.terrain, g, world.tables)?.points).filter(Boolean)];
  const { objective, bases: [base] } = scene;
  const area = { centre: objective, headingDeg: headingTo(objective, base), ...AREA, ...(roads.length && { spreadDeg: BESIDE_DEG }) };
  const isOurs = ourGround(world);
  const accept = (p) => isOurs(p) && enemies.every((g) => distance(g, p) >= ENEMY_CLEARANCE_M)
    && roads.every((road) => distanceToPath(p, road) >= ARMED_CLEARANCE_M + template.radiusM);
  const rules = { side: order.side, face: objective, roadWithinM: ROAD_WITHIN_M, accept };
  const isClose = !world.line || world.line.depthM(objective, enemy) < AREA.maxM;
  const findIn = (where, wanted) => findSite(random, world, template, where, wanted);
  const atLine = () => findIn({ centre: placeOnWay(world, objective, base), ...AT_LINE },
    { ...rules, accept: (p) => accept(p) && distance(p, objective) > AREA.minM });
  const site = (isClose && findIn(area, rules)) || (world.line && atLine());
  return site ? { ...site, template } : null;
}
