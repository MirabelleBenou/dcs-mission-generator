import { BACKWARDS, FORWARDS, gap } from './network.js';

/** What `via` says of the nodes where a search starts: the way there goes by the first end of the edge, or by its last one. */
const [BY_FIRST, BY_LAST] = [-1, -2];

/**
 * A place on a road: edge `edge`, `alongM` metres from its first end, between the points `k - 1` and `k` of the network.
 * @typedef {{ edge: number, k: number, alongM: number, x: number, y: number }} Access
 */

/** Finds shortest ways on a network. Its working arrays are made once; a stamp tells which entries belong to the current search. */
export class RouteFinder {
  /** @param {ReturnType<import('./network.js').readNetwork>} network */
  constructor(network) {
    this.network = network;
    this.cost = new Float64Array(network.nodes);
    this.via = new Int32Array(network.nodes);
    this.stamp = new Int32Array(network.nodes);
    this.search = 0;
    this.heap = new Heap(2 * network.edges + 4);
  }

  /**
   * The shortest way between two places on the roads; null when none goes there, be it for the roads that go one way only, or none that is
   * no longer than `longestM`.
   * @param {Access} a @param {Access} b @param {number} [longestM]
   * @returns {{ points: { x: number, y: number }[], lengthM: number, trackM: number } | null} `trackM`: how much of it is on tracks
   */
  find(a, b, longestM = Infinity) {
    const { network } = this;
    if (network.part[network.from[a.edge]] !== network.part[network.from[b.edge]]) return null;
    const against = a.alongM < b.alongM ? BACKWARDS : a.alongM > b.alongM ? FORWARDS : null;
    const direct = a.edge === b.edge && network.way[a.edge] !== against ? Math.abs(a.alongM - b.alongM) : Infinity;
    const { lengthM, last, byFirst } = this.#explore(a, b, direct, longestM);
    if (lengthM === Infinity || lengthM > longestM) return null;
    if (last < 0) return { points: this.#alongEdge(a, b), lengthM, trackM: network.track[a.edge] * lengthM };
    return { ...this.#retrace(a, b, last, byFirst), lengthM };
  }

  /** A*, the straight line to `b` as the estimate: never more than the road, so the first way found cannot be beaten. */
  #explore(a, b, direct, longestM) {
    const { network, cost, via, stamp, heap } = this;
    const { from, to, length, way, first, touching, nodeX, nodeY } = network;
    const seen = (this.search += 2);
    const done = seen + 1;
    let best = direct;
    let last = -1;
    let byFirst = false;
    const reach = (node, metres, edge) => {
      if (stamp[node] === done || (stamp[node] === seen && cost[node] <= metres)) return;
      stamp[node] = seen;
      cost[node] = metres;
      via[node] = edge;
      heap.push(metres + Math.hypot(nodeX[node] - b.x, nodeY[node] - b.y), node);
    };
    const finish = (node, metres, isByFirst) => {
      if (metres >= best) return;
      best = metres;
      last = node;
      byFirst = isByFirst;
    };
    heap.clear();
    if (way[a.edge] !== FORWARDS) reach(from[a.edge], a.alongM, BY_FIRST);
    if (way[a.edge] !== BACKWARDS) reach(to[a.edge], length[a.edge] - a.alongM, BY_LAST);
    while (heap.size && heap.least() < best && heap.least() <= longestM) {
      const node = heap.pop();
      if (stamp[node] === done) continue;
      stamp[node] = done;
      const metres = cost[node];
      if (node === from[b.edge] && way[b.edge] !== BACKWARDS) finish(node, metres + b.alongM, true);
      if (node === to[b.edge] && way[b.edge] !== FORWARDS) finish(node, metres + length[b.edge] - b.alongM, false);
      for (let k = first[node]; k < first[node + 1]; k++) {
        const e = touching[k];
        const isForwards = from[e] === node;
        if (way[e] !== (isForwards ? BACKWARDS : FORWARDS)) reach(isForwards ? to[e] : from[e], metres + length[e], e);
      }
    }
    return { lengthM: best, last, byFirst };
  }

  #alongEdge(a, b) {
    const points = [];
    this.#push(points, a.x, a.y);
    if (a.alongM <= b.alongM) this.#copyUp(points, a.k, b.k - 1);
    else this.#copyDown(points, a.k - 1, b.k);
    this.#push(points, b.x, b.y);
    return points;
  }

  #retrace(a, b, last, byFirst) {
    const { network, via } = this;
    const { from, to, start, track, length } = network;
    const edges = [];
    let node = last;
    let trackM = track[b.edge] * (byFirst ? b.alongM : length[b.edge] - b.alongM);
    while (via[node] >= 0) {
      const e = via[node];
      const forward = to[e] === node;
      edges.push({ e, forward });
      trackM += track[e] * length[e];
      node = forward ? from[e] : to[e];
    }
    trackM += track[a.edge] * (via[node] === BY_FIRST ? a.alongM : length[a.edge] - a.alongM);
    const points = [];
    this.#push(points, a.x, a.y);
    if (via[node] === BY_FIRST) this.#copyDown(points, a.k - 1, start[a.edge]);
    else this.#copyUp(points, a.k, start[a.edge + 1] - 1);
    for (const { e, forward } of edges.reverse()) {
      if (forward) this.#copyUp(points, start[e], start[e + 1] - 1);
      else this.#copyDown(points, start[e + 1] - 1, start[e]);
    }
    if (byFirst) this.#copyUp(points, start[b.edge], b.k - 1);
    else this.#copyDown(points, start[b.edge + 1] - 1, b.k);
    this.#push(points, b.x, b.y);
    return { points, trackM };
  }

  #copyUp(points, first, last) {
    const { x, y } = this.network;
    for (let k = first; k <= last; k++) this.#push(points, x[k], y[k]);
  }

  #copyDown(points, first, last) {
    const { x, y } = this.network;
    for (let k = first; k >= last; k--) this.#push(points, x[k], y[k]);
  }

  #push(points, x, y) {
    const before = points[points.length - 1];
    if (!before || before.x !== x || before.y !== y) points.push({ x, y });
  }
}

/** The distance from the start of an edge to a place between its points `k - 1` and `k`. */
export function alongTo(network, k, x, y) {
  let metres = Math.hypot(x - network.x[k - 1], y - network.y[k - 1]);
  for (let i = network.start[network.edgeOf[k]] + 1; i < k; i++) metres += gap(network, i);
  return metres;
}

/** A binary heap of nodes, the least key first. */
class Heap {
  constructor(capacity) {
    this.keys = new Float64Array(capacity);
    this.nodes = new Int32Array(capacity);
    this.size = 0;
  }

  clear() {
    this.size = 0;
  }

  least() {
    return this.keys[0];
  }

  push(key, node) {
    const { keys, nodes } = this;
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      keys[i] = keys[parent];
      nodes[i] = nodes[parent];
      i = parent;
    }
    keys[i] = key;
    nodes[i] = node;
  }

  pop() {
    const { keys, nodes } = this;
    const top = nodes[0];
    const size = --this.size;
    const key = keys[size];
    const node = nodes[size];
    let i = 0;
    for (let child = 1; child < size; child = 2 * i + 1) {
      if (child + 1 < size && keys[child + 1] < keys[child]) child++;
      if (keys[child] >= key) break;
      keys[i] = keys[child];
      nodes[i] = nodes[child];
      i = child;
    }
    keys[i] = key;
    nodes[i] = node;
    return top;
  }
}
