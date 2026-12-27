/** Where a unit may stand: the terrain, what is already there, and the airfields and helicopter bases to keep away from. */

import { distance, offset } from '../core/geo.js';
import { roundDeg, roundM } from './geometry.js';

const CELL_M = 1000;
const ROAD_CLEARANCE_M = 12;
const KERB_M = 5;
const GAP_M = 30;
const STATIC_EXTRA_M = 30;
const SITE_MARGIN_M = 60;
const FOREIGN_AIRFIELD_M = 4000;
const OWN_AIRFIELD_M = 1500;
const HELICOPTER_BASE_M = 3000;

/** Steepest ground, by what stands on it. */
const MAX_SLOPE_DEG = { static: 6, site: 8, radar: 8, support: 12, guard: 12 };

/**
 * @param {object} terrain
 * @param {{ x: number, y: number, side: string|null }[]} airfields
 * @param {{ x: number, y: number, side: string }[]} helicopterBases
 * @param {{ x: number, y: number, category: string }[]} standing the units already in the mission
 * @param {object} tables
 */
export function createGround(terrain, { airfields, helicopterBases, standing }, tables) {
  const points = createPointIndex();
  const sites = [];
  const airfieldIndex = createPointIndex();
  airfields.forEach((a) => airfieldIndex.add(a, 0, a));
  const claimed = new Set();
  const isOf = (airfield, side) => airfield.side === side || (claimed.has(airfield.id) && airfield.side === null);
  standing.forEach((u) => points.add(u, u.category === 'static' ? STATIC_EXTRA_M : 0));

  const gapOf = (unit) => GAP_M + (unit.category === 'static' ? STATIC_EXTRA_M : 0);
  const roadGapOf = ({ category, type }) => Math.max(ROAD_CLEARANCE_M, category === 'static' ? halfSize(type, tables) + KERB_M : 0);
  const isFree = (unit) => terrain.ground(unit) === 'free' && terrain.slopeDeg(unit) <= MAX_SLOPE_DEG[unit.part]
    && !points.anyWithin(unit, gapOf(unit));

  return {
    /** May these units stand here, on this ground, beside these neighbours and off the roads? The roads come last: they take longer. */
    holds: (units) => units.every(isFree) && !units.some((u) => terrain.roads.nearest(u, roadGapOf(u))),

    /** No neighbour close to this point, whatever the ground. */
    isClear: (point, gapM) => !points.anyWithin(point, gapM),

    /** A group near an airfield of another side would take it. */
    tooCloseToBase(point, side, { radiusM = 0, nearOwn = false } = {}) {
      if (helicopterBases.some((b) => b.side !== side && distance(b, point) < HELICOPTER_BASE_M + radiusM)) return true;
      return airfieldIndex.anyWithin(point, FOREIGN_AIRFIELD_M + radiusM, (a) => !isOf(a, side))
        || (!nearOwn && airfieldIndex.anyWithin(point, OWN_AIRFIELD_M));
    },

    /** Does this circle keep clear of the sites already drawn? */
    apart: (point, radiusM) => sites.every((s) => distance(s, point) >= s.radiusM + radiusM + SITE_MARGIN_M),

    /** A neutral airfield that the enemy defends is no longer neutral. */
    claim: (airfield) => claimed.add(airfield.id),

    /** Keeps the ground of a plan for it alone. */
    occupy(plan) {
      plan.units.forEach((u) => points.add(u, u.category === 'static' ? STATIC_EXTRA_M : 0));
      sites.push({ x: plan.x, y: plan.y, radiusM: plan.radiusM });
    },
  };
}

/** From the middle of a building to its corners. */
function halfSize(type, { statics }) {
  const known = statics.types[type];
  return known && known.sizeM ? Math.hypot(...known.sizeM) / 2 : 0;
}

/** Turns and moves units resolved at the origin with a heading of 0. */
export function placeUnits(units, origin, headingDeg) {
  return units.map((u) => {
    const at = offset(origin, headingDeg, u.x, u.y);
    return { ...u, x: roundM(at.x), y: roundM(at.y), headingDeg: roundDeg(u.headingDeg + headingDeg) };
  });
}

/** Points kept by square kilometre, so that a mission of thousands of units costs nothing to ask. */
function createPointIndex() {
  const cells = new Map();
  const key = (i, j) => i * 100003 + j;
  return {
    add(p, extraM, tag) {
      const k = key(Math.floor(p.x / CELL_M), Math.floor(p.y / CELL_M));
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push({ x: p.x, y: p.y, extraM, tag });
    },
    anyWithin(p, radiusM, wanted = () => true) {
      const reach = Math.ceil((radiusM + STATIC_EXTRA_M) / CELL_M);
      const [ci, cj] = [Math.floor(p.x / CELL_M), Math.floor(p.y / CELL_M)];
      for (let i = ci - reach; i <= ci + reach; i++) {
        for (let j = cj - reach; j <= cj + reach; j++) {
          const cell = cells.get(key(i, j));
          if (cell && cell.some((q) => distance(p, q) < radiusM + q.extraM && wanted(q.tag))) return true;
        }
      }
      return false;
    },
  };
}
