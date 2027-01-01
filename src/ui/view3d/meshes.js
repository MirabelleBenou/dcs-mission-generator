/** The lists of numbers that the graphics card draws from: the ground, the buildings, the trees, the units. No DOM. */
import { PIECE_M, STEP_M, TABLE_M } from './ground.js';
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

const IRON = [0.34, 0.31, 0.42], ARMS_M = 13, STRAND_M = 0.9;
/** Where the arms of a pylon are, and the wires with them, as a share of its height; how far the wires are from the middle. */
const ARM_AT = [0.78, 0.94], ARM_THICK = 0.02, WIRES_AT = 0.47;

/** What is made of iron has no floor line, and the same shade on all sides. */
function ironOf(draw) {
  const shape = new Shape();
  draw(shape);
  const { vertices } = shape;
  for (let i = 0; i < vertices.length; i += VERTEX_NUMBERS) [vertices[i + 8], vertices[i + 9]] = [0, 0.95];
  return vertices;
}

/** A pylon of one metre, that its height stretches: a mast and two arms. Nobody knows what those of each map look like. */
export const pylonShape = () => ironOf(shape => {
  shape.block(WHITE, [-0.05, 0.05], [0, 1], 0.05);
  ARM_AT.forEach(up => shape.block(WHITE, [-0.03, 0.03], [up, up + ARM_THICK], 0.5));
});

/** The wires of a line, at the ends of the arms. */
export const wireShape = () => ironOf(shape => {
  for (const up of ARM_AT) for (const side of [-WIRES_AT, WIRES_AT]) {
    shape.box(WHITE, [-0.5, 0.5], [up, up + ARM_THICK / 2], [side - STRAND_M / ARMS_M / 2, side + STRAND_M / ARMS_M / 2]);
  }
});

/** @param {import('./wires.js').Pylon[]} pylons */
export const pylonPlaces = pylons => pylons.flatMap(({ x, y, z, turn, heightM }) => [
  x, y, z, turn, ARMS_M, heightM, ARMS_M, 0, ...IRON, 0, 0]);
/** @param {import('./wires.js').Wire[]} wires */
export const wirePlaces = wires => wires.flatMap(({ x, y, z, turn, heightM, lengthM }) => [
  x, y, z, turn, ARMS_M, heightM, lengthM, 0, ...IRON, 0, 0]);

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

/** @param {import('./trees.js').Tree[]} trees @param {(x: number, z: number) => number} heightAt */
export function treePlaces(trees, heightAt) {
  const numbers = new Float32Array(trees.length * 13);
  trees.forEach(({ x, z, radiusM, heightM, tint }, i) => numbers.set([x, heightAt(x, z), z, tint * 6, radiusM, heightM, radiusM, 0,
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

/** A square of a grid, `step` points wide, from the point `i` of its corner. */
const twoTriangles = (i, step, count) => [i, i + step * count, i + step, i + step, i + step * count, i + step * (count + 1)];

/** x, y, z and the two slopes of each point of a grid. */
function pointsOf({ x, z, count, stepM, halfM, heights }) {
  const vertices = new Float32Array(count * count * 5), within = place => Math.min(Math.max(place, 0), count - 1);
  const height = (row, column) => heights[within(row) * count + within(column)];
  for (let row = 0, i = 0; row < count; row++) {
    for (let column = 0; column < count; column++, i += 5) {
      vertices[i] = x + column * stepM - halfM;
      vertices[i + 1] = height(row, column);
      vertices[i + 2] = z + row * stepM - halfM;
      vertices[i + 3] = (height(row, column + 1) - height(row, column - 1)) / (2 * stepM);
      vertices[i + 4] = (height(row + 1, column) - height(row - 1, column)) / (2 * stepM);
    }
  }
  return [{ numbers: vertices, attributes: GROUND_ATTRIBUTES }];
}

/**
 * A piece of the ground, then the same seen from afar, with a quarter of the triangles.
 * @param {import('./ground.js').Piece} piece  the points beyond its edges only give its slopes
 * @returns {{ lists: Object[], indices: Uint32Array, close: [number, number], far: [number, number], box: Box }}  `close`, `far`: the first
 *   index and how many
 *
 * @typedef {[number, number, number, number, number, number]} Box  the least and the most x, y and z
 */
export function pieceMesh(piece) {
  const { x, z, count, low, high } = piece, indices = [], half = PIECE_M / 2;
  const squares = step => {
    const from = indices.length;
    for (let row = 1; row < count - 2; row += step) {
      for (let column = 1; column < count - 2; column += step) indices.push(...twoTriangles(row * count + column, step, count));
    }
    return [from, indices.length - from];
  };
  const [close, far] = [squares(1), squares(2)];
  const box = [x - half, x + half, low, high, z - half, z + half];
  return { lists: pointsOf(piece), indices: new Uint32Array(indices), close, far, box };
}

/**
 * The country in large steps, by squares as large as a piece: they are drawn where no piece is.
 * @param {import('./ground.js').HeightGrid} grid
 * @returns {{ lists: Object[], indices: Uint32Array, squares: { x: number, z: number, from: number, count: number }[] }}  row by row
 */
export function countryMesh(grid) {
  const { count, stepM, halfM } = grid, wide = PIECE_M / stepM, across = (count - 1) / wide, indices = [], squares = [];
  for (let i = 0; i < across * across; i++) {
    const [top, left] = [Math.floor(i / across) * wide, i % across * wide], from = indices.length;
    for (let row = top; row < top + wide; row++) {
      for (let column = left; column < left + wide; column++) indices.push(...twoTriangles(row * count + column, 1, count));
    }
    squares.push({ x: grid.x + (left + wide / 2) * stepM - halfM, z: grid.z + (top + wide / 2) * stepM - halfM, from,
      count: indices.length - from });
  }
  return { lists: pointsOf(grid), indices: new Uint32Array(indices), squares };
}

/** The points along a side of the table: its ends, and all the lines of the grid and of its triangles that it may cross. */
const SIDE_POINTS = 2 * TABLE_M / STEP_M + 3;

/** The four sides of the table, as `sideNumbers` places their points: for each, its top then its foot. */
export function sideIndices() {
  return new Uint32Array([0, 1, 2, 3].flatMap(side => Array.from({ length: SIDE_POINTS - 1 }, (_, i) => {
    const at = 2 * (side * SIDE_POINTS + i);
    return [at, at + 2, at + 3, at, at + 3, at + 1];
  }).flat()));
}

/** Where the ground is cut, wherever the table is. @param {import('./ground.js').Ground} ground */
export function sideNumbers(ground, numbers = new Float32Array(4 * SIDE_POINTS * 2 * 5)) {
  const { table: { x, z, halfM } } = ground;
  let i = 0;
  const put = (east, south) => {
    const height = ground.heightAt(east, south);
    for (const foot of [0, 1]) {
      numbers.set([east, height, south, foot, 0], i);
      i += 5;
    }
  };
  // along a line of which the other number does not change: the triangles meet where both parts of a step make a whole one
  const along = (middle, across, place) => {
    const [from, to] = [middle - halfM, middle + halfM], first = Math.floor(from / STEP_M);
    const part = 1 - (across / STEP_M - Math.floor(across / STEP_M));
    place(from);
    for (let step = 0; step < SIDE_POINTS - 2; step++) {
      const at = (first + (step >> 1) + (step & 1 ? part : 0)) * STEP_M;
      place(Math.min(Math.max(at, from), to));
    }
    place(to);
  };
  for (const south of [z - halfM, z + halfM]) along(x, south, east => put(east, south));
  for (const east of [x - halfM, x + halfM]) along(z, east, south => put(east, south));
  return numbers;
}

/** What draws the sides, once `sideNumbers` has written them. */
export const sideLists = numbers => [{ numbers, attributes: GROUND_ATTRIBUTES }];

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

/** A flat square. */
export const square = half => [{ attributes: GROUND_ATTRIBUTES,
  numbers: [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].flatMap(([x, z]) => [x * half, 0, z * half, 0, 0]) }];
