/** The buildings of the map of DCS in the view: where they stand is read on the map, how high they are is supposed. No DOM. */
import { toDcs, toView } from './ground.js';
import { RADIANS, minus } from './vectors.js';

/** Two sheltered stands of an airfield that are closer than this are under one roof. */
const SAME_SHELTER_M = 36;
const SHELTER_ENDS_M = 20, SHELTER_WIDTH_M = 32, SHELTER_ROOF_M = 3;

/**
 * @typedef {Object} Building
 * @property {number} x  @property {number} z  @property {number} y  the ground at its middle, in the frame of the view
 * @property {number} turn  the heading of its length, radians
 * @property {number} lengthM  @property {number} widthM  @property {number} heightM
 * @property {boolean} shelter  of aircraft, from the stands of an airfield
 */

/**
 * The height of a building of which only the footprint is known: that of the kind that has the closest one. Around Homs, where DCS was
 * asked what stands there, it is the height of the right kind nine times out of ten.
 * @param {{ kind: string, footprintM: [number, number], heightM: number }[]} scenery  of unit_sizes.json
 */
export function supposedHeightM(scenery, lengthM, widthM) {
  const away = ({ footprintM: [length, width] }) => Math.hypot(Math.log(length / lengthM), Math.log(width / widthM));
  return scenery.reduce((best, kind) => (away(kind) < away(best) ? kind : best)).heightM;
}

/**
 * The buildings around a point of the view, and the shelters of its airfields, as far as `reachM`.
 * @param {Object|null} terrain @param {Object[]} scenery  of unit_sizes.json
 * @param {{ x: number, y: number }} centre  of the view @param {(x: number, z: number) => number} heightAt
 * @param {{ x: number, z: number }} spot
 * @returns {Building[]}
 */
export function buildingsAround(terrain, scenery, centre, heightAt, spot, reachM) {
  if (!terrain) return [];
  const point = toDcs(centre, spot), close = ({ x, y }) => Math.hypot(x - point.x, y - point.y) < reachM;
  const known = terrain.buildings.near(point, reachM)
    .map(building => ({ ...building, heightM: supposedHeightM(scenery, building.lengthM, building.widthM), shelter: false }));
  return [...known, ...freeShelters(terrain).filter(close)].map(({ x, y, headingDeg, lengthM, widthM, heightM, shelter }) => {
    const place = toView(centre, { x, y });
    return { ...place, y: heightAt(place.x, place.z), turn: headingDeg * RADIANS, lengthM, widthM, heightM, shelter };
  });
}

const sheltersIn = new WeakMap();

/** The shelters of all the airfields where the map has no building, worked out once: two stands are under one roof wherever one looks. */
function freeShelters(terrain) {
  if (!sheltersIn.has(terrain)) {
    sheltersIn.set(terrain, terrain.airfields.flatMap(({ stands }) => sheltersOf(stands.filter(({ sheltered }) => sheltered)))
      .filter(shelter => terrain.buildings.near(shelter, 0).length === 0));
  }
  return sheltersIn.get(terrain);
}

/** Shelters are not on the map: they are worked out from the stands under them, by twos when they touch. */
export function sheltersOf(stands) {
  const left = [...stands], shelters = [];
  while (left.length) {
    const stand = left.shift(), gap = other => Math.hypot(other.x - stand.x, other.y - stand.y);
    const beside = left.findIndex(other => gap(other) < SAME_SHELTER_M);
    const other = beside < 0 ? stand : left.splice(beside, 1)[0];
    shelters.push({ x: (stand.x + other.x) / 2, y: (stand.y + other.y) / 2, lengthM: gap(other) + 2 * SHELTER_ENDS_M,
      widthM: SHELTER_WIDTH_M, heightM: stand.heightM + SHELTER_ROOF_M, shelter: true,
      headingDeg: Math.round(Math.atan2(other.y - stand.y, other.x - stand.x) / RADIANS + 360) % 180 });
  }
  return shelters;
}

/**
 * The first building that a line meets.
 * @param {Building[]} buildings @param {number[]} from @param {number[]} direction @param {number} maxM @param {number} [stretch]
 * @returns {{ metres: number, building: Building | null }}
 */
export function hitBuilding(buildings, from, direction, maxM, stretch = 1) {
  let nearest = { metres: maxM, building: null };
  for (const building of buildings) {
    const { x, y, z, turn, widthM, heightM, lengthM } = building, away = minus(from, [x, y * stretch, z]);
    const cos = Math.cos(turn), sin = Math.sin(turn);
    // in the frame of the building: its width, its height, its length
    const start = [away[0] * cos + away[2] * sin, away[1], away[2] * cos - away[0] * sin];
    const step = [direction[0] * cos + direction[2] * sin, direction[1], direction[2] * cos - direction[0] * sin];
    const half = [widthM / 2, heightM, lengthM / 2];
    let enter = 0, leave = nearest.metres;
    for (let axis = 0; axis < 3; axis++) {
      const one = (-half[axis] - start[axis]) / step[axis], two = (half[axis] - start[axis]) / step[axis];
      enter = Math.max(enter, Math.min(one, two));
      leave = Math.min(leave, Math.max(one, two));
    }
    if (enter < leave) nearest = { metres: enter, building };
  }
  return nearest;
}
