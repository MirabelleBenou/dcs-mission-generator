/** Where a unit may stand: the terrain, what is already there, and the airfields and helicopter bases to keep away from. */

import { distance, offset } from '../core/geo.js';
import { roundDeg, roundM, samplesOf } from './geometry.js';
import { FOREIGN_AIRFIELD_M, HELICOPTER_BASE_M } from '../core/limits.js';
import { isNearLine } from '../core/power-lines.js';
import { RAIL_CLEARANCE_M, isNearRail } from '../core/rails.js';

/** For whoever keeps off every airfield, his own ones too. */
export const NOBODY = 'nobody';
const CELL_M = 1000;
/** Airfields are few, and asked about from far: small cells would mean hundreds of empty ones to look in. */
const AIRFIELD_CELL_M = 10000;
const ROAD_CLEARANCE_M = 12;
const KERB_M = 5;
const GAP_M = 30;
const LANE_STEP_M = 100;
const STATIC_EXTRA_M = 30;
const SITE_MARGIN_M = 60;
const OWN_AIRFIELD_M = 1500;

/** Steepest ground, by what stands on it. */
const MAX_SLOPE_DEG = { static: 6, site: 8, radar: 8, support: 12, guard: 12 };

/**
 * @param {object} terrain
 * @param {{ x: number, y: number, side: string|null }[]} airfields
 * @param {{ x: number, y: number, side: string }[]} helicopterBases
 * @param {{ x: number, y: number, category: string }[]} standing the units already in the mission
 * @param {{ x: number, y: number, radiusM: number }[]} keptSites those of earlier draws
 * @param {object} tables
 */
export function createGround(terrain, { airfields, helicopterBases, standing, keptSites }, tables) {
  const points = createPointIndex();
  const sites = [...keptSites];
  const airfieldIndex = createPointIndex(AIRFIELD_CELL_M);
  airfields.forEach((a) => airfieldIndex.add(a, 0, a));
  standing.forEach((u) => points.add(u, u.category === 'static' ? STATIC_EXTRA_M : 0));

  const gapOf = (unit) => GAP_M + (unit.category === 'static' ? STATIC_EXTRA_M : 0);
  const roadGapOf = ({ category, type }) => Math.max(ROAD_CLEARANCE_M, category === 'static' ? halfSize(type, tables) + KERB_M : 0);
  const isPad = ({ category, type }) => category === 'static' && tables.statics.types[type]?.category === 'Heliports';
  const isFree = (unit) => terrain.ground(unit) === 'free' && terrain.slopeDeg(unit) <= MAX_SLOPE_DEG[unit.part]
    && !points.anyWithin(unit, gapOf(unit)) && !(isPad(unit) && isNearLine(terrain, unit))
    && !isNearRail(terrain, unit, Math.max(RAIL_CLEARANCE_M, roadGapOf(unit)));

  return {
    /** May these units stand here: this ground, its neighbours, no railway, no road, no line by a pad? The roads come last, they are slow */
    holds: (units) => units.every(isFree) && !units.some((u) => terrain.roads.nearest(u, roadGapOf(u))),

    /** No neighbour close to this point, whatever the ground. */
    isClear: (point, gapM) => !points.anyWithin(point, gapM),

    /** A group near an airfield of another side would take it. */
    tooCloseToBase(point, side, { marginM = 0, nearOwn = false } = {}) {
      if (helicopterBases.some((b) => b.side !== side && distance(b, point) < HELICOPTER_BASE_M + marginM)) return true;
      return airfieldIndex.anyWithin(point, FOREIGN_AIRFIELD_M + marginM, (a) => a.side !== side)
        || (!nearOwn && airfieldIndex.anyWithin(point, OWN_AIRFIELD_M));
    },

    /** Does this circle keep clear of the sites already drawn? */
    apart: (point, radiusM) => sites.every((s) => distance(s, point) >= s.radiusM + radiusM + SITE_MARGIN_M),

    /** Keeps a lane clear, on so many metres on each side: somebody of the same side drives there. */
    keepLane: (line, halfWidthM) => samplesOf(line, Math.min(LANE_STEP_M, halfWidthM / 2))
      .forEach((p) => points.add(p, halfWidthM - GAP_M)),

    /** Keeps the ground of a plan, and of the groups that came with it, for them alone. */
    occupy(plan) {
      [plan, ...(plan.guard || [])].forEach(({ x, y, radiusM, units }) => {
        units.forEach((u) => points.add(u, u.category === 'static' ? STATIC_EXTRA_M : 0));
        sites.push({ x, y, radiusM });
      });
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

/** Points kept by square, a kilometre wide usually, so that a mission of thousands of units costs nothing to ask. */
function createPointIndex(cellM = CELL_M) {
  const cells = new Map();
  const key = (i, j) => i * 100003 + j;
  return {
    add(p, extraM, tag) {
      const k = key(Math.floor(p.x / cellM), Math.floor(p.y / cellM));
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push({ x: p.x, y: p.y, extraM, tag });
    },
    anyWithin(p, radiusM, wanted = () => true) {
      const reach = Math.ceil((radiusM + STATIC_EXTRA_M) / cellM);
      const [ci, cj] = [Math.floor(p.x / cellM), Math.floor(p.y / cellM)];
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
