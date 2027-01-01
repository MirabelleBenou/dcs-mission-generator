import { Altitude } from './altitude.js';
import { Buildings } from './buildings.js';
import { readTerrainFile } from './format.js';
import { BlockGrid } from './grid.js';
import { Roads } from './roads.js';
import { SQUARES, readSquares } from './squares.js';
import { byPieces, inSteps } from './steps.js';

/** How far a horizon is looked for: beyond, on this map, a height hardly stands out. */
const HORIZON_REACH_M = 25000;
/** What is said of a slope steeper than the last class, or not known. */
const STEEPEST_DEG = 90;
/** Less land than that, and a map is islands. */
const ISLANDS_SHARE = 0.05;

/**
 * Opens a terrain file, in steps that let the page answer. Rejects with a TerrainFileError when it is not one, is cut short, damaged, or of
 * another version.
 * @param {Uint8Array} bytes
 * @param {{ bareMaps: { seas: object } }} [tables]  with them, the open sea goes on where the tiles of the map stop
 * @returns {Promise<Terrain>}
 */
export async function openTerrain(bytes, tables) {
  const file = await readTerrainFile(bytes);
  return new Terrain(file, await inSteps(partsOf(file)), tables?.bareMaps.seas);
}

/** What takes time in a file. */
function* partsOf(file) {
  const { bounds } = file.header;
  const parts = { altitude: yield* Altitude.of(file.section('altitude')), roads: yield* Roads.of(file.section('roads'), bounds),
    buildings: yield* Buildings.of(file.section('buildings'), bounds) };
  for (const name of ['railways', 'bridges', 'airfields', 'towns']) {
    const things = JSON.parse(new TextDecoder().decode(file.section(name).data));
    yield;
    const all = name === 'railways' ? things.map((line) => line.map(([x, y]) => ({ x, y }))) : things;
    yield* byPieces(all.length, (from, to) => all.slice(from, to).forEach(freeze));
    parts[name] = Object.freeze(all);
  }
  return parts;
}

/** The ground of a theatre. Positions are DCS metres, `x` north and `y` east; nothing here changes once open. */
class Terrain {
  #ground;
  #slope;
  #altitude;
  #free;
  #sea;
  #islands;

  constructor(file, { altitude, roads, buildings, railways, bridges, airfields, towns }, seas) {
    const { header } = file, sea = seas?.[header.theatre];
    /** No sea at all, nowhere to put a ship: told by the tables, which name the maps that have one. */
    this.isLandlocked = seas !== undefined && !sea;
    this.theatre = header.theatre;
    this.edition = header.edition;
    this.credits = header.credits;
    this.sources = freeze([...header.sources, ...(sea?.source ? [sea.source] : [])]);
    this.bounds = freeze(header.bounds);
    this.#ground = new BlockGrid(file.section('ground'));
    this.#slope = new BlockGrid(file.section('slope'));
    this.#altitude = altitude;
    /** Metres, on a map whose relief was read on the F10 map of the game: a slope or a line of sight may be wrong. Null elsewhere. */
    this.heightsWithinM = altitude.withinM;
    this.groundClasses = freeze(file.section('ground').meta.classes);
    this.slopeStepsDeg = freeze(file.section('slope').meta.stepsDeg);
    this.#free = this.groundClasses.indexOf('free');
    this.#sea = sea ? readSquares(sea) : null;
    Object.assign(this, { roads, buildings, railways, bridges, airfields, towns });
  }

  /**
   * What the ground is, on cells of 100 m, or of 25 m on the islands. A cell is free when three quarters of it is, and no building is
   * known there.
   * @param {{ x: number, y: number }} point
   * @returns {'free' | 'water' | 'forest' | 'town' | 'airfield' | 'outside'} 'outside': off the map
   */
  ground(point) {
    const value = this.#ground.at(point);
    if (value < 0) return 'outside';
    return this.isSeaBeyond(point) ? 'water' : this.groundClasses[value];
  }

  /** The side of a cell of the ground, in metres. */
  get groundCellM() {
    return this.#ground.cellM;
  }

  /**
   * Is there nothing but water in the square of 16 cells of a point? A quick answer for the open sea.
   * @param {{ x: number, y: number }} point
   */
  isAllWater(point) {
    return this.#ground.isEven(point, this.groundClasses.indexOf('water'));
  }

  /**
   * Where the tiles of the map stop, its file says free ground whose slope nobody knows, even far out at sea. There, and only there, the
   * coastline tells: 2 km and more from the coast it is the open sea, as flat as the sea of the file, and at 0.
   * @param {{ x: number, y: number }} point
   * @returns {boolean} is it a sea that only the coastline knows?
   */
  isSeaBeyond(point) {
    return this.#sea !== null && this.#slope.at(point) === this.slopeStepsDeg.length && this.#ground.at(point) === this.#free
      && this.#sea.at(point) === SQUARES.w;
  }

  /**
   * The slope, as the upper limit of its class (`slopeStepsDeg`, then 90): the ground is never steeper than what is said.
   * @param {{ x: number, y: number }} point
   * @returns {number}
   */
  slopeDeg(point) {
    return this.slopeStepsDeg[this.isSeaBeyond(point) ? 0 : this.#slope.at(point)] ?? STEEPEST_DEG;
  }

  /**
   * The altitude of the ground, to about 10 m; peaks and ravines narrower than 500 m are lost, and nothing is below the sea.
   * @param {{ x: number, y: number }} point
   * @returns {number | null} metres; null off the map, or where the relief is not known
   */
  altitudeM(point) {
    if (!this.#onMap(point)) return null;
    return this.isSeaBeyond(point) ? 0 : orNull(this.#altitude.at(point.x, point.y));
  }

  /**
   * How high the ground stands in a direction, seen from above a point: 0 is level, 3 hides whatever flies lower than 3 degrees.
   * @param {{ x: number, y: number }} point
   * @param {number} headingDeg
   * @param {{ heightM?: number, reachM?: number }} [eye] the height of the eye above the ground, and how far it looks
   * @returns {number | null} degrees, below 0 when the view plunges; null off the map, or where the relief is not known
   */
  horizonDeg(point, headingDeg, { heightM = 10, reachM = HORIZON_REACH_M } = {}) {
    return this.#onMap(point) ? orNull(this.#altitude.horizonDeg(point, headingDeg, heightM, reachM)) : null;
  }

  /**
   * On a map that is nearly all sea, the squares that hold some land: nobody finds it by looking anywhere. Null on the others.
   * @returns {{ sideM: number, middles: { x: number, y: number }[] } | null}
   */
  get islands() {
    if (this.#islands === undefined) {
      const { sideM, middles } = this.#ground.blocksBesides(this.groundClasses.indexOf('water'));
      const land = middles.filter((middle) => this.#slope.at(middle) !== this.slopeStepsDeg.length);
      const { minX, maxX, minY, maxY } = this.bounds;
      this.#islands = land.length * sideM ** 2 < ISLANDS_SHARE * (maxX - minX) * (maxY - minY) ? freeze({ sideM, middles: land }) : null;
    }
    return this.#islands;
  }

  #onMap(point) {
    return this.#ground.at(point) >= 0;
  }

  /** The share of the ground that is free around a point, 0 to 1. @param {{ x: number, y: number }} point @param {number} radiusM */
  freeShare(point, radiusM) {
    return this.isSeaBeyond(point) ? 0 : this.#ground.share(point, radiusM, this.#free);
  }
}

function orNull(number) {
  return Number.isNaN(number) ? null : number;
}

function freeze(value) {
  if (typeof value === 'object' && value !== null) Object.values(value).forEach(freeze);
  return Object.freeze(value);
}
