/** Finds a place for a group that stays where it is. */

import { distance, headingTo, normalDeg } from '../core/geo.js';
import { travel } from './geometry.js';
import { placeUnits } from './ground.js';
import { between } from './random.js';

const TRIES = 700;
const WIDER_AFTER = 400;
const TURNS_DEG = [0, 15, -15, 30, -30, 45, -45];

/**
 * @typedef {object} SiteRules
 * @property {string} side the side of the group
 * @property {{ x: number, y: number }} face what the group looks at
 * @property {number} [roadWithinM] a road no further than this
 * @property {boolean} [nearOwn] may stand beside an airfield of its own side
 * @property {boolean} [around] may surround another site: only its units keep their distance
 * @property {(p: { x: number, y: number }) => boolean} [accept]
 */

/**
 * The group at this very point, turned at most 45 degrees away from what it should face, or null.
 * @param {object} resolved a template resolved at the origin with a heading of 0
 * @param {SiteRules} rules
 */
export function siteAt(world, resolved, point, rules) {
  const { ground, terrain } = world;
  if (!rules.around && (terrain.ground(point) !== 'free' || !ground.apart(point, resolved.radiusM))) return null;
  if (ground.tooCloseToBase(point, rules.side, rules.nearOwn) || (rules.accept && !rules.accept(point))) return null;
  const road = rules.roadWithinM ? terrain.roads.nearest(point, rules.roadWithinM) : null;
  if (rules.roadWithinM && !road) return null;
  const straight = headingTo(point, rules.face);
  for (const turn of TURNS_DEG) {
    const headingDeg = normalDeg(straight + turn);
    const units = placeUnits(resolved.units, point, headingDeg);
    if (units.every((u) => ground.holds(u))) {
      return { ...point, headingDeg, units, radiusM: resolved.radiusM, roadM: road ? road.distanceM : null };
    }
  }
  return null;
}

/**
 * Draws places in a ring, or in a sector of it, until one holds.
 * @param {{ centre: object, minM: number, maxM: number, headingDeg?: number, spreadDeg?: number }} area
 * @returns {object|null} null when nothing fits: the group is then not placed at all
 */
export function findSite(random, world, resolved, area, rules) {
  for (let i = 0; i < TRIES; i++) {
    const wider = i < WIDER_AFTER ? 1 : 1.25;
    const azimuth = area.headingDeg === undefined ? random() * 360 : area.headingDeg + (random() * 2 - 1) * area.spreadDeg * wider;
    const point = travel(area.centre, azimuth, between(random, area.minM, area.maxM));
    const site = siteAt(world, resolved, point, rules);
    if (site) return site;
  }
  return null;
}

/** The nearest named place, for the reader of the reasons. */
export function nearestTown(terrain, point) {
  let best = null;
  terrain.towns.forEach((town) => {
    const d = distance(town, point);
    if (!best || d < best.distanceM) best = { town, distanceM: d };
  });
  return best;
}
