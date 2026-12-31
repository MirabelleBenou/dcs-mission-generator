/** The groups that defend an objective: who stands where. */

import { distance, headingTo, normalDeg } from '../core/geo.js';
import { BASE_MARGIN_M } from '../core/limits.js';
import { angleBetween } from './geometry.js';
import { enemyGround } from './line.js';
import { kindOfSlot } from './names.js';
import { findSite } from './place.js';
import { circleOf, covers, isLongArm } from '../core/threats.js';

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
  // the players may still turn their way in by 50 degrees, once they know what fires: the radar is behind the objective all the same
  earlyWarning: { fromCentre: true, minM: 9000, maxM: 24000, behind: true, spreadDeg: 60, keptDeg: 55 },
};
/** What is a little further forward than the objective is still level with it. */
const LEVEL_M = 300;
const ROAD_WITHIN_M = { short: 2500, guns: 2500, medium: 2500, earlyWarning: 3500 };

/**
 * One defensive group in its place, looking to where the players come from.
 * @returns {object|null} a plan without its reasons, or null when no ground holds it
 */
export function placeDefence(random, world, scene, group) {
  const { bases, approach } = scene;
  const objective = { ...scene.objective, ...scene.objective.covered };
  const sort = kindOfSlot(group.slot);
  const resolve = (layout) => world.means.resolve(group.templateId, group.level, layout);
  const isBehind = behindTheLine(scene.objective);
  const isTheirs = enemyGround(world, scene.objective);
  const spares = ({ rangeM, radiusM }) => (p) => isBehind(p) && isTheirs(p)
    && (!isLongArm(rangeM) || !bases.some((b) => covers(circleOf({ ...p, rangeM, radiusM }), b, BASE_MARGIN_M)));
  const rules = {
    side: world.enemy, face: approach.ip, roadWithinM: ROAD_WITHIN_M[sort], nearOwn: Boolean(objective.airfield),
    wantsView: sort === 'earlyWarning',
  };

  if (group.slot === 'guns' && RING_LAYOUTS.has(group.templateId) && objective.template && objective.radiusM <= RING_AROUND_UP_TO_M) {
    const ring = resolve('B');
    const here = { centre: objective, minM: 0, maxM: 1 };
    const site = findSite(random, world, ring, here, { ...rules, around: true, accept: spares(ring) });
    if (site) return { ...site, template: ring, ring: true };
  }
  const { fromCentre, behind, minM, maxM, spreadDeg, keptDeg } = AREAS[sort];
  // behind friends who face the enemy, it is their line that counts, and not the way of the players
  const isWide = !keptDeg || Boolean(objective.friends);
  const edge = fromCentre ? 0 : objective.radiusM;
  const outskirts = !fromCentre && world.terrain.ground(objective) === 'town' ? OUTSKIRTS_M : 0;
  const headingDeg = depthOf(objective) ?? (behind ? normalDeg(approach.arrivalDeg + 180) : approach.arrivalDeg);
  const area = { centre: objective, minM: edge + minM, maxM: edge + maxM + outskirts, headingDeg, spreadDeg };
  const layouts = random() < 0.5 ? ['A', 'B'] : ['B', 'A'];
  // what was refused on the sides is looked for again between them; and rather there than nowhere
  const narrow = { ...area, spreadDeg: keptDeg };
  const sectors = isWide ? [[area, 180]] : [[area, keptDeg], [narrow, keptDeg], [area, 180]];
  for (const [sector, mostDeg] of sectors) for (const layout of layouts) {
    const template = resolve(layout);
    if (template.moving) continue;
    const accept = (p) => spares(template)(p) && (mostDeg === 180 || angleBetween(headingTo(objective, p), headingDeg) <= mostDeg);
    const site = findSite(random, world, template, sector, { ...rules, accept });
    if (site) return { ...site, template };
  }
  return null;
}

/** Away from the friends who face the enemy, when there are any. */
const depthOf = ({ x, y, friends }) => (friends ? headingTo(friends, { x, y }) : undefined);

/** Where friends face the enemy, what comes with the enemy stands behind it: neither between the two nor further forward on a flank. */
function behindTheLine({ x, y, friends }) {
  if (!friends) return () => true;
  const lineM = distance({ x, y }, friends);
  const behindM = (p) => ((p.x - friends.x) * (x - friends.x) + (p.y - friends.y) * (y - friends.y)) / lineM;
  return (p) => behindM(p) >= lineM - LEVEL_M;
}

const SECOND_M = { nearest: 4000, farthest: 15000, clearance: 1000 };
/** Not under the way in: the players choose when they go there. */
const SECOND_SPREAD_DEG = 110;
const SECOND_ROAD_M = 2500;

/** One more objective a few minutes from the first, and its guard. None of its weapons reaches the first one. */
export function placeSecond(random, world, scene, second) {
  const { objective, bases, approach } = scene;
  const groups = [second, ...second.guard];
  const rangeM = Math.max(...groups.map((g) => world.means.resolve(g.templateId, g.level).rangeM));
  const template = world.means.resolve(second.templateId, second.level);
  const area = {
    centre: objective, minM: Math.max(SECOND_M.nearest, rangeM + SECOND_M.clearance), maxM: SECOND_M.farthest,
    headingDeg: normalDeg(approach.arrivalDeg + 180), spreadDeg: SECOND_SPREAD_DEG,
  };
  const isBehind = behindTheLine(objective);
  const isTheirs = enemyGround(world, objective);
  const accept = (p) => isBehind(p) && isTheirs(p) && !bases.some((b) => distance(b, p) < rangeM + template.radiusM + BASE_MARGIN_M);
  const rules = { side: world.enemy, face: approach.ip, roadWithinM: SECOND_ROAD_M, accept };
  const site = findSite(random, world, template, area, rules);
  if (!site) return null;
  world.ground.occupy(site);
  const guard = second.guard.flatMap((group) => {
    const plan = placeDefence(random, world, { ...scene, objective: { ...site, template } }, group);
    if (plan) world.ground.occupy(plan);
    return plan ? [{ ...group, ...plan }] : [];
  });
  return { ...site, template, guard };
}
