/** The stands of an airfield: which ones an aircraft fits on, and which ones are free. */
import { distance } from './geo.js';
import { airbaseSides, typeOfPoint } from './views.js';
import { indexOf, memo } from './walk.js';
import { get, list, setIn } from './lua.js';
import { withRoot } from './state.js';
import { typeInfo } from './tables.js';
import { Refusal } from './refusal.js';

export const TAKEN_M = 10; // an aircraft this close to the middle of a stand is on it, whatever number the file gives it
const STATIC_AIRCRAFT = ['Planes', 'Helicopters'];

/** The airfield with this id. Refused: NO_TERRAIN_DATA, for without a terrain nobody knows where the stands are; NOT_FOUND. */
export function findAirfield(terrain, id) {
  if (!terrain) throw new Refusal('NO_TERRAIN_DATA', { airbaseId: id });
  const field = terrain.airfields.find((airfield) => airfield.id === id);
  if (!field) throw new Refusal('NOT_FOUND', { kind: 'airbase', id });
  return field;
}

/**
 * Does the aircraft fit? A helicopter of a player that is put on the stand of a plane appears somewhere else; a plane that is too big does
 * too.
 * A type whose size we do not know is judged on the marks alone.
 */
export function fits(stand, category, sizeM) {
  if (!stand[category]) return false;
  return !sizeM || [stand.lengthM, stand.widthM, stand.heightM].every((room, i) => !room || !sizeM[i] || room > sizeM[i]);
}

/** The aircraft of a piece of the mission that are on the ground at the start, those that are statics too. */
const parkedIn = memo(({ category, all }) => {
  if (!['static', 'plane', 'helicopter'].includes(category)) return [];
  const onGround = (table) =>
    category === 'static'
      ? STATIC_AIRCRAFT.includes(get(table, 'units', 1, 'category'))
      : typeOfPoint(get(table, 'route', 'points', 1)) !== 'turningPoint';
  return all
    .filter(({ table }) => onGround(table))
    .flatMap(({ id, table }) => list(get(table, 'units')).map((unit) => ({ x: get(unit, 'x'), y: get(unit, 'y'), groupId: id })));
});

/**
 * The stands of an airfield that a type fits on: `{ ...stand, takenBy }`, `takenBy` being the id of a group or null. Those of the group
 * `movingId` are free: it is leaving them.
 * @param {{ state: object, terrain: object, tables: object }} ctx
 */
export function standsFor({ state, terrain, tables }, airbaseId, category, type, movingId) {
  const near = indexOf(state.docs.mission.root)
      .pieces.flatMap(parkedIn)
      .filter(({ groupId }) => groupId !== movingId),
    sizeM = typeInfo(tables, category, type)?.sizeM;
  return findAirfield(terrain, airbaseId)
    .stands.filter((stand) => fits(stand, category, sizeM))
    .map((stand) => ({ ...stand, takenBy: near.find((aircraft) => distance(aircraft, stand) < TAKEN_M)?.groupId ?? null }));
}

/**
 * Free stands for a flight, close to one another, from `from` or from the middle of the airfield; `movingId` is the flight, if it is there.
 * Refused: NO_STAND; for the stands that were asked for by name, NOT_FOUND, STAND_TAKEN and WRONG_STAND.
 */
export function chooseStands(ctx, airbaseId, category, type, count, { names, from, movingId } = {}) {
  const usable = standsFor(ctx, airbaseId, category, type, movingId),
    field = findAirfield(ctx.terrain, airbaseId);
  if (names) return names.reduce((chosen, name) => [...chosen, namedStand(field, usable, name, chosen)], []);
  const chosen = [];
  while (chosen.length < count) {
    const near = chosen.at(-1) ?? from ?? field,
      free = usable.filter((stand) => stand.takenBy === null && !chosen.includes(stand));
    if (!free.length) throw new Refusal('NO_STAND', { airbaseId, type, wanted: count, free: chosen.length });
    chosen.push(free.reduce((best, stand) => (distance(near, stand) < distance(near, best) ? stand : best)));
  }
  return chosen;
}

/** The stand with this name. Several may have it in one airfield: the first that is free, fits, and is not among those already chosen. */
function namedStand(field, usable, name, chosen) {
  if (!field.stands.some((stand) => stand.name === name)) throw new Refusal('NOT_FOUND', { kind: 'stand', name });
  const fitting = usable.filter((stand) => stand.name === name);
  if (!fitting.length) throw new Refusal('WRONG_STAND', { stand: name });
  const stand = fitting.find((one) => one.takenBy === null && !chosen.includes(one));
  if (!stand) throw new Refusal('STAND_TAKEN', { stand: name, groupId: fitting[0].takenBy });
  return stand;
}

/**
 * The stand that an aircraft is on, or null when it is on none, or when we do not know its airfield. The place says it, not the number: DCS
 * numbers its stands again from one version of a map to the next, and real missions have old numbers.
 * @param {{ x: number, y: number }} place
 */
export function standOf(terrain, airbaseId, place) {
  const field = terrain?.airfields.find(({ id }) => id === airbaseId);
  return field?.stands.find((stand) => distance(stand, place) < TAKEN_M) ?? null;
}

/** The fields of a unit on its stand, as DCS writes them. */
export function onStand(stand) {
  return { x: stand.x, y: stand.y, alt: 0, alt_type: 'BARO', speed: 0, parking: String(stand.id), parking_id: stand.name };
}

/**
 * The state with an airfield on the side of a flight that starts there. Refused: AIRBASE_NOT_FRIENDLY.
 * @returns {{ state: object, joined: boolean }}  `joined` when a neutral airfield took the side
 */
export function befriend(state, airbaseId, side) {
  const { warehouses } = state.docs,
    now = airbaseSides(state)[airbaseId];
  if (now === side || !warehouses || now === undefined) return { state, joined: false };
  if (now !== 'neutrals') throw new Refusal('AIRBASE_NOT_FRIENDLY', { airbaseId, side: now });
  return { state: withAirbaseSide(state, airbaseId, side), joined: true };
}

/** The state with an airfield of the mission on this side. The file writes the sides of airfields in capitals, and in the singular. */
export function withAirbaseSide(state, airbaseId, side) {
  if (airbaseSides(state)[airbaseId] === side) return state;
  const path = ['airports', airbaseId, 'coalition'],
    value = side === 'neutrals' ? 'NEUTRAL' : side.toUpperCase();
  return withRoot(state, 'warehouses', setIn(state.docs.warehouses.root, path, value));
}
