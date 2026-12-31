/**
 * The ground of the view: fine pieces, that come and go as one slides, and the country around them in large steps. The table is the square
 * of it that is shown: it goes with the eye.
 * The frame of the view: x east, z south, in metres from where it was opened; y up, in metres above the lowest point of the first table.
 * No DOM here: the tests run it in Node.
 */
import { clamp } from './vectors.js';

export const TABLE_M = 3000;
/** The side of a piece: four of them make the first table, and twenty the country. */
export const PIECE_M = 750;
export const AROUND_M = 15000;
export const STEP_M = 25;
const AROUND_STEP_M = 125;
const FURTHEST = 4096;                         // pieces from the middle, for their numbers

/** A point of DCS (x north, y east) in the frame of the view. */
export const toView = (centre, { x, y }) => ({ x: y - centre.y, z: centre.x - x });
/** A point of the view in the frame of DCS. */
export const toDcs = (centre, { x, z }) => ({ x: centre.x - z, y: centre.y + x });

/**
 * Where the heights come from: the relief of DCS, else the altitudes of the terrain file, else nothing.
 * @param {{ centre: { x: number, y: number }, relief: Object|null, terrain: Object|null }} given  `relief`: what
 *   reliefAround of rp_ground.js gives
 * @returns {{ heightOf: (x: number, z: number) => number, quality: () => 'fine'|'coarse'|'flat' }}  metres above the sea; `quality` is that
 *   of the heights that were asked for
 */
export function heightSource({ centre, relief, terrain }) {
  let guessed = !relief;
  const heightOf = (x, z) => {
    const point = toDcs(centre, { x, z }), fine = relief ? cubicAt(relief, relief.place(point)) : NaN;
    if (!Number.isNaN(fine)) return Math.max(0, fine);
    const coarse = terrain?.altitudeM(point) ?? 0;
    guessed ||= coarse > 0;                    // no tile is made for the open sea
    return coarse;
  };
  return { heightOf, quality: () => (!guessed ? 'fine' : terrain ? 'coarse' : 'flat') };
}

/** Between the points of a grid, on a curve that goes through them. NaN next to a point that is not known. */
export function cubicAt({ columns, rows, metres }, [column, row]) {
  const left = Math.floor(column), top = Math.floor(row);
  if (left < 1 || top < 1 || left + 2 >= columns || top + 2 >= rows) return NaN;
  const across = weights(column - left), down = weights(row - top);
  let sum = 0;
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) sum += across[i] * down[j] * metres[(top + j - 1) * columns + left + i - 1];
  }
  return sum;
}

/** Catmull-Rom. */
const weights = t => [((2 - t) * t - 1) * t / 2, ((3 * t - 5) * t * t + 2) / 2, ((4 - 3 * t) * t + 1) * t / 2, (t - 1) * t * t / 2];

/** Heights on a square grid, row by row from the north-west; between them, two triangles, like the mesh that is drawn. */
export class HeightGrid {
  /** @param {[number, number]} [middle]  x and z of its middle */
  constructor(sideM, stepM, heightOf, [x, z] = [0, 0]) {
    Object.assign(this, { x, z, stepM, halfM: sideM / 2, count: Math.round(sideM / stepM) + 1 });
    this.heights = new Float32Array(this.count ** 2);
    for (let row = 0, i = 0; row < this.count; row++) {
      for (let column = 0; column < this.count; column++, i++) {
        this.heights[i] = heightOf(x + column * stepM - this.halfM, z + row * stepM - this.halfM);
      }
    }
  }

  at(x, z) {
    const { count, heights, stepM, halfM } = this;
    const column = clamp((x - this.x + halfM) / stepM, 0, count - 1.001), row = clamp((z - this.z + halfM) / stepM, 0, count - 1.001);
    const left = Math.floor(column), top = Math.floor(row), right = column - left, down = row - top, i = top * count + left;
    const [east, south] = [heights[i + 1], heights[i + count]];
    if (right + down < 1) return heights[i] + right * (east - heights[i]) + down * (south - heights[i]);
    const corner = heights[i + count + 1];
    return corner + (1 - right) * (south - corner) + (1 - down) * (east - corner);
  }
}

/** A piece of fine ground, with one point more on each side: what it is beside its neighbours is worked out from the same heights. */
export class Piece extends HeightGrid {
  constructor(heightOf, middle) {
    super(PIECE_M + 2 * STEP_M, STEP_M, heightOf, middle);
    const { count, heights } = this, isInside = place => place > 0 && place < count - 1;
    const own = heights.filter((_, i) => isInside(i % count) && isInside(Math.floor(i / count)));
    /** The lowest and the highest of its points, without those of its neighbours. */
    this.low = own.reduce((least, height) => Math.min(least, height), Infinity);
    this.high = own.reduce((most, height) => Math.max(most, height), -Infinity);
  }

  lower(metres) {
    this.heights = this.heights.map(height => height - metres);
    [this.low, this.high] = [this.low, this.high].map(height => Math.fround(height - metres));
  }
}

const keyOf = (column, row) => (column + FURTHEST) * 2 * FURTHEST + row + FURTHEST;

/** The pieces under a square. @returns {{ key: number, x: number, z: number }[]}  with the middle of each */
export function piecesUnder(x, z, halfM) {
  const first = value => Math.floor((value - halfM) / PIECE_M), last = value => Math.ceil((value + halfM) / PIECE_M) - 1, found = [];
  for (let column = first(x); column <= last(x); column++) {
    for (let row = first(z); row <= last(z); row++) {
      found.push({ key: keyOf(column, row), x: (column + 0.5) * PIECE_M, z: (row + 0.5) * PIECE_M });
    }
  }
  return found;
}

/** Does a square of ground, `halfM` on each side of its middle, touch another? */
export const touches = (one, other, halfM) => Math.max(Math.abs(one.x - other.x), Math.abs(one.z - other.z)) < halfM;

export class Ground {
  /** @param {{ heightOf: Function, quality: Function }} source  from heightSource */
  constructor(source) {
    /** The square that is shown. */
    this.table = { x: 0, z: 0, halfM: TABLE_M / 2, holds: (x, z) => touches(this.table, { x, z }, TABLE_M / 2 + 1e-6) };
    /** @type {Map<number, Piece>} */
    this.pieces = new Map(piecesUnder(0, 0, TABLE_M / 2).map(({ key, x, z }) => [key, new Piece(source.heightOf, [x, z])]));
    this.quality = source.quality();
    const all = [...this.pieces.values()];
    /** The altitude of the lowest point of the first table, above the sea. */
    this.baseM = Math.min(...all.map(({ low }) => low));
    all.forEach(piece => piece.lower(this.baseM));
    this.goAround(source.heightOf);
  }

  /** The country around a point, in large steps. */
  goAround(heightOf, middle) {
    this.around = new HeightGrid(AROUND_M, AROUND_STEP_M, (x, z) => heightOf(x, z) - this.baseM, middle);
  }

  /** The piece under a point; one that ends there will do. Undefined where none has come. */
  pieceAt(x, z) {
    const [column, row] = [x / PIECE_M, z / PIECE_M], { pieces } = this;
    return pieces.get(keyOf(Math.floor(column), Math.floor(row))) ?? pieces.get(keyOf(Math.ceil(column) - 1, Math.ceil(row) - 1));
  }

  heightAt(x, z) {
    return (this.pieceAt(x, z) ?? this.around).at(x, z);
  }

  /** The lowest and the highest that the pieces under the table go. */
  get range() {
    const { table, pieces } = this, under = [...pieces.values()].filter(piece => touches(piece, table, (TABLE_M + PIECE_M) / 2));
    return under.length ? [Math.min(...under.map(({ low }) => low)), Math.max(...under.map(({ high }) => high))] : [0, 0];
  }

  /** The height of the highest point of the table above the lowest. */
  get reliefM() {
    const [low, high] = this.range;
    return high - low;
  }

  /** How much the ground rises to the east and to the south, metre for metre. */
  slopeAt(x, z) {
    const reach = 3, rise = (dx, dz) => (this.heightAt(x + dx, z + dz) - this.heightAt(x - dx, z - dz)) / (2 * reach);
    return [rise(reach, 0), rise(0, reach)];
  }

  /**
   * How far a line goes before it meets the ground.
   * @param {number[]} from @param {number[]} direction @param {number} maxM @param {number} [stretch]  how much the heights are exaggerated
   * @param {{ holds: (x: number, z: number) => boolean }} [reach]  the table alone, for a finger: outside of it there is nothing to touch
   * @returns {number} metres, or Infinity
   */
  hit(from, direction, maxM, stretch = 1, reach = null) {
    const under = metres => {
      const x = from[0] + direction[0] * metres, z = from[2] + direction[2] * metres;
      return (!reach || reach.holds(x, z)) && from[1] + direction[1] * metres < this.heightAt(x, z) * stretch;
    };
    let before = 0;
    for (let metres = 0; metres < maxM; metres += Math.max(STEP_M * 0.4, metres * 0.012)) {
      if (!under(metres)) {
        before = metres;
        continue;
      }
      let after = metres;
      for (let i = 0; i < 12; i++) {
        const middle = (before + after) / 2;
        if (under(middle)) after = middle;
        else before = middle;
      }
      return after;
    }
    return Infinity;
  }
}
