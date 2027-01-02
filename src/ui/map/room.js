/**
 * Where something that was refused, or that stands on unusual ground, could go: the closest place around that takes it without fault, for
 * a column on a road. Pure: the tests run it in
 * Node. The operation itself says what goes, in a dry run; what is looked at before only spares it the places that it would refuse anyway.
 */
import { distance, headingTo, normalDeg, offset, pathLength } from '../../core/geo.js';
import { groundProblem } from '../../core/ground.js';
import { groups } from '../../core/views.js';
import { alongPath, legsM } from '../../engine/geometry.js';

/** How far from the finger we look. */
export const ROOM_M = 3000;
const RINGS_M = [...steps(100, 1000, 100), ...steps(1250, ROOM_M, 250)];
const APART_M = 60;                    // from what is there already
const ALONG_M = 50;
const STRAIGHT_ON_DEG = 60;
const NOBODY = new Set();

/**
 * @typedef {{ x: number, y: number, isOnRoad?: boolean, path?: { x: number, y: number }[], headM?: number }} Spot  for a column: its path,
 *   and how far along it the first vehicle is
 * @typedef {Object} Order  what is put
 * @property {string} label
 * @property {string} category  of the thing
 * @property {(spot: Spot) => Iterable<{ op: string, input: Object }[]>} operationsAt  what to try at a place, the best first
 * @property {(terrain: Object, point: { x: number, y: number }) => Spot[]} [spotsFirst]  the places to try before all the others
 * @property {number} [apartM]  how far it stays from what is there already
 * @property {Set<number>} [moved]  the units that go there: they do not stand in their own way
 * @property {number} [withinM]  how far it is worth looking
 */

/**
 * The closest place that takes it, with the operations that put it there, or null when there is none around.
 * @param {Object} store @param {{ x: number, y: number }} point @param {Order} order
 * @returns {{ spot: Spot, operations: { op: string, input: Object }[] } | null}
 */
export function closestRoom(store, point, { label, category, operationsAt, spotsFirst = () => [], apartM = APART_M, moved = NOBODY,
  withinM = Infinity }) {
  const { state } = store, terrain = store.lookedAt ?? store.terrain;
  if (!terrain) return null;
  const isApart = apartFrom(state, point, apartM, moved), stands = (kind, pos, how) => !groundProblem(terrain, kind, pos, how);
  // where the ground is not known, near the coast say, nobody can call a place free
  const isSure = spot => !terrain.isBare || terrain.ground(spot) === (category === 'ship' ? 'water' : 'land');
  // the units of a template, which say where they are
  const fits = ({ input }) => (input.groups ?? []).every(piece => piece.units
    .every(({ pos, look }) => stands(piece.category, pos, { aircraft: Boolean(look), ship: Boolean(look) }) && isApart(pos)));
  // a search reads the ground, even when the person who asks for it may put things anywhere
  const dry = asked => (store.dry ? store.dry('apply_batch', asked) : store.run('apply_batch', { ...asked, dryRun: true }, label));
  const goes = operations => operations.every(fits) && dry({ label, operations }).ok;
  for (const spots of [spotsFirst(terrain, point), ringsAround(point)]) {
    for (const spot of spots) {
      if (distance(spot, point) >= withinM || !isSure(spot)) continue;
      if (!stands(category, spot, { road: spot.isOnRoad }) || !isApart(spot)) continue;
      for (const operations of operationsAt(spot)) if (goes(operations)) return { spot, operations };
    }
  }
  return null;
}

/** Nothing goes on top of what stands there: the same place is not offered twice. */
function apartFrom(state, point, metres, moved) {
  const units = groups(state).flatMap(group => group.units).filter(unit => !moved.has(unit.id) && distance(unit, point) < 2 * ROOM_M);
  return place => units.every(unit => distance(unit, place) >= metres);
}

/** Places all around, the closest first. */
export const ringsAround = point => RINGS_M.flatMap(farM => {
  const count = Math.max(8, Math.round(2 * Math.PI * farM / (farM > 1000 ? 250 : 200)));
  return Array.from({ length: count }, (_, i) => offset(point, 360 * i / count, farM));
});

/**
 * Where a column can stand on the roads, the closest first: it looks along the road, as much as it can to `aheadDeg`.
 * @param {Object} terrain @param {{ x: number, y: number }} point @param {number} lengthM  of the column @param {number} aheadDeg
 * @returns {Spot[]}
 */
export function roadSpots({ roads }, point, lengthM, aheadDeg) {
  const ways = roads.near(point, ROOM_M).map(({ points }) => points), endingAt = endsOf(ways);
  const spots = ways.flatMap(way => {
    const { path, tailM } = withTail(towards(way, aheadDeg), endingAt, lengthM), lengths = legsM(path), wayM = pathLength(way);
    return steps(tailM, tailM + wayM, ALONG_M).filter(headM => headM >= lengthM)
      .map(headM => ({ ...placeAt(path, headM, lengths), isOnRoad: true, path, headM }));
  });
  const farM = new Map(spots.map(spot => [spot, distance(spot, point)]));
  return spots.filter(spot => farM.get(spot) <= ROOM_M).sort((a, b) => farM.get(a) - farM.get(b));
}

const placeAt = (path, headM, lengths) => {
  const { x, y } = alongPath(path, headM, lengths);
  return { x, y };
};
const angleBetween = (a, b) => Math.abs(normalDeg(a - b + 180) - 180);
const towards = (way, deg) => (angleBetween(headingTo(way[0], way.at(-1)), deg) > 90 ? way.toReversed() : way);

/** The roads by the junction where they end, each in the way that leads there. */
function endsOf(ways) {
  const ends = new Map();
  for (const way of ways.flatMap(points => [points, points.toReversed()])) {
    const key = keyOf(way.at(-1));
    ends.set(key, [...(ends.get(key) ?? []), way]);
  }
  return endPoint => ends.get(keyOf(endPoint)) ?? [];
}
const keyOf = ({ x, y }) => `${x} ${y}`;

/** A road with what leads straight to it, until the whole column is on it. */
function withTail(way, endingAt, lengthM) {
  let path = way, tailM = 0;
  while (tailM < lengthM) {
    const ahead = headingTo(path[0], path[1]), turnOf = other => angleBetween(headingTo(other.at(-2), other.at(-1)), ahead);
    const [before] = endingAt(path[0]).filter(other => turnOf(other) < STRAIGHT_ON_DEG).sort((a, b) => turnOf(a) - turnOf(b));
    if (!before) break;
    path = [...before, ...path.slice(1)];
    tailM += pathLength(before);
  }
  return { path, tailM };
}

function steps(from, to, by) {
  return Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by);
}
