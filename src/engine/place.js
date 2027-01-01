/** Finds a place for a group that stays where it is. */

import { distance, headingTo, normalDeg } from '../core/geo.js';
import { isTown } from '../export/picture.js';
import { travel } from './geometry.js';
import { placeUnits } from './ground.js';
import { heightAbove, maskTowards } from './heights.js';
import { between } from './random.js';

const TRIES = 550;
const WIDER_AFTER = 350;
/** Open ground first, with no road through the middle; a clearing in a wood or a small field only when nothing else is left. */
const OPEN_WITHIN_M = 300;
const OPEN_SHARE = 0.6;
const SHORT_LOOK_M = 200;
const TURNS_DEG = [0, 15, -15, 30, -30];
/** A radar or a mast takes the best of this many places. */
const PLACES_TO_COMPARE = 10;

/**
 * @typedef {object} SiteRules
 * @property {string} side the side of the group
 * @property {{ x: number, y: number }} face what the group looks at
 * @property {number} [roadWithinM] a road no further than this
 * @property {boolean} [nearOwn] may stand beside an airfield of its own side
 * @property {boolean} [around] may surround another site: only its units keep their distance
 * @property {boolean} [wantsView] a radar or a mast: of a few places, the one that sees furthest towards `face`
 * @property {(p: { x: number, y: number }) => boolean} [accept]
 * @property {boolean} [isSame] the group already stood at this point, and only turns: what was asked of the point is not asked again
 */

/**
 * The group at this very point, turned at most 30 degrees away from what it should face, or null.
 * @param {object} resolved a template resolved at the origin with a heading of 0
 * @param {SiteRules} rules
 */
export function siteAt(world, resolved, point, rules) {
  const { ground, terrain } = world;
  if (!rules.isSame) {
    if (!rules.around && (terrain.ground(point) !== 'free' || !ground.apart(point, resolved.radiusM))) return null;
    if (ground.tooCloseToBase(point, rules.side, { marginM: resolved.radiusM, nearOwn: rules.nearOwn })) return null;
    if (rules.accept && !rules.accept(point)) return null;
  }
  const straight = headingTo(point, rules.face);
  for (const turn of TURNS_DEG) {
    const headingDeg = normalDeg(straight + turn);
    const units = placeUnits(resolved.units, point, headingDeg);
    if (!ground.holds(units)) continue;
    const road = rules.roadWithinM ? roadNear(terrain, point, rules.roadWithinM) : null;
    if (rules.roadWithinM && !road) return null;
    return { ...point, headingDeg, units, radiusM: resolved.radiusM, roadM: road ? road.distanceM : null };
  }
  return null;
}

/** A short look first: near a town, thousands of streets lie within a kilometre. */
const roadNear = (terrain, point, withinM) => terrain.roads.nearest(point, Math.min(SHORT_LOOK_M, withinM))
  || terrain.roads.nearest(point, withinM);

/**
 * Draws places in a ring, or in a sector of it, until one holds.
 * @param {{ centre: object, minM: number, maxM: number, headingDeg?: number, spreadDeg?: number }} area
 * @returns {object|null} null when nothing fits: the group is then not placed at all
 */
export function findSite(random, world, resolved, area, rules) {
  const wanted = rules.wantsView && world.terrain.altitudeM ? PLACES_TO_COMPARE : 1;
  const found = [];
  for (let i = 0; i < TRIES && found.length < wanted; i++) {
    const wider = i < WIDER_AFTER ? 1 : 1.25;
    const azimuth = area.headingDeg === undefined ? random() * 360 : area.headingDeg + (random() * 2 - 1) * area.spreadDeg * wider;
    const point = travel(area.centre, azimuth, between(random, area.minM, area.maxM));
    if (i < WIDER_AFTER && !rules.around && !isOpen(world.terrain, point, resolved.radiusM)) continue;
    const site = siteAt(world, resolved, point, rules);
    if (site) found.push(site);
  }
  if (found.length < 2) return found[0] || null;
  const viewOf = (site) => viewScore(world.terrain, site, rules.face);
  return found.map((site) => ({ site, score: viewOf(site) })).reduce((a, b) => (b.score > a.score ? b : a)).site;
}

/** What a place is worth to a radar or a mast: high above what surrounds it, and nothing in the way. In metres. */
export const viewScore = (terrain, point, towards) => heightAbove(terrain, point) - 100 * maskTowards(terrain, point, towards);

const isOpen = (terrain, point, radiusM) => terrain.freeShare(point, OPEN_WITHIN_M) >= OPEN_SHARE
  && !terrain.roads.passesBy(point, radiusM / 2);

/** The towns of a map that are towns, by its list: every reason of a draw asks for them. */
const townsOf = new WeakMap();
function realTowns(towns) {
  if (!townsOf.has(towns)) townsOf.set(towns, towns.filter(isTown));
  return townsOf.get(towns);
}

/** What a pilot can find on his map, for the reader of the reasons: the nearest town or airfield. The map also names barracks and dams. */
export function nearestPlace({ towns, airfields }, point) {
  let best = null;
  [...realTowns(towns), ...airfields].forEach(({ name, x, y }) => {
    const distanceM = distance({ x, y }, point);
    if (!best || distanceM < best.distanceM) best = { name, distanceM, headingDeg: headingTo({ x, y }, point) };
  });
  return best;
}
