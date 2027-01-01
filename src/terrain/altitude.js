import { ColumnReader } from './columns.js';

/** Radius of the Earth as radio and radar see it, four thirds of the real one: what is far sinks a little less. */
const EARTH_M = 8.5e6;
/** The nearest ground looked at for a horizon: closer, the altitudes are too far apart to tell. */
const NEAREST_M = 500;
const LOOK_EVERY_M = 250;

/** The altitude of the ground, known at points 500 m apart and drawn straight between them. */
export class Altitude {
  /** In steps (steps.js). @param {{ meta: object, data: Uint8Array }} section @returns {Generator<void, Altitude>} */
  static *of({ meta, data }) {
    return new Altitude(meta, yield* new ColumnReader(data).values(meta.rows * meta.columns));
  }

  constructor(meta, steps) {
    this.north = meta.north;
    this.west = meta.west;
    this.cellM = meta.cellM;
    this.rows = meta.rows;
    this.columns = meta.columns;
    this.stepM = meta.stepM;
    /** How far off the altitudes usually are, when they were read on the map of the game and not in the game; else null. */
    this.withinM = meta.withinM ?? null;
    /** Altitudes in steps plus one; 0 where the relief is not known. */
    this.steps = steps;
    const { columns } = this;
    for (let i = 0; i < steps.length;) {
      for (let column = 0, west = 0; column < columns; column++, i++) {
        const north = i >= columns ? steps[i - columns] : 0;
        west = steps[i] += (west + north) >> 1;
      }
    }
  }

  /** Metres above the sea; NaN next to where the relief is not known. */
  at(x, y) {
    const { columns, steps } = this;
    const row = Math.min(Math.max((this.north - x) / this.cellM - 0.5, 0), this.rows - 1);
    const column = Math.min(Math.max((y - this.west) / this.cellM - 0.5, 0), columns - 1);
    const top = Math.min(Math.floor(row), this.rows - 2);
    const left = Math.min(Math.floor(column), columns - 2);
    const i = top * columns + left;
    const [a, b, c, d] = [steps[i], steps[i + 1], steps[i + columns], steps[i + columns + 1]];
    if (!a || !b || !c || !d) return NaN;
    const down = row - top;
    const right = column - left;
    return ((a + (b - a) * right) * (1 - down) + (c + (d - c) * right) * down - 1) * this.stepM;
  }

  /** The highest angle at which the ground stands in a direction, in degrees; NaN when the point itself is not known. */
  horizonDeg(point, headingDeg, heightM, reachM) {
    const eye = this.at(point.x, point.y) + heightM;
    if (Number.isNaN(eye)) return NaN;
    const north = Math.cos((headingDeg * Math.PI) / 180);
    const east = Math.sin((headingDeg * Math.PI) / 180);
    let steepest = -Infinity;
    for (let far = NEAREST_M; far <= reachM; far += LOOK_EVERY_M) {
      const rise = this.at(point.x + far * north, point.y + far * east) - eye - (far * far) / (2 * EARTH_M);
      if (rise > steepest * far) steepest = rise / far;
    }
    return (Math.atan(steepest) * 180) / Math.PI;
  }
}
