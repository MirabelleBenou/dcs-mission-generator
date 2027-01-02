/**
 * What the ground allows. Without a terrain file nothing is known, so nothing is refused: the checks say that the ground was not looked at.
 * On a map that has none (src/terrain/bare.js), only the open sea is known, and what is surely land.
 *
 * `ctx.anyGround`: a person puts things there by hand. As in the editor of DCS, the ground then refuses only a vehicle or an object in the
 * water and a ship on the land; the screen warns of a wood, houses or a slope. Searches for a place still read all of it (`forSearch`).
 */
import { along, distance } from './geo.js';
import { Refusal } from './refusal.js';

const MAX_SLOPE_DEG = { vehicle: 25, static: 15 };
const ON_ROAD_M = 20; // this close to a road, a vehicle is on it, whatever the class of the ground around
const WATER_STEP_M = 50;
const NOT_LAND = ['water', 'outside', 'unknown'];
const NEVER = ['outside', 'water', 'land']; // what the editor of DCS refuses too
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

/** Is a place refused for what is wrong with it? @param {string | null} why  of groundProblem() */
export const isRefused = (why, anyGround) => Boolean(why) && (!anyGround || NEVER.includes(why));

/**
 * Refuses a place that is outside of the map (OUTSIDE_THEATRE) or where the unit cannot stand (BAD_GROUND). `who` goes into the refusal.
 * `anyGround`: put there by hand.
 */
export function requireGround(terrain, category, point, { anyGround = false, ...how } = {}, who = {}) {
  const why = groundProblem(terrain, category, point, how),
    { x, y } = point;
  if (!isRefused(why, anyGround)) return;
  if (why === 'outside') throw new Refusal('OUTSIDE_THEATRE', { ...who, x, y });
  throw new Refusal('BAD_GROUND', { ...who, why, x, y });
}

/** A terrain seen another way is made once: what is read of it and kept, as its railways, is kept with the object that was read. */
const AS_SEA = new WeakMap(),
  AS_LAND = new WeakMap(),
  AS_SOUGHT = new WeakMap();

/** The same ground, but for what `own` says of it. */
function seenAs(made, terrain, own) {
  if (!terrain) return terrain;
  const read = (map, name) => own[name] ?? (typeof map[name] === 'function' ? map[name].bind(map) : map[name]);
  if (!made.has(terrain)) made.set(terrain, new Proxy(terrain, { get: read }));
  return made.get(terrain);
}

/**
 * The same ground, for whoever was told what is wrong with a place and wants his things there all the same: it takes them anywhere on the
 * map.
 */
export function takesAnything(terrain, category) {
  const isShip = category === 'ship';
  const ground = (point) => (terrain.ground(point) === 'outside' ? 'outside' : isShip ? 'water' : 'free');
  return seenAs(isShip ? AS_SEA : AS_LAND, terrain, { isBare: false, ground, slopeDeg: () => 0 });
}

/**
 * What a search for a place reads. By hand too, the ground is looked at as it is, but that nothing is wrong with an airfield, its slopes
 * included: the search takes a place without fault when there is one.
 */
export function forSearch(ctx) {
  if (!ctx.anyGround) return ctx;
  const { terrain } = ctx,
    isField = (point) => terrain.ground(point) === 'airfield';
  const ground = (point) => (isField(point) ? 'free' : terrain.ground(point));
  const slopeDeg = (point) => (isField(point) ? 0 : terrain.slopeDeg(point));
  return { ...ctx, anyGround: false, terrain: seenAs(AS_SOUGHT, terrain, { ground, slopeDeg }) };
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
