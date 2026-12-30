import { CellIndex } from './cells.js';
import { ColumnReader } from './columns.js';

/** The buildings drawn on the game map, where they were read. */
export class Buildings {
  /**
   * In steps (steps.js).
   * @param {{ meta: object, data: Uint8Array }} section @param {object} bounds @returns {Generator<void, Buildings>}
   */
  static *of({ meta: { count }, data }, bounds) {
    const columns = new ColumnReader(data);
    const x = yield* columns.running(count);
    const y = yield* columns.running(count);
    const length = yield* columns.values(count);
    const width = yield* columns.values(count);
    const heading = yield* columns.values(count);
    const index = yield* CellIndex.of(bounds, count, (i, box) => {
      const reach = Math.hypot(length[i], width[i]) / 2;
      box[0] = x[i] - reach;
      box[1] = y[i] - reach;
      box[2] = x[i] + reach;
      box[3] = y[i] + reach;
      return true;
    });
    return new Buildings({ x, y, length, width, heading, count, index });
  }

  constructor(columns) {
    Object.assign(this, columns);
  }

  /**
   * The buildings within a radius, the nearest first. The distance is to the footprint: 0 inside a building.
   * @param {{ x: number, y: number }} point @param {number} radiusM
   * @returns {{ x: number, y: number, lengthM: number, widthM: number, headingDeg: number, distanceM: number }[]}
   */
  near(point, radiusM) {
    const found = new Map();
    this.index.near(point, radiusM, (i) => {
      const distanceM = this.#distance(point, i);
      if (distanceM <= radiusM) found.set(i, distanceM);
    });
    return [...found].sort((p, q) => p[1] - q[1] || p[0] - q[0]).map(([i, distanceM]) => ({
      x: this.x[i], y: this.y[i], lengthM: this.length[i], widthM: this.width[i], headingDeg: this.heading[i], distanceM,
    }));
  }

  #distance(point, i) {
    const angle = (this.heading[i] * Math.PI) / 180;
    const north = point.x - this.x[i];
    const east = point.y - this.y[i];
    const along = Math.abs(north * Math.cos(angle) + east * Math.sin(angle)) - this.length[i] / 2;
    const across = Math.abs(east * Math.cos(angle) - north * Math.sin(angle)) - this.width[i] / 2;
    return Math.hypot(Math.max(along, 0), Math.max(across, 0));
  }
}
