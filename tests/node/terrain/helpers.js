import { readFileSync, readdirSync } from 'node:fs';
import { BACKWARDS, FORWARDS, turnOf } from '../../../src/terrain/network.js';
import { openTerrain } from '../../../src/terrain/terrain.js';

const root = new URL('../../../', import.meta.url);

/** The bytes of a file of the repository. */
export function bytesOf(path) {
  return new Uint8Array(readFileSync(new URL(path, root)));
}

/** The test terrain: the coast by Jablah, half fine roads and half main roads, one airfield. */
export const TEST_TERRAIN = 'tests/fixtures/terrain/jablah.mgt';

export function openTestTerrain() {
  return openTerrain(bytesOf(TEST_TERRAIN));
}

/** Numbers from 0 to 1, always the same for a seed. */
export function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A point drawn anywhere on a terrain. */
export function drawPoint(terrain, random) {
  const { minX, maxX, minY, maxY } = terrain.bounds;
  return { x: minX + random() * (maxX - minX), y: minY + random() * (maxY - minY) };
}

/** Every file with an extension under a directory outside the repository. */
export function filesUnder(directory, extension) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => `${entry.parentPath}/${entry.name}`).sort();
}

/** The place of a road network nearest to a point, by looking at every segment. */
export function nearestByHand(network, point) {
  const { x, y, start, edges } = network;
  let best = { distanceM: Infinity };
  for (let e = 0; e < edges; e++) {
    for (let k = start[e] + 1; k < start[e + 1]; k++) {
      const u = { x: x[k] - x[k - 1], y: y[k] - y[k - 1] };
      const square = u.x ** 2 + u.y ** 2;
      const t = square ? Math.min(1, Math.max(0, ((point.x - x[k - 1]) * u.x + (point.y - y[k - 1]) * u.y) / square)) : 0;
      const place = { x: x[k - 1] + t * u.x, y: y[k - 1] + t * u.y };
      const distanceM = Math.hypot(place.x - point.x, place.y - point.y);
      if (distanceM < best.distanceM) best = { ...place, distanceM, edge: e, alongM: along(network, e, k, place) };
    }
  }
  return best;
}

function along(network, edge, k, place) {
  const { x, y, start } = network;
  let metres = Math.hypot(place.x - x[k - 1], place.y - y[k - 1]);
  for (let i = start[edge] + 1; i < k; i++) metres += Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
  return metres;
}

/** The shortest way from one place to another by correcting costs until none changes: slow, and right by construction. Never against a
 * one-way road, never back on the same one, and never by a turn that is refused. What has a cost is the end of an edge where one comes. */
export function shortestByHand(network, a, b) {
  const { edges, from, to, length, way, first, touching, refused, hasRefusals } = network;
  const [goesOn, comesBack] = [(e) => way[e] !== BACKWARDS, (e) => way[e] !== FORWARDS];
  const cost = new Float64Array(2 * edges).fill(Infinity);
  const changed = [];
  const correct = (end, metres) => {
    if (metres >= cost[end]) return;
    cost[end] = metres;
    changed.push(end);
  };
  const isAhead = b.alongM === a.alongM || (b.alongM > a.alongM ? goesOn : comesBack)(a.edge);
  let best = a.edge === b.edge && isAhead ? Math.abs(a.alongM - b.alongM) : Infinity;
  if (comesBack(a.edge)) correct(2 * a.edge, a.alongM);
  if (goesOn(a.edge)) correct(2 * a.edge + 1, length[a.edge] - a.alongM);
  // the last one corrected first would go round for ever: in the order they come
  for (let i = 0; i < changed.length; i++) {
    const end = changed[i], edge = end >> 1, node = end % 2 ? to[edge] : from[edge], metres = cost[end];
    if (metres >= best) continue;
    const here = Array.from(touching.subarray(first[node], first[node + 1]));
    const placeOf = (e, isLast) => (isLast && from[e] === to[e] ? here.lastIndexOf(e) : here.indexOf(e));
    for (const e of new Set(here)) {
      if (e === edge) continue;
      const turn = (isForwards) => hasRefusals[node]
        && refused.has(turnOf(network, first[node] + placeOf(edge, end % 2 === 1), first[node] + placeOf(e, !isForwards)));
      if (from[e] === node && goesOn(e) && !turn(true)) {
        correct(2 * e + 1, metres + length[e]);
        if (e === b.edge) best = Math.min(best, metres + b.alongM);
      }
      if (to[e] === node && comesBack(e) && !turn(false)) {
        correct(2 * e, metres + length[e]);
        if (e === b.edge) best = Math.min(best, metres + length[e] - b.alongM);
      }
    }
  }
  return best;
}
