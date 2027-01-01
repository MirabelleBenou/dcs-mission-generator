/**
 * How far the land is from the way of a ship, read on the ground of the map itself, square by square: an island of one square counts. A
 * patch that is that small may be all that the ground caught of a long sandbank or of a man-made island, and DCS draws those.
 */
import { distance } from '../core/geo.js';

const CELL_M = 100;
/** Squares are looked at by tiles of this many, once for each map. */
const TILE = 20;
const TILE_M = CELL_M * TILE;
/** A square is read at one place: its nearest corner may be this much nearer. */
const CORNER_M = 150;

const maps = new WeakMap();

/** What is known of the land of a map; a map is read as one goes. */
export function coastOf(terrain) {
  if (!maps.has(terrain)) maps.set(terrain, new Coast(terrain));
  return maps.get(terrain);
}

const centreOf = (i, j) => ({ x: (i + 0.5) * CELL_M, y: (j + 0.5) * CELL_M });
/** Where a tile is, by a number: maps are less than 100 000 tiles wide. */
const keyOf = (a, b) => (a + 50000) * 100000 + b + 50000;

/** How far a place is from a straight leg. */
function fromLeg(p, a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y], long = dx * dx + dy * dy;
  const share = long ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long)) : 0;
  return Math.hypot(p.x - a.x - dx * share, p.y - a.y - dy * share);
}
const fromWay = (p, way) => way.slice(1).reduce((least, b, i) => Math.min(least, fromLeg(p, way[i], b)), distance(p, way[0]));

class Coast {
  #terrain;
  #tiles = new Map();

  constructor(terrain) {
    this.#terrain = terrain;
  }

  /** A square of a map whose ground has finer cells is land when one of them is: a rock may be that small. */
  #isLand(i, j) {
    const centre = centreOf(i, j), { groundCellM: cellM = CELL_M } = this.#terrain;
    if (cellM >= CELL_M) return this.#isDry(centre);
    if (this.#terrain.isAllWater(centre)) return false;
    for (let x = i * CELL_M + cellM / 2; x < (i + 1) * CELL_M; x += cellM) {
      for (let y = j * CELL_M + cellM / 2; y < (j + 1) * CELL_M; y += cellM) if (this.#isDry({ x, y })) return true;
    }
    return false;
  }

  #isDry(point) {
    const ground = this.#terrain.ground(point);
    return ground !== 'water' && ground !== 'outside';
  }

  /** The squares of land of a tile: its coast and what is behind it, or nothing at sea. */
  #landIn(a, b) {
    const key = keyOf(a, b);
    if (!this.#tiles.has(key)) {
      const found = [], within = (n) => Array.from({ length: TILE }, (_, k) => n * TILE + k);
      for (const i of within(a)) for (const j of within(b)) if (this.#isLand(i, j)) found.push([i, j]);
      this.#tiles.set(key, found);
    }
    return this.#tiles.get(key);
  }

  /** The tiles that a box of the map holds. */
  #tilesIn([minX, maxX], [minY, maxY]) {
    const [a, b] = [Math.floor(minX / TILE_M), Math.floor(minY / TILE_M)];
    const across = (from, to) => Array.from({ length: Math.floor(to / TILE_M) - from + 1 }, (_, n) => from + n);
    return across(a, maxX).flatMap((r) => across(b, maxY).map((c) => [r, c]));
  }

  /** Is all the land further than this from a way, legs included? @param {{ x: number, y: number }[]} way */
  isClear(way, metres) {
    const [xs, ys] = [way.map(({ x }) => x), way.map(({ y }) => y)];
    const box = (all) => [Math.min(...all) - metres, Math.max(...all) + metres];
    return this.#tilesIn(box(xs), box(ys)).every(([a, b]) => {
      if (fromWay({ x: (a + 0.5) * TILE_M, y: (b + 0.5) * TILE_M }, way) > metres + TILE_M) return true;
      return this.#landIn(a, b).every(([i, j]) => fromWay(centreOf(i, j), way) - CORNER_M > metres);
    });
  }

  /** The land nearest to a place: how far, and where; null when there is none within reach. */
  nearest(point, mostM) {
    let best = null;
    const [a, b] = [Math.floor(point.x / TILE_M), Math.floor(point.y / TILE_M)];
    // ring after ring of tiles: the next one is at least so far
    for (let ring = 0; (ring - 1) * TILE_M < Math.min(mostM, best?.metres ?? Infinity); ring++) {
      for (let r = a - ring; r <= a + ring; r++) {
        const step = Math.abs(r - a) === ring ? 1 : 2 * ring;
        for (let c = b - ring; c <= b + ring; c += step || 1) for (const [i, j] of this.#landIn(r, c)) {
          const metres = distance(point, centreOf(i, j));
          if (metres <= mostM && metres < (best?.metres ?? Infinity)) best = { ...centreOf(i, j), metres };
        }
      }
    }
    return best;
  }
}
