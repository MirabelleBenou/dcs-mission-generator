/** The railways of a map: the trains of DCS run on them, and drive through whoever stands there. */

const CELL_M = 1000;
/** So far from the middle of a track, a vehicle leaves room for a train, and for what our railways are off by. */
export const RAIL_CLEARANCE_M = 15;
/** Nobody asks for more than this. */
const MOST_M = 100;

const known = new WeakMap();
const cellOf = (value) => Math.floor(value / CELL_M);
const keyOf = (i, j) => i * 100003 + j;

/** Is there a railway this near? The tracks are sorted by square kilometre once for each map. */
export function isNearRail(terrain, point, metres = RAIL_CLEARANCE_M) {
  if (!known.has(terrain)) known.set(terrain, cellsOf(terrain.railways ?? []));
  const legs = known.get(terrain).get(keyOf(cellOf(point.x), cellOf(point.y)));
  return Boolean(legs) && legs.some(([a, b]) => metresTo(point, a, b) < metres);
}

function cellsOf(railways) {
  const cells = new Map();
  const span = (one, other) => [cellOf(Math.min(one, other) - MOST_M), cellOf(Math.max(one, other) + MOST_M)];
  railways.forEach((line) => line.slice(1).forEach((b, k) => {
    const a = line[k], [fromI, toI] = span(a.x, b.x), [fromJ, toJ] = span(a.y, b.y);
    for (let i = fromI; i <= toI; i++) for (let j = fromJ; j <= toJ; j++) {
      const key = keyOf(i, j);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push([a, b]);
    }
  }));
  return cells;
}

function metresTo(p, a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y], squared = dx * dx + dy * dy;
  const along = squared ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / squared)) : 0;
  return Math.hypot(p.x - a.x - along * dx, p.y - a.y - along * dy);
}
