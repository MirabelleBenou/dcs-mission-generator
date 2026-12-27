import { CellIndex } from './cells.js';
import { ColumnReader } from './columns.js';

/** The buildings drawn on the game map, where they were read. */
export class Buildings {
  /** @param {{ meta: object, data: Uint8Array }} section @param {object} bounds */
  constructor({ meta, data }, bounds) {
    const columns = new ColumnReader(data);
    this.x = columns.running(meta.count);
    this.y = columns.running(meta.count);
    this.length = columns.values(meta.count);
    this.width = columns.values(meta.count);
    this.heading = columns.values(meta.count);
    this.count = meta.count;
    this.index = new CellIndex(bounds, meta.count, (i, box) => {
      const reach = Math.hypot(this.length[i], this.width[i]) / 2;
      box[0] = this.x[i] - reach;
      box[1] = this.y[i] - reach;
      box[2] = this.x[i] + reach;
      box[3] = this.y[i] + reach;
      return true;
    });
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
