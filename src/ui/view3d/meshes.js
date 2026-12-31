/** The lists of numbers that the graphics card draws from: the ground, the buildings, the trees, the units. No DOM. */
import { Shape, VERTEX_NUMBERS, WHITE } from './shape.js';
import { unit } from './vectors.js';

/** What each instance of a thing has: x, y, z, heading; width, height, length, longest side; colour; slope of the ground. */
const PLACE_ATTRIBUTES = [[3, 4], [4, 4], [5, 3], [6, 2]];
/** The same for units, and the deck that they stand on: without it, WebGL reads 0. */
export const UNIT_ATTRIBUTES = [...PLACE_ATTRIBUTES, [7, 1]];
const VERTEX_ATTRIBUTES = [[0, 3], [1, 3], [2, 4]];
const GROUND_ATTRIBUTES = [[0, 3], [1, 2]];

const WALL = [0.94, 0.905, 0.83], SHELTER = [0.8, 0.79, 0.72];
const ROOF_SHADE = 1.02;

export const things = (vertices, places, attributes = PLACE_ATTRIBUTES) => [{ numbers: vertices, attributes: VERTEX_ATTRIBUTES },
  { numbers: places, attributes, perInstance: true }];

/** A cube of one metre, that each building stretches. Its foot is at -1: the shader takes it under the ground. */
export function buildingBox() {
  const shape = new Shape();
  shape.block(WHITE, [-0.5, 0.5], [0, 1], 0.5);
  const { vertices } = shape;
  for (let i = 0; i < vertices.length; i += VERTEX_NUMBERS) {
    if (vertices[i + 1] === 0) vertices[i + 1] = -1;
    vertices[i + 9] = vertices[i + 4] > 0.5 ? ROOF_SHADE : 0.95;
    vertices[i + 8] = 0;
  }
  return vertices;
}

/** @param {import('./buildings.js').Building[]} buildings */
export const buildingPlaces = buildings => buildings.flatMap(({ x, y, z, turn, widthM, heightM, lengthM, shelter }) => [
  x, y, z, turn, widthM, heightM, lengthM, 0, ...(shelter ? SHELTER : WALL), 0, 0]);

/** A crown of six sides, a little wider below its middle. */
export function treeCrown() {
  const rings = [[-0.35, 0.92], [0.42, 0.86], [1, 0]], sides = 6, vertices = [];
  const corner = (ring, side) => {
    const [up, wide] = rings[ring], angle = -side * 2 * Math.PI / sides, x = Math.cos(angle), z = Math.sin(angle);
    vertices.push(x * wide, up, z * wide, ...unit([x, 0.45 + up * 0.8, z]), 0.5, Math.max(up, 0), 0, 1);
  };
  for (let side = 0; side < sides; side++) {
    for (const [ring, next] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0], [1, 0], [1, 1], [2, 0]]) corner(ring, side + next);
  }
  return vertices;
}

/** The same from afar, with a quarter of the corners: there are thousands of them. */
export function farCrown() {
  const sides = 5, vertices = [], turn = side => -side * 2 * Math.PI / sides;
  for (let side = 0; side < sides; side++) {
    for (const [angle, wide, up] of [[turn(side), 0.95, 0], [turn(side + 1), 0.95, 0], [turn(side + 0.5), 0, 1]]) {
      const x = Math.cos(angle), z = Math.sin(angle);
      vertices.push(x * wide, up, z * wide, ...unit([x, 0.45 + up * 0.8, z]), 0.5, up, 0, 1);
    }
  }
  return vertices;
}

/** @param {import('./trees.js').Tree[]} trees @param {import('./ground.js').Ground} ground */
export function treePlaces(trees, ground) {
  const numbers = new Float32Array(trees.length * 13);
  trees.forEach(({ x, z, radiusM, heightM, tint }, i) => numbers.set([x, ground.heightAt(x, z), z, tint * 6, radiusM, heightM, radiusM, 0,
    0.47 + tint * 0.09, 0.52 + tint * 0.07, 0.27 + tint * 0.05, 0, 0], i * 13));
  return numbers;
}

/** @param {import('./units.js').ViewUnit[]} units  of one shape */
export const unitPlaces = (units, ground, colourOf) => units.flatMap(({ x, y, z, deckM, turn, flying, shape, group }) => [
  x, y, z, turn, 1, 1, 1, 2 * shape.radiusM, ...colourOf(group.side), ...(flying ? [0, 0] : ground.slopeAt(x, z)), deckM]);

/** What a pin needs: the place and the height of its unit, its colour, the ground under it. */
export const pins = (units, colourOf) => [{ perInstance: true, attributes: [[0, 4], [1, 4], [2, 1], [3, 1]],
  numbers: units.flatMap(({ x, y, z, groundY, deckM, shape, group }) => [x, y, z, shape.heightM, ...colourOf(group.side), 2 * shape.radiusM,
    groundY, deckM]) }];

/**
 * The mesh of a grid of heights, without the squares that `hidden` says.
 * @param {import('./ground.js').HeightGrid} grid @param {(x: number, z: number) => boolean} [hidden]
 */
export function groundMesh({ count, stepM, halfM, heights }, hidden = () => false) {
  const vertices = new Float32Array(count * count * 5), indices = [];
  const height = (row, column) => heights[Math.min(Math.max(row, 0), count - 1) * count + Math.min(Math.max(column, 0), count - 1)];
  for (let row = 0, i = 0; row < count; row++) {
    for (let column = 0; column < count; column++, i++) {
      const x = column * stepM - halfM, z = row * stepM - halfM;
      vertices.set([x, heights[i], z, (height(row, column + 1) - height(row, column - 1)) / (2 * stepM),
        (height(row + 1, column) - height(row - 1, column)) / (2 * stepM)], i * 5);
      if (row === count - 1 || column === count - 1 || hidden(x + stepM / 2, z + stepM / 2)) continue;
      indices.push(...twoTriangles(i, 1, count));
    }
  }
  return { lists: [{ numbers: vertices, attributes: GROUND_ATTRIBUTES }], indices: new Uint32Array(indices) };
}

/** A square of the grid, `step` points wide, from the point `i` of its corner. */
const twoTriangles = (i, step, count) => [i, i + step * count, i + step, i + step, i + step * count, i + step * (count + 1)];

/** How many parts the table has on each side: only those that are in sight are drawn. */
const PARTS = 6;

/**
 * The table, with its triangles sorted by parts, then those of the whole of it seen from afar, a quarter as many.
 * @param {import('./ground.js').HeightGrid} grid
 * @returns {{ lists: Object[], indices: Uint32Array, parts: { box: Box, from: number, count: number }[], far: [number, number] }}  `from`,
 *   `count`: among the indices
 *
 * @typedef {[number, number, number, number, number, number]} Box  the least and the most x, y and z
 */
export function tableMesh(grid) {
  const { count, stepM, halfM, heights } = grid, side = (count - 1) / PARTS, { lists } = groundMesh(grid, () => true), indices = [];
  const parts = partsOf(PARTS, (row, column) => {
    const from = indices.length, [top, left] = [row * side, column * side], inside = [];
    for (let south = top; south < top + side; south++) {
      for (let east = left; east < left + side; east++) indices.push(...twoTriangles(south * count + east, 1, count));
    }
    for (let south = top; south <= top + side; south++) {
      for (let east = left; east <= left + side; east++) inside.push(heights[south * count + east]);
    }
    const at = place => place * stepM - halfM;
    return { from, count: indices.length - from, box: [at(left), at(left + side), Math.min(...inside), Math.max(...inside), at(top),
      at(top + side)] };
  }), all = indices.length;
  for (let south = 0; south < count - 1; south += 2) {
    for (let east = 0; east < count - 1; east += 2) indices.push(...twoTriangles(south * count + east, 2, count));
  }
  return { lists, indices: new Uint32Array(indices), parts, far: [all, indices.length - all] };
}

const partsOf = (count, make) => Array.from({ length: count * count }, (_, i) => make(Math.floor(i / count), i % count));

/** The trees by the same parts. @param {import('./trees.js').Tree[]} trees @param {number} sideM @returns {Tree[][]} */
export function treesByParts(trees, sideM) {
  const parts = partsOf(PARTS, () => []), at = metres => Math.min(PARTS - 1, Math.floor((metres / sideM + 0.5) * PARTS));
  for (const tree of trees) parts[at(tree.z) * PARTS + at(tree.x)].push(tree);
  return parts;
}

/** Is any of this box in what a matrix shows? A box beside a corner may pass for one that is. @param {Box} box @param {Float32Array} m */
export function isInSight([west, east, low, high, north, south], m, stretch) {
  const out = [0, 0, 0, 0, 0, 0];
  for (const x of [west, east]) {
    for (const y of [low * stretch, high * stretch]) {
      for (const z of [north, south]) {
        const [right, up, deep, w] = [0, 1, 2, 3].map(row => m[row] * x + m[row + 4] * y + m[row + 8] * z + m[row + 12]);
        [right < -w, right > w, up < -w, up > w, deep < -w, deep > w].forEach((isOut, side) => { out[side] += isOut ? 1 : 0; });
      }
    }
  }
  return !out.includes(8);
}

/** The four sides of the table. The second number says top (0) or foot (1). */
export function tableSides({ count, stepM, halfM, heights }) {
  const numbers = [], last = count - 1;
  const at = (row, column) => [column * stepM - halfM, heights[row * count + column], row * stepM - halfM];
  for (const place of [i => at(0, i), i => at(last, i), i => at(i, 0), i => at(i, last)]) {
    for (let i = 0; i < last; i++) {
      const [a, b] = [place(i), place(i + 1)];
      for (const [corner, foot] of [[a, 0], [b, 0], [b, 1], [a, 0], [b, 1], [a, 1]]) numbers.push(...corner, foot, 0);
    }
  }
  return [{ numbers, attributes: GROUND_ATTRIBUTES }];
}

/** A flat square. */
export const square = half => [{ attributes: GROUND_ATTRIBUTES,
  numbers: [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].flatMap(([x, z]) => [x * half, 0, z * half, 0, 0]) }];
