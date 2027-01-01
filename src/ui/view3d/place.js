/**
 * Everything that does not move in the view: the ground, its map, its buildings, its woods. It comes by pieces, ahead of where one slides,
 * and what has come stays as it is: a piece that is added moves nothing.
 */
import { hasGround } from '../../core/ground.js';
import { loadTables } from '../../core/tables.js';
import { isDrawnWhole, pictureOfGround, reliefAround } from '../rp_ground.js';
import { breather, inOneGo } from './breath.js';
import { buildingsAround } from './buildings.js';
import { linesAround } from './wires.js';
import { AROUND_M, Ground, PIECE_M, Piece, TABLE_M, heightSource, piecesUnder, toDcs, touches } from './ground.js';
import { COUNTRY_PX, MAP_PX, SHEET_M, paintCountry, paintGround, pxOf } from './picture.js';
import { apartIn, plantPiece, woodArea } from './trees.js';

const PATIENCE_MS = 10000;                     // past it, the view does without what has not come
const TOWN_STEP_M = 250;
/** A piece of a line whose middle is at the edge of a piece of the ground. */
const STRADDLES_M = 1;
const SEEN_M = 5000;                            // from a unit, the buildings that are further are lost in the haze
const BLOCK_M = 4 * PIECE_M, MOST_BLOCKS = 6;   // a map that is drawn anew is asked for by squares of that side
const MARGIN_M = 250, AHEAD_M = 1000;           // how far off the table the ground is ready: on each side, and where one goes
const KEPT_M = 1250;                            // further off the table, it goes away
const AT_ONCE = 4;                              // how many pieces are on their way together
const COUNTRY_M = 2500;                         // from the middle of the country, the next one is asked for
const SPARE_M = 500;                            // the relief is not read closer to its edge

/**
 * @typedef {Object} PieceOfPlace
 * @property {number} key @property {number} x @property {number} z   its middle, in the view
 * @property {Piece} grid
 * @property {HTMLCanvasElement} picture
 * @property {number[]} country   the mean colour of its map
 * @property {import('./buildings.js').Building[]} buildings
 * @property {ReturnType<typeof linesAround>} lines
 * @property {import('./trees.js').Tree[]} trees
 * @property {string[]} lacks     what it does without: 'relief.coarse', 'relief.flat', 'map', 'roads', 'homes', 'buildings'
 */

export class Place {
  /**
   * @param {{ x: number, y: number }} centre  in the frame of DCS: the middle of the view for as long as it lasts
   * @param {Object|null} known  the terrain; one without its ground tells nothing here
   * @param {{ prepare: (piece: PieceOfPlace, breathe: Function) => Promise<void>, come: (piece: PieceOfPlace) => void,
   *   gone: (piece: PieceOfPlace) => void, around: () => void }} told  `prepare`: before it is there; `around`: the country is another one
   */
  constructor(centre, known, told) {
    Object.assign(this, { centre, told, terrain: hasGround(known) ? known : null, closed: false, before: null, way: { x: 0, z: 0 } });
    /** @type {Map<number, PieceOfPlace>} */
    this.pieces = new Map();
    this.coming = new Map();
    this.blocks = new Map();
  }

  /** The first table: somebody waits for it. */
  async gather() {
    this.relief = await inTime(reliefAround(this.centre, AROUND_M));
    this.ground = new Ground(this.source());
    const first = await Promise.all(piecesUnder(0, 0, TABLE_M / 2).map(spot => this.gatherPiece(spot, inOneGo)));
    this.apart = apartIn(first.reduce((sum, { woodM2 }) => sum + woodM2, 0));
    for (const piece of first) this.pieces.set(piece.key, this.plant(piece));
    return this;
  }

  source() {
    const { centre, relief, terrain } = this;
    return heightSource({ centre, relief, terrain });
  }

  /** One piece, but for its trees. */
  async gatherPiece({ key, x, z }, breathe) {
    const { centre, terrain, ground } = this, spot = { x, z }, middle = toDcs(centre, spot), base = await this.mapOf(spot);
    await breathe();
    let grid = ground.pieces.get(key), { quality } = ground;
    if (!grid) {
      const source = this.source();
      grid = new Piece(source.heightOf, [x, z]);
      quality = source.quality();
      grid.lower(ground.baseM);
      await breathe();
    }
    const isOn = other => touches(other, spot, PIECE_M / 2 + 1e-6), heightAt = (east, south) => grid.at(east, south);
    const near = buildingsAround(terrain, loadTables().unitSizes.scenery, centre, heightAt, spot, SHEET_M / Math.SQRT2);
    const roads = terrain?.roads.near(middle, SHEET_M / Math.SQRT2) ?? [];
    await breathe();
    const { picture, country, isWood } = await paintGround({ base, terrain, centre, x, z, buildings: near, roads }, breathe);
    await breathe();
    const lacks = [quality !== 'fine' && `relief.${quality}`, !base && 'map', terrain && missingBuildings(terrain, middle)].filter(Boolean);
    const all = linesAround(terrain, centre, heightAt, spot, PIECE_M / 2 + STRADDLES_M);
    const lines = { wires: all.wires.filter(isOn), pylons: all.pylons.filter(isOn) };
    return { key, x, z, grid, picture, country, buildings: near.filter(isOn), lines, isWood, woodM2: woodArea(isWood, PIECE_M), lacks };
  }

  plant({ isWood, woodM2, ...piece }) {
    return { ...piece, trees: plantPiece({ ...piece, isWood, woodM2 }, PIECE_M, this.apart) };
  }

  /** The map of a piece, from its own tiles, or cut out of a larger picture. */
  async mapOf({ x, z }) {
    const { centre, blocks } = this, late = sideM => at => inTime(pictureOfGround(toDcs(centre, at), sideM, pxOf(sideM)));
    if (!isDrawnWhole()) return late(SHEET_M)({ x, z });
    const at = { x: Math.round(x / BLOCK_M) * BLOCK_M, z: Math.round(z / BLOCK_M) * BLOCK_M }, key = `${at.x} ${at.z}`;
    const sideM = BLOCK_M + SHEET_M - PIECE_M;
    if (!blocks.has(key)) blocks.set(key, late(sideM)(at));
    if (blocks.size > MOST_BLOCKS) blocks.delete(blocks.keys().next().value);
    const whole = await blocks.get(key);
    if (!whole) return blocks.delete(key) && null;
    const canvas = Object.assign(document.createElement('canvas'), { width: MAP_PX, height: MAP_PX });
    const [left, top] = [x - at.x, z - at.z].map(metres => pxOf(metres + (sideM - SHEET_M) / 2));
    canvas.getContext('2d').drawImage(whole.canvas, -left, -top);
    return { canvas, layer: whole.layer };
  }

  // ---- while one slides

  /**
   * Asks for the ground that the table is going to need, and lets go of what is far behind.
   * @param {[number, number]} table  x and z of its middle
   */
  follow([x, z]) {
    const { before, way, pieces, coming, ground } = this, table = { x, z };
    if (before && before.x === x && before.z === z) return;
    this.before = table;
    const gone = before ? Math.hypot(x - before.x, z - before.z) : 0;
    if (gone) for (const axis of ['x', 'z']) way[axis] += ((table[axis] - before[axis]) / gone - way[axis]) * Math.min(1, gone / 100);
    this.ask();
    for (const piece of pieces.values()) {
      if (touches(piece, table, KEPT_M + (TABLE_M + PIECE_M) / 2)) continue;
      pieces.delete(piece.key);
      ground.pieces.delete(piece.key);
      this.told.gone(piece);
    }
    if (!coming.has('country') && !touches(ground.around, table, COUNTRY_M)) this.goAround(table);
  }

  /** The closest pieces first. */
  ask() {
    const { before: table, way, pieces, coming } = this, isLacking = ({ key }) => !pieces.has(key) && !coming.has(key);
    const ahead = { x: table.x + way.x * AHEAD_M, z: table.z + way.z * AHEAD_M }, far = one => Math.hypot(one.x - table.x, one.z - table.z);
    const wanted = [...piecesUnder(table.x, table.z, TABLE_M / 2 + MARGIN_M), ...piecesUnder(ahead.x, ahead.z, TABLE_M / 2)];
    const next = wanted.filter(one => isLacking(one) && this.isCovered(one)).sort((a, b) => far(a) - far(b));
    for (const spot of next) if (coming.size < AT_ONCE && isLacking(spot)) this.bringPiece(spot);
  }

  /** Is this piece within the relief that is there? Else the next one is on its way. */
  isCovered(spot) {
    return touches(spot, this.ground.around, (AROUND_M - PIECE_M) / 2 - SPARE_M);
  }

  /** @returns {Promise<void>}  once it is there, or no longer wanted */
  bringPiece(spot) {
    const { coming, pieces, ground } = this, breathe = breather();
    const work = (async () => {
      const piece = this.plant(await this.gatherPiece(spot, breathe));
      await breathe();
      if (this.closed) return;
      await this.told.prepare(piece, breathe);
      if (this.closed) return;
      pieces.set(piece.key, piece);
      ground.pieces.set(piece.key, piece.grid);
      this.told.come(piece);
    })().finally(() => {
      coming.delete(spot.key);
      if (!this.closed && this.before) this.ask();
    });
    coming.set(spot.key, work);
    return work;
  }

  /** The country around another point, and its relief. */
  goAround({ x, z }) {
    const at = { x: Math.round(x / PIECE_M) * PIECE_M, z: Math.round(z / PIECE_M) * PIECE_M };
    const work = inTime(reliefAround(toDcs(this.centre, at), AROUND_M)).then(async relief => {
      await breather()();
      if (this.closed) return;
      const country = heightSource({ centre: this.centre, relief, terrain: this.terrain });
      this.relief = relief;
      this.ground.goAround(country.heightOf, [at.x, at.z]);
      this.told.around();
    }).finally(() => {
      this.coming.delete('country');
      if (!this.closed && this.before) this.ask();
    });
    this.coming.set('country', work);
    return work;
  }

  /** All the ground of the table around a point, for whoever is about to go there. */
  async bring(spot) {
    const { pieces, coming, ground } = this;
    if (!touches(ground.around, spot, COUNTRY_M)) await (coming.get('country') ?? this.goAround(spot));
    const under = piecesUnder(spot.x, spot.z, TABLE_M / 2).filter(({ key }) => !pieces.has(key));
    await Promise.all(under.map(one => coming.get(one.key) ?? this.bringPiece(one)));
  }

  // ---- what is asked of it

  /** The buildings of all the pieces that are there. */
  get buildings() {
    return [...this.pieces.values()].flatMap(({ buildings }) => buildings);
  }

  /** What the table does without, each thing once. */
  get lacks() {
    const { pieces, ground: { table } } = this, all = [...pieces.values()].filter(piece => touches(piece, table, (TABLE_M + PIECE_M) / 2));
    return LACKS.filter(what => all.some(({ lacks }) => lacks.includes(what)));
  }

  /** For whoever looks from a unit: the map of the country, and its buildings where no piece is. */
  async gatherCountry(spot) {
    const { centre, terrain, ground } = this, { x, z } = ground.around, heightAt = (east, south) => ground.heightAt(east, south);
    const buildings = buildingsAround(terrain, loadTables().unitSizes.scenery, centre, heightAt, spot, SEEN_M)
      .filter(one => !ground.pieceAt(one.x, one.z));
    const isBeyond = one => !ground.pieceAt(one.x, one.z), all = linesAround(terrain, centre, heightAt, spot, SEEN_M);
    const lines = { wires: all.wires.filter(isBeyond), pylons: all.pylons.filter(isBeyond) };
    const base = await inTime(pictureOfGround(toDcs(centre, { x, z }), AROUND_M, COUNTRY_PX));
    return { buildings, lines, picture: base && paintCountry(base) };
  }

  close() {
    this.closed = true;
  }
}

/** Where the buildings of a map were read, there is always a large one that near. */
const READ_WITHIN_M = 10000;
const LACKS = ['relief.coarse', 'relief.flat', 'map', 'roads', 'buildings', 'homes'];

function inTime(promise) {
  let timer;
  const late = new Promise(resolve => {
    timer = setTimeout(resolve, PATIENCE_MS, null);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * In a town: far from where the map was read closely, no building is known; there, only the large ones, one out of twenty in Homs (the
 * map of DCS draws the others too small to be read: data/terrain/README.md). At the edges of some maps, there is not even a road.
 */
function missingBuildings(terrain, middle) {
  // at the edge of what is known, a road may still come on the table
  if (terrain.roads.coverage(middle) === 'none') return terrain.roads.nearest(middle, TABLE_M) ? null : 'roads';
  const isRead = () => terrain.buildings.near(middle, READ_WITHIN_M).length > 0;
  for (let x = (TOWN_STEP_M - PIECE_M) / 2; x < PIECE_M / 2; x += TOWN_STEP_M) {
    for (let z = (TOWN_STEP_M - PIECE_M) / 2; z < PIECE_M / 2; z += TOWN_STEP_M) {
      if (terrain.ground(toDcs(middle, { x, z })) === 'town') return isRead() ? 'homes' : 'buildings';
    }
  }
  return null;
}

/** What of some pieces is only supposed: 'heights', 'trees', 'lines'. @param {PieceOfPlace[]} pieces */
export const supposedIn = pieces => Object.entries({ heights: ({ buildings }) => buildings, trees: ({ trees }) => trees,
  lines: ({ lines }) => lines.wires }).filter(([, of]) => pieces.some(piece => of(piece).length)).map(([id]) => id);
