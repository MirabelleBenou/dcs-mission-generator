import { byPieces } from './steps.js';

/** Side of the squares used to find things near a point, in metres. */
const SIDE_M = 1000;

/** Things filed by the squares they touch, to find those near a point without reading them all. They are filed in steps (steps.js). */
export class CellIndex {
  /**
   * @param {{ minX: number, maxX: number, minY: number, maxY: number }} bounds
   * @param {number} count
   * @param {(item: number, box: Float64Array) => boolean} boxOf writes minX, minY, maxX, maxY of an item; false leaves it out
   * @returns {Generator<void, CellIndex>}
   */
  static *of(bounds, count, boxOf) {
    const index = new CellIndex(bounds);
    yield* index.#fill(count, boxOf);
    return index;
  }

  constructor(bounds) {
    this.minX = bounds.minX;
    this.minY = bounds.minY;
    this.across = Math.ceil((bounds.maxX - bounds.minX) / SIDE_M) + 1;
    this.along = Math.ceil((bounds.maxY - bounds.minY) / SIDE_M) + 1;
    this.first = new Int32Array(this.across * this.along + 1);
  }

  *#fill(count, boxOf) {
    yield* this.#file(count, boxOf, (cell) => this.first[cell + 1]++);
    for (let i = 1; i < this.first.length; i++) this.first[i] += this.first[i - 1];
    this.items = new Int32Array(this.first[this.first.length - 1]);
    const next = this.first.slice();
    yield* this.#file(count, boxOf, (cell, item) => { this.items[next[cell]++] = item; });
  }

  *#file(count, boxOf, put) {
    const box = new Float64Array(4);
    yield* byPieces(count, (from, to) => {
      for (let item = from; item < to; item++) {
        if (!boxOf(item, box)) continue;
        const lastI = this.#column(box[2] - this.minX, this.across);
        const lastJ = this.#column(box[3] - this.minY, this.along);
        for (let i = this.#column(box[0] - this.minX, this.across); i <= lastI; i++) {
          for (let j = this.#column(box[1] - this.minY, this.along); j <= lastJ; j++) put(i * this.along + j, item);
        }
      }
    });
  }

  #column(metres, count) {
    return Math.min(Math.max(Math.floor(metres / SIDE_M), 0), count - 1);
  }

  /** Calls `visit` for every item filed within a radius of a point; an item can come twice. */
  near(point, radiusM, visit) {
    const lastI = Math.floor((point.x + radiusM - this.minX) / SIDE_M);
    for (let i = Math.floor((point.x - radiusM - this.minX) / SIDE_M); i <= lastI; i++) {
      const lastJ = Math.floor((point.y + radiusM - this.minY) / SIDE_M);
      for (let j = Math.floor((point.y - radiusM - this.minY) / SIDE_M); j <= lastJ; j++) this.#visit(i, j, visit);
    }
  }

  /**
   * Does any item filed within a radius of a point pass the test? It stops at the first one. What lies past the edge of the map is filed in
   * the last squares before it: these are looked at from there.
   * @param {(item: number) => boolean} test
   */
  some(point, radiusM, test) {
    const [dx, dy] = [point.x - this.minX, point.y - this.minY];
    const lastI = this.#column(dx + radiusM, this.across), lastJ = this.#column(dy + radiusM, this.along);
    for (let i = this.#column(dx - radiusM, this.across); i <= lastI; i++) {
      for (let j = this.#column(dy - radiusM, this.along); j <= lastJ; j++) {
        const cell = i * this.along + j;
        for (let k = this.first[cell]; k < this.first[cell + 1]; k++) if (test(this.items[k])) return true;
      }
    }
    return false;
  }

  /**
   * Looks around a point, one ring of squares after the other, until nothing nearer can be left.
   * @param {(item: number) => void} visit
   * @param {() => number} bestM the distance of the nearest thing met so far
   */
  outward(point, maxM, visit, bestM) {
    const ci = Math.floor((point.x - this.minX) / SIDE_M);
    const cj = Math.floor((point.y - this.minY) / SIDE_M);
    for (let ring = 0; (ring - 1) * SIDE_M < Math.min(maxM, bestM()); ring++) {
      for (let i = ci - ring; i <= ci + ring; i++) {
        const step = Math.abs(i - ci) === ring ? 1 : 2 * ring;
        for (let j = cj - ring; j <= cj + ring; j += step) this.#visit(i, j, visit);
      }
    }
  }

  #visit(i, j, visit) {
    if (!(i >= 0 && i < this.across && j >= 0 && j < this.along)) return;
    const cell = i * this.along + j;
    for (let k = this.first[cell]; k < this.first[cell + 1]; k++) visit(this.items[k]);
  }
}
