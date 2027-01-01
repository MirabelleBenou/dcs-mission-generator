/**
 * What the ground allows. Without a terrain file nothing is known, so nothing is refused: the checks say that the ground was not looked at.
 * On a map that has none (src/terrain/bare.js), only the open sea is known, and what is surely land.
 */
import { along, distance } from './geo.js';
import { Refusal } from './refusal.js';

const MAX_SLOPE_DEG = { vehicle: 25, static: 15 };
const ON_ROAD_M = 20; // this close to a road, a vehicle is on it, whatever the class of the ground around
const WATER_STEP_M = 50;
const NOT_LAND = ['water', 'outside', 'unknown'];
const LAND_STEP_M = 200; // a ship goes far, and no island that DCS shows is smaller

/** Is the ground known: its slopes, its woods, its houses, its roads? @param {object | null} terrain */
export const hasGround = (terrain) => Boolean(terrain) && !terrain.isBare;

/**
 * Why a unit cannot stand here, or null.
 * @param {object | null} terrain
 * @param {string} category  of the group
 * @param {{ x: number, y: number }} point
 * @param {{ road?: boolean, aircraft?: boolean, ship?: boolean, onStand?: boolean, onDeck?: boolean }} [how]  the unit starts on a road;
 *   a static is an aircraft, or a ship; it may be put on a parking stand, whatever the ground around is called; it is tied to a deck
 * @returns {'outside' | 'water' | 'forest' | 'town' | 'airfield' | 'slope' | 'land' | null}
 */
export function groundProblem(terrain, category, point, { onStand = false, onDeck = false, ...how } = {}) {
  if (!terrain || onDeck) return null;
  const why = problemOfGround(terrain, category, point, how);
  return why && why !== 'outside' && onStand && isInStand(terrain, point) ? null : why;
}

function problemOfGround(terrain, category, point, { road = false, aircraft = false, ship = false }) {
  const ground = terrain.ground(point);
  if (ground === 'outside') return ground;
  if (terrain.isBare) return bareProblem(ground, category, ship);
  if (category === 'ship') return ground === 'water' ? null : 'land';
  if (!(category in MAX_SLOPE_DEG) || (road && terrain.roads.nearest(point, ON_ROAD_M))) return null;
  if (ground === 'water' && ship) return null;
  if (ground !== 'free') return aircraft && ground === 'airfield' ? null : ground;
  return terrain.slopeDeg(point) > MAX_SLOPE_DEG[category] ? 'slope' : null;
}

/** An airfield has nothing further than this from its middle. */
const FIELD_M = 8000;

/** Is this point in the box of a stand of an airfield, whichever way that box is turned? The cells of the ground are wider than a stand. */
export const isInStand = ({ airfields = [] }, point) => airfields.some((field) => distance(field, point) < FIELD_M
  && field.stands.some((stand) => distance(stand, point) <= Math.hypot(stand.lengthM || 0, stand.widthM || 0) / 2));

/** Where the ground is not known: a ship on the land, or the rest on the open sea; near the coast nobody can tell. */
function bareProblem(ground, category, ship) {
  if (category === 'ship') return ground === 'land' ? ground : null;
  return category in MAX_SLOPE_DEG && ground === 'water' && !ship ? ground : null;
}

/**
 * Refuses a place that is outside of the map (OUTSIDE_THEATRE) or where the unit cannot stand (BAD_GROUND). `who` goes into the refusal.
 */
export function requireGround(terrain, category, point, how, who = {}) {
  const why = groundProblem(terrain, category, point, how),
    { x, y } = point;
  if (why === 'outside') throw new Refusal('OUTSIDE_THEATRE', { ...who, x, y });
  if (why) throw new Refusal('BAD_GROUND', { ...who, why, x, y });
}

/**
 * The same ground, for whoever was told what is wrong with a place and wants his things there all the same: it takes them anywhere on the
 * map.
 */
export function takesAnything(terrain, category) {
  if (!terrain) return terrain;
  const ground = (point) => (terrain.ground(point) === 'outside' ? 'outside' : category === 'ship' ? 'water' : 'free'),
    own = { isBare: false, ground, slopeDeg: () => 0 };
  const read = (map, name) => own[name] ?? (typeof map[name] === 'function' ? map[name].bind(map) : map[name]);
  return new Proxy(terrain, { get: read });
}

/** Refuses a place outside of the map, for what is not on the ground. */
export function requireInside(terrain, { x, y }) {
  if (terrain?.ground({ x, y }) === 'outside') throw new Refusal('OUTSIDE_THEATRE', { x, y });
}

/** The first point of a straight leg that is in the water, or null: DCS drives a column into a lake without a word. */
export function waterOnLeg(terrain, from, to) {
  return terrain ? (along(from, to, WATER_STEP_M).find((point) => terrain.ground(point) === 'water') ?? null) : null;
}

/** The first point of a straight leg that is on land, or null: DCS sends a ship across an island without a word. */
export function landOnLeg(terrain, from, to) {
  return terrain ? (along(from, to, LAND_STEP_M).find((point) => !NOT_LAND.includes(terrain.ground(point))) ?? null) : null;
}
