import { BACKWARDS, FORWARDS, gap, turnOf } from './network.js';

/**
 * A place on a road: edge `edge`, `alongM` metres from its first end, between the points `k - 1` and `k` of the network.
 * @typedef {{ edge: number, k: number, alongM: number, x: number, y: number }} Access
 */

/**
 * Finds shortest ways on a network, by the turns that are allowed: what is reached is not a node but the end of an edge, for where one may
 * go from a node depends on where one comes from. The end `2 * e` is where edge `e` starts, `2 * e + 1` where it stops. Its working arrays
 * are made once; a stamp tells which entries belong to the current search.
 */
export class RouteFinder {
  /** @param {ReturnType<import('./network.js').readNetwork>} network */
  constructor(network) {
    this.network = network;
    this.cost = new Float64Array(2 * network.edges);
    /** The end reached before this one; -1 on the edge where the search starts. */
    this.before = new Int32Array(2 * network.edges);
    this.stamp = new Int32Array(2 * network.edges);
    /** Is there a node with refusals on the way to this end? */
    this.behind = new Uint8Array(2 * network.edges);
    this.met = new Int32Array(network.nodes);
    /** The end by which each node was first reached. */
    this.metBy = new Int32Array(network.nodes);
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

  /**
   * A*, the straight line to `b` as the estimate: never more than the road, so the first way found cannot be beaten. Nobody turns back on
   * the road. Where every turn is allowed, the first to come to a node opens all its edges but its own, and the second opens that one:
   * nobody after them finds anything left. That way back only leads to where the first one came from: nobody takes it unless a turn is
   * refused there.
   */
  #explore(a, b, direct, longestM) {
    const { network, cost, before, stamp, behind, met, metBy, heap } = this;
    const { from, to, length, way, first, touching, nodeX, nodeY, hasRefusals, refused } = network;
    const seen = (this.search += 2);
    const done = seen + 1;
    let best = direct;
    let last = -1;
    let byFirst = false;
    const nodeOf = (end) => (end & 1 ? to[end >> 1] : from[end >> 1]);
    const reach = (end, metres, previous) => {
      if (stamp[end] === done || (stamp[end] === seen && cost[end] <= metres)) return;
      stamp[end] = seen;
      cost[end] = metres;
      before[end] = previous;
      behind[end] = previous >= 0 && (behind[previous] || hasRefusals[nodeOf(previous)]) ? 1 : 0;
      const node = nodeOf(end);
      heap.push(metres + Math.hypot(nodeX[node] - b.x, nodeY[node] - b.y), end);
    };
    heap.clear();
    if (way[a.edge] !== FORWARDS) reach(2 * a.edge, a.alongM, -1);
    if (way[a.edge] !== BACKWARDS) reach(2 * a.edge + 1, length[a.edge] - a.alongM, -1);
    while (heap.size && heap.least() < best && heap.least() <= longestM) {
      const end = heap.pop();
      if (stamp[end] === done) continue;
      stamp[end] = done;
      const edge = end >> 1;
      const node = end & 1 ? to[edge] : from[edge];
      const slot = hasRefusals[node] ? slotOf(network, node, end) : -1;
      let only = -1;
      if (slot < 0) {
        if (met[node] === done || (met[node] === seen && metBy[node] >> 1 === edge)) continue;
        if (met[node] === seen) {
          met[node] = done;
          if (!behind[metBy[node]]) continue;
          only = metBy[node] >> 1;
        } else {
          met[node] = seen;
          metBy[node] = end;
        }
      }
      for (let k = first[node]; k < first[node + 1]; k++) {
        const e = touching[k];
        if (e === edge || (only >= 0 && e !== only)) continue;
        if (slot >= 0 && refused.has(turnOf(network, slot, k))) continue;
        const isForwards = from[e] === node && (to[e] !== node || touching[k + 1] === e);
        if (way[e] === (isForwards ? BACKWARDS : FORWARDS)) continue;
        if (e === b.edge) {
          const metres = cost[end] + (isForwards ? b.alongM : length[e] - b.alongM);
          if (metres < best) [best, last, byFirst] = [metres, end, isForwards];
        }
        reach(2 * e + Number(isForwards), cost[end] + length[e], end);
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
    const { network, before } = this;
    const { start, track, length } = network;
    const edges = [];
    let end = last;
    let trackM = track[b.edge] * (byFirst ? b.alongM : length[b.edge] - b.alongM);
    for (; before[end] >= 0; end = before[end]) {
      const e = end >> 1;
      edges.push({ e, forward: (end & 1) === 1 });
      trackM += track[e] * length[e];
    }
    const leavesByLast = (end & 1) === 1;
    trackM += track[a.edge] * (leavesByLast ? length[a.edge] - a.alongM : a.alongM);
    const points = [];
    this.#push(points, a.x, a.y);
    if (leavesByLast) this.#copyUp(points, a.k, start[a.edge + 1] - 1);
    else this.#copyDown(points, a.k - 1, start[a.edge]);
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

/** The place of the end of an edge among those that touch its node. An edge whose both ends are there has its start first. */
function slotOf({ first, touching }, node, end) {
  let k = first[node];
  while (touching[k] !== end >> 1) k++;
  return end & 1 && touching[k + 1] === end >> 1 && k + 1 < first[node + 1] ? k + 1 : k;
}

/** The distance from the start of an edge to a place between its points `k - 1` and `k`. */
export function alongTo(network, k, x, y) {
  let metres = Math.hypot(x - network.x[k - 1], y - network.y[k - 1]);
  for (let i = network.start[network.edgeOf[k]] + 1; i < k; i++) metres += gap(network, i);
  return metres;
}

/** A binary heap of whole numbers, the least key first. */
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
