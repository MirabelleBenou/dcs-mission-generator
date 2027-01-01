/** Where life may stand: away from whatever leaves or passes, from what is there already, from the runways, the roads and the houses. */
import { boxAt, discAt, gapM, lineOf } from '../../core/gaps.js';
import { distance, offset } from '../../core/geo.js';
import { hasGround } from '../../core/ground.js';
import { isAircraft } from '../../core/kinds.js';
import { isNearRail } from '../../core/rails.js';
import { LANDS } from '../../core/route.js';
import { typeInfo } from '../../core/tables.js';
import { groups } from '../../core/views.js';
import { distanceToPath } from '../geometry.js';

/** Between a thing and an aircraft that leaves: its blast, its rotor. */
export const FROM_DEPARTURE_M = 25;
const FROM_RUNWAY_M = 110, RUNWAY_END_M = 400;
const FROM_ROAD_M = 6, FROM_RAIL_M = 12, FROM_HOUSE_M = 5, FROM_WAY_M = 30, FROM_OTHERS_M = 4;
const MAX_SLOPE_DEG = 6;
/** From one end of a runway to the other, and so far beyond. */
export const axisOf = (runway, beyondM = 0) => [1, -1]
  .map((way) => offset(runway, runway.headingDeg, way * (runway.lengthM / 2 + beyondM)));
/** How far the nearest runway of an airfield is; infinitely, when nobody knows where they are. */
export const toRunwayM = ({ runways }, p) => Math.min(Infinity, ...runways.filter(({ lengthM }) => lengthM)
  .map((runway) => distanceToPath(p, axisOf(runway))));
/** Half of a thing whose size nobody knows. */
const USUAL_RADIUS_M = 5;
/** From the middle of an airfield: its furthest stands are 4 km from it. */
const AROUND_M = 6000;
/** Between what is put on a stand and what stands or passes there: a hand, half of a road. */
const BESIDE_M = 0.3, FROM_COLUMN_M = 5;

const sizeOf = (tables, category, type) => typeInfo(tables, category, type)?.sizeM ?? (category === 'static'
  ? typeInfo(tables, 'plane', type)?.sizeM ?? typeInfo(tables, 'helicopter', type)?.sizeM : undefined);

/**
 * @param {{ state: object, terrain: object|null, tables: object }} world @param {{ x: number, y: number, field?: object }} base
 */
export function roomAround({ state, terrain, tables }, base) {
  const isNear = (one) => distance(one, base) < AROUND_M, all = groups(state);
  const standing = all.flatMap(({ category, route, units }) => (isAircraft(category) && route[0]?.type === 'turningPoint' ? []
    : units.filter((unit) => isNear(unit)).map(({ x, y, type, headingDeg }) => {
      const sizeM = sizeOf(tables, category, type), radiusM = sizeM ? Math.hypot(sizeM[0], sizeM[1]) / 2 : USUAL_RADIUS_M;
      return { x, y, radiusM, shape: sizeM ? boxAt({ x, y }, headingDeg, sizeM) : discAt({ x, y }, radiusM), leaves: isAircraft(category) };
    })));
  // where somebody lands outside of an airfield or comes to take men, and the ways of the columns
  const isOutside = (point) => point.airbaseId === null && point.padUnitId === null && (LANDS.includes(point.type) || point.tasks > 0);
  const landings = all.filter(({ category }) => isAircraft(category))
    .flatMap(({ route }) => route.slice(1).filter((point) => isNear(point) && isOutside(point)));
  const ways = all.filter(({ category, route }) => category === 'vehicle' && route.length > 1 && route.some(isNear))
    .map(({ route }) => route);
  const runways = (base.field?.runways ?? []).filter(({ lengthM }) => lengthM).map((runway) => axisOf(runway, RUNWAY_END_M));
  const taken = [], strips = (base.field?.runways ?? []).filter(({ lengthM }) => lengthM);
  const isOffRunways = (p, radiusM) => strips.every((runway) => distanceToPath(p, axisOf(runway)) >= (runway.widthM || 0) / 2 + radiusM);
  const beaten = [...strips.map((runway) => [axisOf(runway), (runway.widthM || 0) / 2]), ...ways.map((way) => [way, FROM_COLUMN_M])]
    .map(([path, aside]) => [lineOf(path.map(({ x, y }) => [x, y])), aside]);
  const isClear = (p, radiusM) => standing.every((one) => distance(p, one) >= (one.leaves ? FROM_DEPARTURE_M + radiusM
    : one.radiusM + radiusM + FROM_OTHERS_M)) && taken.every((one) => distance(p, one) >= one.radiusM + radiusM + FROM_OTHERS_M);
  return {
    /** Is it beside every runway, all of it? */
    isOffRunways,
    /** Is a shape of src/core/gaps.js around that point in a building that the map knows? `reachM`: no further than that from the point */
    isBuilt: (shape, p, reachM) => Boolean(terrain?.buildings.near(p, reachM)
      .some((house) => gapM(shape, boxAt(house, house.headingDeg, [house.lengthM, house.widthM])) <= 0)),
    /** Does a shape of src/core/gaps.js touch nothing of the mission, and is it beside the runways and the way of each column? */
    isLoose: (shape) => beaten.every(([line, aside]) => gapM(shape, line) >= aside)
      && standing.every((one) => gapM(shape, one.shape) >= BESIDE_M),
    /** Neither beside an aircraft that leaves, nor on a runway that runs by. */
    isOutOfTheWay: (p, radiusM) => isOffRunways(p, radiusM)
      && standing.every((one) => !one.leaves || distance(p, one) >= FROM_DEPARTURE_M + radiusM),
    /** Nothing leaves from near there, and nothing stands there. */
    isClear,
    /** Keeps a place for what was put there. */
    take: (p, radiusM) => taken.push({ x: p.x, y: p.y, radiusM }),
    /** Open ground, off the airfield: what is known of it, for on a map without its ground nobody can say. */
    isOpen: (p, radiusM) => hasGround(terrain) && terrain.ground(p) === 'free' && terrain.slopeDeg(p) <= MAX_SLOPE_DEG
      && isClear(p, radiusM) && landings.every((one) => distance(p, one) >= FROM_DEPARTURE_M * 2 + radiusM)
      && runways.every((axis) => distanceToPath(p, axis) >= FROM_RUNWAY_M + radiusM)
      && ways.every((way) => distanceToPath(p, way) >= FROM_WAY_M + radiusM)
      && !terrain.roads.nearest(p, FROM_ROAD_M + radiusM) && !isNearRail(terrain, p, FROM_RAIL_M + radiusM)
      && !terrain.buildings.near(p, FROM_HOUSE_M + radiusM).length,
  };
}
