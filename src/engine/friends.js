/** Friendly troops on the players' side of the objective: a line to know, not to hit. */

import { distance, headingTo } from '../core/geo.js';
import { DEFENCES, FAMILY_OF } from './kinds.js';
import { findSite } from './place.js';
import { findTemplate, inUse, resolverFor } from './templates.js';

const AREA = { minM: 9000, maxM: 18000, spreadDeg: 40 };
const ENEMY_CLEARANCE_M = 5000;
const ROAD_WITHIN_M = 2500;

/** @returns {object|null} a company that faces the objective, out of reach of its guns */
export function placeFriends(random, world, scene) {
  const { means, order, enemy } = world;
  const id = DEFENCES[FAMILY_OF[order.side]].line.find((t) => inUse(findTemplate(t, means.tables), means.year));
  if (!id) return null;
  const owner = { year: means.year, side: order.side, country: world.mission.countryOf(order.side) };
  const template = resolverFor(owner, means.tables)(id, 'easy');
  const area = { centre: scene.objective, headingDeg: headingTo(scene.objective, scene.bases[0]), ...AREA };
  const enemies = world.mission.groups.filter((g) => g.side === enemy && g.category === 'vehicle');
  const accept = (p) => enemies.every((g) => distance(g, p) >= ENEMY_CLEARANCE_M);
  const site = findSite(random, world, template, area, { side: order.side, face: scene.objective, roadWithinM: ROAD_WITHIN_M, accept });
  return site && { ...site, template };
}
