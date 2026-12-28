import { Altitude } from './altitude.js';
import { Buildings } from './buildings.js';
import { readTerrainFile } from './format.js';
import { BlockGrid } from './grid.js';
import { Roads } from './roads.js';
import { byPieces, inSteps } from './steps.js';

/** How far a horizon is looked for: beyond, on this map, a height hardly stands out. */
const HORIZON_REACH_M = 25000;
/** What is said of a slope steeper than the last class, or not known. */
const STEEPEST_DEG = 90;

/**
 * Opens a terrain file, in steps that let the page answer. Rejects with a TerrainFileError when it is not one, is cut short, damaged, or of
 * another version.
 * @param {Uint8Array} bytes
 * @returns {Promise<Terrain>}
 */
export async function openTerrain(bytes) {
  const file = await readTerrainFile(bytes);
  return new Terrain(file, await inSteps(partsOf(file)));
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

  constructor(file, { altitude, roads, buildings, railways, bridges, airfields, towns }) {
    const { header } = file;
    this.theatre = header.theatre;
    this.edition = header.edition;
    this.credits = header.credits;
    this.sources = freeze(header.sources);
    this.bounds = freeze(header.bounds);
    this.#ground = new BlockGrid(file.section('ground'));
    this.#slope = new BlockGrid(file.section('slope'));
    this.#altitude = altitude;
    this.groundClasses = freeze(file.section('ground').meta.classes);
    this.slopeStepsDeg = freeze(file.section('slope').meta.stepsDeg);
    this.#free = this.groundClasses.indexOf('free');
    Object.assign(this, { roads, buildings, railways, bridges, airfields, towns });
  }

  /**
   * What the ground is, on 100 m cells. A cell is free when three quarters of it is, and no building is known there.
   * @param {{ x: number, y: number }} point
   * @returns {'free' | 'water' | 'forest' | 'town' | 'airfield' | 'outside'} 'outside': off the map
   */
  ground(point) {
    const value = this.#ground.at(point);
    return value < 0 ? 'outside' : this.groundClasses[value];
  }

  /**
   * The slope, as the upper limit of its class (`slopeStepsDeg`, then 90): the ground is never steeper than what is said.
   * @param {{ x: number, y: number }} point
   * @returns {number}
   */
  slopeDeg(point) {
    return this.slopeStepsDeg[this.#slope.at(point)] ?? STEEPEST_DEG;
  }

  /**
   * The altitude of the ground, to about 10 m; peaks and ravines narrower than 500 m are lost, and nothing is below the sea.
   * @param {{ x: number, y: number }} point
   * @returns {number | null} metres; null off the map, or where the relief is not known
   */
  altitudeM(point) {
    return this.#onMap(point) ? orNull(this.#altitude.at(point.x, point.y)) : null;
  }

  /**
   * How high the ground stands in a direction, seen from above a point: 0 is level, 3 hides whatever flies lower than 3 degrees.
   * @param {{ x: number, y: number }} point
   * @param {number} headingDeg
   * @param {{ heightM?: number, reachM?: number }} [eye] the height of the eye above the ground, and how far it looks
   * @returns {number | null} degrees, below 0 when the view plunges; null where altitudeM is
   */
  horizonDeg(point, headingDeg, { heightM = 10, reachM = HORIZON_REACH_M } = {}) {
    return this.#onMap(point) ? orNull(this.#altitude.horizonDeg(point, headingDeg, heightM, reachM)) : null;
  }

  #onMap(point) {
    return this.#ground.at(point) >= 0;
  }

  /** The share of the ground that is free around a point, 0 to 1. @param {{ x: number, y: number }} point @param {number} radiusM */
  freeShare(point, radiusM) {
    return this.#ground.share(point, radiusM, this.#free);
  }
}

function orNull(number) {
  return Number.isNaN(number) ? null : number;
}

function freeze(value) {
  if (typeof value === 'object' && value !== null) Object.values(value).forEach(freeze);
  return Object.freeze(value);
}
