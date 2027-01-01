import { CellIndex } from './cells.js';

/**
 * @typedef {{ x: number, y: number, heightM?: number | null }} LinePlace  with `heightM`, a pylon stands there: its height, or null when
 *   nobody knows it. Without, the line bends there, and how it is held is not known
 */

/** The power lines of a map. A map whose file has none has no PowerLines: where its lines are is not known. */
export class PowerLines {
  #segments;
  #index;
  #zones;

  /**
   * In steps (steps.js).
   * @param {[number, number, number?][][]} lines @param {object} bounds @param {[number, number][][]} [zones]  outside of them, nobody
   *   looked for lines; without any, the whole map was
   * @returns {Generator<void, PowerLines>}
   */
  static *of(lines, bounds, zones) {
    const all = lines.map((line) => Object.freeze(line.map(([x, y, heightM]) => (
      Object.freeze({ x, y, ...(heightM !== undefined && { heightM: heightM || null }) })))));
    yield;
    const segments = all.flatMap((line) => line.slice(1).map((to, i) => [line[i], to]));
    const index = yield* CellIndex.of(bounds, segments.length, (k, box) => {
      const [a, b] = segments[k];
      box[0] = Math.min(a.x, b.x);
      box[1] = Math.min(a.y, b.y);
      box[2] = Math.max(a.x, b.x);
      box[3] = Math.max(a.y, b.y);
      return true;
    });
    return new PowerLines(Object.freeze(all), segments, index, zones);
  }

  constructor(all, segments, index, zones) {
    /** @type {ReadonlyArray<ReadonlyArray<LinePlace>>} */
    this.all = all;
    this.#segments = segments;
    this.#index = index;
    this.#zones = zones;
  }

  /** Were the lines looked for around this point? @param {{ x: number, y: number }} point */
  isKnown(point) {
    return !this.#zones || this.#zones.some((ring) => isInside(ring, point));
  }

  /**
   * The nearest place under a line, and the heading of the line there, 0 to 180: it has no direction.
   * @param {{ x: number, y: number }} point @param {number} maxM
   * @returns {{ x: number, y: number, distanceM: number, headingDeg: number } | null}
   */
  nearest(point, maxM) {
    let best = null;
    this.#index.outward(point, maxM, (k) => {
      const found = projected(point, this.#segments[k]);
      if (!best || found.distanceM < best.distanceM) best = { ...found, k };
    }, () => best?.distanceM ?? Infinity);
    if (!best || best.distanceM > maxM) return null;
    const { k, ...place } = best, [a, b] = this.#segments[k];
    return { ...place, headingDeg: ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 360) % 180 };
  }

  /**
   * Where a straight way passes under lines, in the order in which one meets them.
   * @param {{ x: number, y: number }} from @param {{ x: number, y: number }} to
   * @returns {{ x: number, y: number, alongM: number }[]}
   */
  crossings(from, to) {
    const lengthM = Math.hypot(to.x - from.x, to.y - from.y), middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const found = new Map();
    this.#index.near(middle, lengthM / 2, (k) => {
      const share = shareAt(from, to, this.#segments[k]);
      if (share !== null) found.set(k, share);
    });
    return [...new Set(found.values())].sort((a, b) => a - b)
      .map((share) => ({ x: from.x + share * (to.x - from.x), y: from.y + share * (to.y - from.y), alongM: share * lengthM }));
  }
}

/** The place of a segment nearest to a point. */
function projected(point, [a, b]) {
  const [north, east] = [b.x - a.x, b.y - a.y], square = north * north + east * east;
  const share = square ? Math.min(1, Math.max(0, ((point.x - a.x) * north + (point.y - a.y) * east) / square)) : 0;
  const [x, y] = [a.x + share * north, a.y + share * east];
  return { x, y, distanceM: Math.hypot(point.x - x, point.y - y) };
}

/** How far along a way it crosses a segment, 0 to 1, or null. */
function shareAt(from, to, [a, b]) {
  const [u, v, w] = [[to.x - from.x, to.y - from.y], [b.x - a.x, b.y - a.y], [a.x - from.x, a.y - from.y]];
  const det = u[0] * v[1] - u[1] * v[0];
  if (!det) return null;
  const [s, t] = [(w[0] * v[1] - w[1] * v[0]) / det, (w[0] * u[1] - w[1] * u[0]) / det];
  return s >= 0 && s <= 1 && t >= 0 && t <= 1 ? s : null;
}

function isInside(ring, { x, y }) {
  let odd = false;
  ring.forEach(([bx, by], i) => {
    const [ax, ay] = ring.at(i - 1);
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) odd = !odd;
  });
  return odd;
}
