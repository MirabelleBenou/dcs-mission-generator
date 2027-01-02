/**
 * What DCS refuses, or turns in silence into something else: one question for each kind of unit, the same when it is put, when it joins a
 * group and when it is changed. An operation asks, builds, then puts away; it has no refusal of its own on the unit itself.
 */
import { staticLook } from './build.js';
import { requireGround } from './ground.js';
import { isAircraft, isPlayer } from './kinds.js';
import { fits } from './stands.js';
import { get, list } from './lua.js';
import { indexOf, memo } from './walk.js';
import { countryHas, typeInfo } from './tables.js';
import { Refusal } from './refusal.js';

/** Refused: UNKNOWN_TYPE for a type that DCS does not have, TYPE_NOT_IN_COUNTRY for one that the country does not. */
function requireType(tables, category, type, country) {
  if (!typeInfo(tables, category, type)) throw new Refusal('UNKNOWN_TYPE', { category, type });
  if (!countryHas(tables, country, category, type)) throw new Refusal('TYPE_NOT_IN_COUNTRY', { country, type });
}

/** Can a player sit in it? */
export function isFlyable(tables, category, type) {
  return isAircraft(category) && Boolean(typeInfo(tables, category, type)?.task);
}

/** Who drives or flies. Refused: NOT_FOR_CATEGORY for a static, NOT_FLYABLE for a player where nobody can sit. */
export function requireCrew(tables, category, type, skill) {
  if (category === 'static') throw new Refusal('NOT_FOR_CATEGORY', { field: 'skill', category });
  if (isPlayer(skill) && !isFlyable(tables, category, type)) throw new Refusal('NOT_FLYABLE', { type });
}

const SOLO = 'Player';
/** The units of a piece of the mission that hold the one seat « Player ». */
const soloIn = memo(({ all }) =>
  all.flatMap(({ table }) => list(get(table, 'units')).filter((unit) => get(unit, 'skill') === SOLO)).map((unit) => get(unit, 'unitId')),
);

/** « Player » is the seat of a game alone, and DCS has one of them for a whole mission. Refused: PLAYER_TAKEN. */
export function requireSeat({ state }, skill, unitId = null) {
  if (skill !== SOLO) return;
  const [other] = indexOf(state.docs.mission.root)
    .pieces.flatMap(soloIn)
    .filter((id) => id !== unitId);
  if (other !== undefined) throw new Refusal('PLAYER_TAKEN', { unitId: other });
}

/** Has the aircraft a radio for this frequency? Where the tables do not know its radios, nobody can tell. */
export function hasFrequency(tables, category, type, mhz) {
  const bands = typeInfo(tables, category, type)?.bandsMhz ?? [];
  return !bands.length || bands.some(([low, high]) => mhz >= low && mhz <= high);
}

/** Refused: BAD_FREQUENCY, for a frequency that no radio of the aircraft has: DCS would not save the mission. */
export function requireFrequency(tables, category, type, mhz) {
  if (!hasFrequency(tables, category, type, mhz))
    throw new Refusal('BAD_FREQUENCY', { type, bandsMhz: typeInfo(tables, category, type).bandsMhz });
}

/** An aircraft, with who flies it and the stand it is on, if any. Refused too: WRONG_STAND. */
export function requireAircraft({ tables }, { category, type, country, skill, stand = null }) {
  requireType(tables, category, type, country);
  requireCrew(tables, category, type, skill);
  if (stand && !fits(stand, category, typeInfo(tables, category, type).sizeM))
    throw new Refusal('WRONG_STAND', { stand: stand.name, type });
}

/**
 * A vehicle, where it stands. `said` goes with the refusal of the ground: which unit it is.
 * @param {{ x: number, y: number } | null} place  null: it does not move
 */
export function requireVehicle({ tables, terrain, anyGround }, { type, country, skill }, place, { road = false, ...said } = {}) {
  requireType(tables, 'vehicle', type, country);
  requireCrew(tables, 'vehicle', type, skill);
  if (place) requireGround(terrain, 'vehicle', place, { road, anyGround }, { ...said, type });
}

/** A static, where it stands. Refused too: UNKNOWN_SHAPE. @returns {object} what DCS must know to draw it */
export function requireStatic({ tables, terrain, anyGround }, { type, look }, place) {
  const drawn = staticLook(tables, type, look);
  if (place) requireGround(terrain, 'static', place, { ...staysLike(drawn.category), anyGround }, { type });
  return drawn;
}

/** Is this static an aircraft, by its DCS category? It can stand on an airfield. */
export const isAircraftStatic = (kind) => kind === 'Planes' || kind === 'Helicopters';
/** What the ground must know of a static, by its DCS category. Whatever it is, it can stand on a parking stand. */
export const staysLike = (kind) => ({ aircraft: isAircraftStatic(kind), ship: kind === 'Ships', onStand: true });
