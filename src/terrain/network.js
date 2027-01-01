import { ColumnReader } from './columns.js';
import { byPieces } from './steps.js';

const NODES_A_STEP = 1 << 13;
/** What a file says of an edge: its rank in the two low bits, then the way it goes. The files made before the third rank say 0 or 1. */
const [MAIN, TRACK, WAY_SHIFT] = [1, 2, 2];
/** An edge with one way only: from its first node to its last, or the other way round. */
export const FORWARDS = 1;
export const BACKWARDS = 2;

/**
 * The road network as flat arrays. Edge `e` joins `from[e]` and `to[e]`; its line is made of the points `start[e]` to
 * `start[e + 1] - 1` of `x` and `y`, both ends included. The edges that touch node `n` are `touching[first[n]]` to
 * `touching[first[n + 1] - 1]`. `part[n]` numbers the connected part a node belongs to. `main[e]` and `track[e]` are 1 or 0; `way[e]` is 0
 * when the edge goes both ways, else FORWARDS or BACKWARDS. `refused` holds the turns that nobody takes (see `turnOf`), and `hasRefusals[n]`
 * is 1 where there are some; a file made before they were read has none.
 * Read in steps (steps.js).
 * @param {{ meta: object, data: Uint8Array }} section
 */
export const readNetwork = function* ({ meta, data }) {
  const { nodes, edges, innerPoints, unitM, turns = 0 } = meta;
  const columns = new ColumnReader(data);
  const nodeX = scaled(yield* columns.running(nodes), unitM, meta.originX);
  const nodeY = scaled(yield* columns.running(nodes), unitM, meta.originY);
  const from = yield* columns.running(edges);
  const to = yield* columns.values(edges);
  for (let e = 0; e < edges; e++) to[e] += from[e];
  const flags = yield* columns.values(edges);
  const main = Uint8Array.from(flags, (flag) => Number((flag & 3) === MAIN));
  const track = Uint8Array.from(flags, (flag) => Number((flag & 3) === TRACK));
  const way = Uint8Array.from(flags, (flag) => flag >> WAY_SHIFT);
  const inner = yield* columns.values(edges);
  const stepX = yield* columns.values(innerPoints);
  const stepY = yield* columns.values(innerPoints);
  const turnNode = yield* columns.running(turns);
  const comesBy = yield* columns.values(turns);
  const leavesBy = yield* columns.values(turns);

  const points = innerPoints + 2 * edges;
  const x = new Float64Array(points);
  const y = new Float64Array(points);
  const edgeOf = new Int32Array(points);
  const start = new Int32Array(edges + 1);
  const length = new Float64Array(edges);
  let step = 0;
  let at = 0;
  yield* byPieces(edges, (first, end) => {
    for (let e = first; e < end; e++) {
      x[at] = nodeX[from[e]];
      y[at] = nodeY[from[e]];
      edgeOf[at++] = e;
      for (const last = at + inner[e]; at < last; at++, step++) {
        x[at] = x[at - 1] + stepX[step] * unitM;
        y[at] = y[at - 1] + stepY[step] * unitM;
        edgeOf[at] = e;
      }
      x[at] = nodeX[to[e]];
      y[at] = nodeY[to[e]];
      edgeOf[at++] = e;
      start[e + 1] = at;
    }
  });
  const network = { nodes, edges, nodeX, nodeY, from, to, main, track, way, x, y, start, edgeOf, length };
  yield* byPieces(edges, (first, end) => {
    for (let e = first; e < end; e++) {
      let metres = 0;
      for (let k = start[e] + 1; k < start[e + 1]; k++) metres += gap(network, k);
      length[e] = metres;
    }
  });
  yield* linkNodes(network);
  network.refused = new Set();
  network.hasRefusals = new Uint8Array(nodes);
  for (let i = 0; i < turns; i++) {
    const at = network.first[turnNode[i]];
    network.hasRefusals[turnNode[i]] = 1;
    network.refused.add(turnOf(network, at + comesBy[i], at + leavesBy[i]));
  }
  yield* numberParts(network);
  return network;
};

/** A turn at a node as one number: from an edge to another, each by its place in `touching`. */
export function turnOf({ touching }, from, to) {
  return from * touching.length + to;
}

/** The length of the segment that ends at point `k`. */
export function gap({ x, y }, k) {
  const north = x[k] - x[k - 1];
  const east = y[k] - y[k - 1];
  return Math.sqrt(north * north + east * east);
}

function scaled(units, unitM, origin) {
  const metres = new Float64Array(units.length);
  for (let i = 0; i < units.length; i++) metres[i] = origin + units[i] * unitM;
  return metres;
}

function* linkNodes(network) {
  const { nodes, edges, from, to } = network;
  const first = new Int32Array(nodes + 1);
  yield* byPieces(edges, (start, end) => {
    for (let e = start; e < end; e++) {
      first[from[e] + 1]++;
      first[to[e] + 1]++;
    }
  });
  for (let n = 0; n < nodes; n++) first[n + 1] += first[n];
  const next = first.slice();
  const touching = new Int32Array(2 * edges);
  yield* byPieces(edges, (start, end) => {
    for (let e = start; e < end; e++) {
      touching[next[from[e]]++] = e;
      touching[next[to[e]]++] = e;
    }
  });
  network.first = first;
  network.touching = touching;
}

/** Nearly all the nodes are in one part: the stops are counted by node. */
function* numberParts(network) {
  const { nodes, from, to, first, touching } = network;
  const part = new Int32Array(nodes).fill(-1);
  const stack = new Int32Array(nodes);
  let parts = 0;
  let met = 0;
  for (let seed = 0; seed < nodes; seed++) {
    if (part[seed] >= 0) continue;
    part[seed] = parts;
    stack[0] = seed;
    for (let size = 1; size > 0;) {
      const node = stack[--size];
      if (++met % NODES_A_STEP === 0) yield;
      for (let k = first[node]; k < first[node + 1]; k++) {
        const e = touching[k];
        const other = from[e] === node ? to[e] : from[e];
        if (part[other] >= 0) continue;
        part[other] = parts;
        stack[size++] = other;
      }
    }
    parts++;
  }
  network.part = part;
}
