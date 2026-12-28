import { ColumnReader } from './columns.js';

/**
 * The road network as flat arrays. Edge `e` joins `from[e]` and `to[e]`; its line is made of the points `start[e]` to
 * `start[e + 1] - 1` of `x` and `y`, both ends included. The edges that touch node `n` are `touching[first[n]]` to
 * `touching[first[n + 1] - 1]`. `part[n]` numbers the connected part a node belongs to.
 * @param {{ meta: object, data: Uint8Array }} section
 */
export function readNetwork({ meta, data }) {
  const { nodes, edges, innerPoints, unitM } = meta;
  const columns = new ColumnReader(data);
  const nodeX = scaled(columns.running(nodes), unitM, meta.originX);
  const nodeY = scaled(columns.running(nodes), unitM, meta.originY);
  const from = columns.running(edges);
  const to = columns.values(edges);
  for (let e = 0; e < edges; e++) to[e] += from[e];
  const main = Uint8Array.from(columns.values(edges));
  const inner = columns.values(edges);
  const stepX = columns.values(innerPoints);
  const stepY = columns.values(innerPoints);

  const points = innerPoints + 2 * edges;
  const x = new Float64Array(points);
  const y = new Float64Array(points);
  const edgeOf = new Int32Array(points);
  const start = new Int32Array(edges + 1);
  const length = new Float64Array(edges);
  for (let e = 0, step = 0, at = 0; e < edges; e++) {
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
  const network = { nodes, edges, nodeX, nodeY, from, to, main, x, y, start, edgeOf, length };
  for (let e = 0; e < edges; e++) {
    let metres = 0;
    for (let k = start[e] + 1; k < start[e + 1]; k++) metres += gap(network, k);
    length[e] = metres;
  }
  linkNodes(network);
  numberParts(network);
  return network;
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

function linkNodes(network) {
  const { nodes, edges, from, to } = network;
  const first = new Int32Array(nodes + 1);
  for (let e = 0; e < edges; e++) {
    first[from[e] + 1]++;
    first[to[e] + 1]++;
  }
  for (let n = 0; n < nodes; n++) first[n + 1] += first[n];
  const next = first.slice();
  const touching = new Int32Array(2 * edges);
  for (let e = 0; e < edges; e++) {
    touching[next[from[e]]++] = e;
    touching[next[to[e]]++] = e;
  }
  network.first = first;
  network.touching = touching;
}

function numberParts(network) {
  const { nodes, from, to, first, touching } = network;
  const part = new Int32Array(nodes).fill(-1);
  const stack = new Int32Array(nodes);
  let parts = 0;
  for (let seed = 0; seed < nodes; seed++) {
    if (part[seed] >= 0) continue;
    part[seed] = parts;
    stack[0] = seed;
    for (let size = 1; size > 0;) {
      const node = stack[--size];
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
