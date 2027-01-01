import { CellIndex } from './cells.js';
import { readNetwork } from './network.js';
import { RouteFinder, alongTo } from './route.js';

/** How far a road is looked for when nothing is said. */
const REACH_M = 4000;
/** How much further than its nearest road a point may be taken to a road, when its nearest one does not lead to the other point. */
const DETOUR_M = 600;

/** So many points of the network say where the roads are; this share of them out of the fine zones is only their edge. */
const [LOOK_AT, STICKS_OUT] = [5000, 0.01];

/** The roads of a theatre: main roads everywhere, every road inside the fine zones. */
export class Roads {
  /** In steps (steps.js). @param {{ meta: object, data: Uint8Array }} section @param {object} bounds @returns {Generator<void, Roads>} */
  static *of(section, bounds) {
    const network = yield* readNetwork(section);
    const segments = yield* CellIndex.of(bounds, network.x.length, (k, box) => {
      if (k === network.start[network.edgeOf[k]]) return false;
      box[0] = Math.min(network.x[k - 1], network.x[k]);
      box[1] = Math.min(network.y[k - 1], network.y[k]);
      box[2] = Math.max(network.x[k - 1], network.x[k]);
      box[3] = Math.max(network.y[k - 1], network.y[k]);
      return true;
    });
    return new Roads(network, segments, section.meta.fineZones);
  }

  constructor(network, segments, fineZones) {
    this.network = network;
    this.segments = segments;
    this.fineZones = fineZones;
    this.edges = fineZones.map(edgesByBand);
    this.finder = new RouteFinder(network);
    /** What #project fills in, so that looking at thousands of segments makes no object. */
    this.spot = { x: 0, y: 0, distanceM: 0 };
  }

  /**
   * 'fine' where every road of the game map is known; elsewhere, 'main' where only the main ones are, and 'none' on a map whose edges
   * have none that we know: DCS has bare ground there, or nothing that could be read.
   * @returns {'fine' | 'main' | 'none'}
   */
  coverage(point) {
    if (this.edges.some((bands) => inside(bands, point))) return 'fine';
    this.around ??= this.#hasRoadsAround() ? 'main' : 'none';
    return this.around;
  }

  /** Are there roads out of the fine zones? A few points that stick out of them do not count. */
  #hasRoadsAround() {
    const { x, y } = this.network, step = Math.max(1, Math.floor(x.length / LOOK_AT));
    const points = Array.from({ length: Math.ceil(x.length / step) }, (_, i) => ({ x: x[i * step], y: y[i * step] }));
    return points.filter((p) => !this.edges.some((bands) => inside(bands, p))).length > points.length * STICKS_OUT;
  }

  /**
   * The nearest place on a road. The heading is that of the road, 0 to 180: it has no direction.
   * @param {{ x: number, y: number }} point @param {number} [maxM]
   * @param {{ tracks?: boolean }} [kinds] `tracks: false`: a track is no road
   * @returns {{ x: number, y: number, distanceM: number, headingDeg: number, main: boolean, track?: true } | null}
   */
  nearest(point, maxM = REACH_M, { tracks = true } = {}) {
    const k = this.#nearestSegment(point, maxM, tracks);
    if (k < 0) return null;
    const { x, y, edgeOf } = this.network;
    const degrees = (Math.atan2(y[k] - y[k - 1], x[k] - x[k - 1]) * 180) / Math.PI;
    return { ...this.#project(point, k), headingDeg: (degrees + 360) % 180, ...this.#rankOf(edgeOf[k]) };
  }

  /**
   * The roads that pass within a radius, each whole from one junction to the next: they may go on past the radius.
   * @param {{ x: number, y: number }} point @param {number} radiusM
   * @returns {{ main: boolean, track?: true, points: { x: number, y: number }[] }[]}
   */
  near(point, radiusM) {
    const { x, y, start, edgeOf } = this.network;
    const found = new Set();
    this.segments.near(point, radiusM, (k) => {
      if (!found.has(edgeOf[k]) && this.#project(point, k).distanceM <= radiusM) found.add(edgeOf[k]);
    });
    return [...found].sort((a, b) => a - b).map((e) => ({
      ...this.#rankOf(e),
      points: Array.from({ length: start[e + 1] - start[e] }, (_, i) => ({ x: x[start[e] + i], y: y[start[e] + i] })),
    }));
  }

  /** A main road, a road, or a track, which alone says so. */
  #rankOf(edge) {
    const { main, track } = this.network;
    return track[edge] ? { main: false, track: true } : { main: main[edge] === 1 };
  }

  /**
   * The shortest way by road between two points, as the game drives it: whatever the rank of the roads, and never against a one-way
   * road, nor by a turn that it does not take. Each point joins its nearest road; when these two roads are not connected, both
   * points join the connected part that costs least off the road, DETOUR_M further than their nearest road at most.
   * @param {{ x: number, y: number }} a @param {{ x: number, y: number }} b
   * @param {{ maxOffRoadM?: number, longestM?: number }} [most] `longestM`: a longer way is none. Whoever wants none longer says so: where
   *   one-way roads leave no way at all, the whole country would be searched for it
   * @returns {{ points: { x: number, y: number }[], lengthM: number, trackM: number, offRoadM: [number, number], isElsewhere?: true }
   *   | null} `points` and `lengthM` cover the road only; `trackM` is how much of it is on tracks; `offRoadM` is the straight distance from
   *   each point to it; `isElsewhere`: no road goes from the one nearest to `a` to the one nearest to `b`, and this way takes another
   */
  path(a, b, { maxOffRoadM = REACH_M, longestM = Infinity } = {}) {
    const fromA = this.#accesses(a, maxOffRoadM);
    const fromB = this.#accesses(b, maxOffRoadM);
    let best = null;
    for (const [part, start] of fromA) {
      const end = fromB.get(part);
      if (end && (!best || start.distanceM + end.distanceM < best.start.distanceM + best.end.distanceM)) best = { start, end };
    }
    if (!best) return null;
    const way = this.finder.find(this.#access(a, best.start.k), this.#access(b, best.end.k), longestM);
    const isNearest = (accesses, { distanceM }) => [...accesses.values()].every((other) => other.distanceM >= distanceM);
    const isElsewhere = !isNearest(fromA, best.start) || !isNearest(fromB, best.end);
    return way && { ...way, offRoadM: [best.start.distanceM, best.end.distanceM], ...(isElsewhere && { isElsewhere }) };
  }

  /** The nearest segment of each connected part, for the parts that are hardly further than the nearest road. */
  #accesses(point, maxM) {
    const found = new Map();
    const nearest = this.#nearestSegment(point, maxM);
    if (nearest < 0) return found;
    const limit = Math.min(maxM, this.#project(point, nearest).distanceM + DETOUR_M);
    const { from, edgeOf, part } = this.network;
    this.segments.near(point, limit, (k) => {
      const { distanceM } = this.#project(point, k);
      if (distanceM > limit) return;
      const key = part[from[edgeOf[k]]];
      const known = found.get(key);
      if (!known) found.set(key, { k, distanceM });
      else if (distanceM < known.distanceM) Object.assign(known, { k, distanceM });
    });
    return found;
  }

  #access(point, k) {
    const { x, y } = this.#project(point, k);
    return { edge: this.network.edgeOf[k], k, alongM: alongTo(this.network, k, x, y), x, y };
  }

  #nearestSegment(point, maxM, withTracks = true) {
    const { track, edgeOf } = this.network;
    let best = -1;
    let bestM = Infinity;
    this.segments.outward(point, maxM, (k) => {
      if (!withTracks && track[edgeOf[k]]) return;
      const { distanceM } = this.#project(point, k);
      if (distanceM < bestM) {
        bestM = distanceM;
        best = k;
      }
    }, () => bestM);
    return bestM <= maxM ? best : -1;
  }

  /** The place of the segment that ends at point `k` nearest to a point; always the same object, read it before the next call. */
  #project(point, k) {
    const { x, y } = this.network;
    const ux = x[k] - x[k - 1];
    const uy = y[k] - y[k - 1];
    const square = ux * ux + uy * uy;
    const share = square ? Math.min(1, Math.max(0, ((point.x - x[k - 1]) * ux + (point.y - y[k - 1]) * uy) / square)) : 0;
    const { spot } = this;
    spot.x = x[k - 1] + share * ux;
    spot.y = y[k - 1] + share * uy;
    spot.distanceM = Math.hypot(point.x - spot.x, point.y - spot.y);
    return spot;
  }
}

/** The edges of a ring, by the bands of y that they cross: a ring of hundreds of points is asked thousands of times in a draw. */
const BAND_M = 2000;
function edgesByBand(ring) {
  const bands = new Map();
  ring.forEach((a, i) => {
    const b = ring.at(i - 1), [from, to] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])].map((y) => Math.floor(y / BAND_M));
    for (let band = from; band <= to; band++) {
      if (!bands.has(band)) bands.set(band, []);
      bands.get(band).push([a, b]);
    }
  });
  return bands;
}

/** Is a point in the ring that has these edges? */
function inside(bands, point) {
  let odd = false;
  for (const [[ax, ay], [bx, by]] of bands.get(Math.floor(point.y / BAND_M)) ?? []) {
    if (ay > point.y !== by > point.y && point.x < ax + ((point.y - ay) / (by - ay)) * (bx - ax)) odd = !odd;
  }
  return odd;
}
