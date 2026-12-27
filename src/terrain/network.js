import { ColumnReader } from './columns.js';

/**
 * The road network as flat arrays. Edge `e` joins `from[e]` and `to[e]`; its line is made of the points `start[e]` to
 * `start[e + 1] - 1` of `x` and `y`, both ends included. The edges that touch node `n` are `touching[first[n]]` to
 * `touching[first[n + 1] - 1]`. `part[n]` numbers the connected part a node belongs to.
 * @param {{ meta: object, data: Uint8Array }} section
 */
export function readNetwork({ meta, data }) {
  const { nodes, edges, innerPoints } = meta;
  const columns = new ColumnReader(data);
  const nodeX = scaled(columns.running(nodes), meta.unitM, meta.originX);
  const nodeY = scaled(columns.running(nodes), meta.unitM, meta.originY);
  const from = columns.running(edges);
  const to = columns.values(edges).map((step, e) => from[e] + step);
  const main = Uint8Array.from(columns.values(edges));
  const inner = columns.values(edges);
  const stepX = columns.values(innerPoints);
  const stepY = columns.values(innerPoints);

  const points = innerPoints + 2 * edges;
  const network = {
    nodes, edges, nodeX, nodeY, from, to, main,
    x: new Float64Array(points), y: new Float64Array(points), start: new Int32Array(edges + 1), edgeOf: new Int32Array(points),
    length: new Float64Array(edges),
  };
  for (let e = 0, step = 0, at = 0; e < edges; e++) {
    let x = nodeX[from[e]];
    let y = nodeY[from[e]];
    put(network, at++, e, x, y);
    for (let k = 0; k < inner[e]; k++, step++) {
      x += stepX[step] * meta.unitM;
      y += stepY[step] * meta.unitM;
      put(network, at++, e, x, y);
    }
    put(network, at++, e, nodeX[to[e]], nodeY[to[e]]);
    network.start[e + 1] = at;
    for (let k = network.start[e] + 1; k < at; k++) network.length[e] += gap(network, k);
  }
  linkNodes(network);
  numberParts(network);
  return network;
}

/** The length of the segment that ends at point `k`. */
export function gap(network, k) {
  return Math.hypot(network.x[k] - network.x[k - 1], network.y[k] - network.y[k - 1]);
}

function scaled(units, unitM, origin) {
  return Float64Array.from(units, (u) => origin + u * unitM);
}

function put(network, at, edge, x, y) {
  network.x[at] = x;
  network.y[at] = y;
  network.edgeOf[at] = edge;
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
