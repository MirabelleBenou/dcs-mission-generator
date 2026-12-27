/** The groups that defend the objective: who stands where. */

import { distance, headingTo, normalDeg } from '../core/geo.js';
import { findSite } from './place.js';

const BASE_MARGIN_M = 4000;
const SHORT_ARM_M = 3000;
/** No unit stands among houses, so the guards of a building in town are looked for as far as this. */
const OUTSKIRTS_M = 2000;
const RING_AROUND_UP_TO_M = 170;
const RING_LAYOUTS = new Set(['east-air-defence', 'east-air-defence-modern', 'nato-vulcan']);

/** Ring around the edge of the objective, and sector from the axis the players will arrive by. */
const AREAS = {
  close: { minM: 120, maxM: 500, spreadDeg: 180 },
  guns: { minM: 250, maxM: 1000, spreadDeg: 90 },
  light: { minM: 250, maxM: 1100, spreadDeg: 90 },
  short: { minM: 1600, maxM: 3800, spreadDeg: 55 },
  medium: { fromCentre: true, minM: 7000, maxM: 15000, behind: true, spreadDeg: 100 },
  earlyWarning: { fromCentre: true, minM: 9000, maxM: 24000, behind: true, spreadDeg: 65 },
};
const ROAD_WITHIN_M = { short: 2500, guns: 2500, medium: 2500, earlyWarning: 3500 };

/**
 * One defensive group in its place.
 * @returns {object|null} a plan without its reasons, or null when no ground holds it
 */
export function placeDefence(random, world, scene, slot, group) {
  const { objective, bases } = scene;
  const axis = headingTo(objective, bases[0]);
  const { side } = world.means;
  const resolve = (layout) => world.means.resolve(group.templateId, group.level, layout);
  const outOfBases = ({ rangeM }) => (p) => rangeM < SHORT_ARM_M || bases.every((b) => distance(b, p) > rangeM + BASE_MARGIN_M);
  const rules = { side, face: bases[0], roadWithinM: ROAD_WITHIN_M[slot], nearOwn: Boolean(objective.airfield) };

  if (slot === 'guns' && RING_LAYOUTS.has(group.templateId) && objective.template && objective.radiusM <= RING_AROUND_UP_TO_M) {
    const ring = resolve('B');
    const here = { centre: objective, minM: 0, maxM: 1 };
    const site = findSite(random, world, ring, here, { ...rules, around: true, accept: outOfBases(ring) });
    if (site) return { ...site, template: ring, ring: true };
  }
  const { fromCentre, behind, minM, maxM, spreadDeg } = AREAS[slot];
  const edge = fromCentre ? 0 : objective.radiusM;
  const outskirts = !fromCentre && world.terrain.ground(objective) === 'town' ? OUTSKIRTS_M : 0;
  const headingDeg = behind ? normalDeg(axis + 180) : axis;
  const area = { centre: objective, minM: edge + minM, maxM: edge + maxM + outskirts, headingDeg, spreadDeg };
  for (const layout of random() < 0.5 ? ['A', 'B'] : ['B', 'A']) {
    const template = resolve(layout);
    if (template.moving) continue;
    const site = findSite(random, world, template, area, { ...rules, accept: outOfBases(template) });
    if (site) return { ...site, template };
  }
  return null;
}
