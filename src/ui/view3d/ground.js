/**
 * The ground of the view: a table of three kilometres in fine steps, and the country around it, for whoever looks from a unit.
 * The frame of the view: x east, z south, in metres from its centre; y up, in metres above the lowest point of the table.
 * No DOM here: the tests run it in Node.
 */
import { clamp } from './vectors.js';

export const TABLE_M = 3000;
export const AROUND_M = 15000;
export const AROUND_STEP_M = 125;
const TABLE_STEP_M = 25;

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
  constructor(sideM, stepM, heightOf) {
    this.halfM = sideM / 2;
    this.stepM = stepM;
    this.count = Math.round(sideM / stepM) + 1;
    this.heights = new Float32Array(this.count ** 2);
    for (let row = 0, i = 0; row < this.count; row++) {
      for (let column = 0; column < this.count; column++, i++) {
        this.heights[i] = heightOf(column * stepM - this.halfM, row * stepM - this.halfM);
      }
    }
  }

  holds(x, z) {
    return Math.abs(x) <= this.halfM && Math.abs(z) <= this.halfM;
  }

  at(x, z) {
    const { count, heights, stepM, halfM } = this;
    const column = clamp((x + halfM) / stepM, 0, count - 1.001), row = clamp((z + halfM) / stepM, 0, count - 1.001);
    const left = Math.floor(column), top = Math.floor(row), right = column - left, down = row - top, i = top * count + left;
    const [east, south] = [heights[i + 1], heights[i + count]];
    if (right + down < 1) return heights[i] + right * (east - heights[i]) + down * (south - heights[i]);
    const corner = heights[i + count + 1];
    return corner + (1 - right) * (south - corner) + (1 - down) * (east - corner);
  }
}

export class Ground {
  /** @param {{ heightOf: Function, quality: Function }} source  from heightSource */
  constructor({ heightOf, quality }) {
    this.table = new HeightGrid(TABLE_M, TABLE_STEP_M, heightOf);
    this.around = new HeightGrid(AROUND_M, AROUND_STEP_M, heightOf);
    this.quality = quality();
    /** The altitude of the lowest point of the table, above the sea. */
    this.baseM = this.table.heights.reduce((least, height) => Math.min(least, height), Infinity);
    for (const grid of [this.table, this.around]) grid.heights = grid.heights.map(height => height - this.baseM);
    /** The height of the highest point of the table above the lowest. */
    this.reliefM = this.table.heights.reduce((most, height) => Math.max(most, height), 0);
  }

  heightAt(x, z) {
    return (this.table.holds(x, z) ? this.table : this.around).at(x, z);
  }

  /** How much the ground rises to the east and to the south, metre for metre. */
  slopeAt(x, z) {
    const reach = 3, rise = (dx, dz) => (this.heightAt(x + dx, z + dz) - this.heightAt(x - dx, z - dz)) / (2 * reach);
    return [rise(reach, 0), rise(0, reach)];
  }

  /**
   * How far a line goes before it meets the ground.
   * @param {number[]} from @param {number[]} direction @param {number} maxM @param {number} [stretch]  how much the heights are exaggerated
   * @param {HeightGrid} [grid]  the table alone, for a finger: outside of it there is nothing to touch
   * @returns {number} metres, or Infinity
   */
  hit(from, direction, maxM, stretch = 1, grid = this.around) {
    const under = metres => {
      const x = from[0] + direction[0] * metres, z = from[2] + direction[2] * metres;
      return grid.holds(x, z) && from[1] + direction[1] * metres < this.heightAt(x, z) * stretch;
    };
    let before = 0;
    for (let metres = 0; metres < maxM; metres += Math.max(TABLE_STEP_M * 0.4, metres * 0.012)) {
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
