/** The stands of an airfield: which ones an aircraft fits on, and which ones are free. */
import { distance } from './geo.js';
import { airbaseSides, groups } from './views.js';
import { setIn } from './lua.js';
import { withRoot } from './state.js';
import { typeInfo } from './tables.js';
import { Refusal } from './refusal.js';

const TAKEN_M = 10; // an aircraft this close to the middle of a stand is on it, whatever number the file gives it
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
function fits(stand, category, sizeM) {
  if (!stand[category]) return false;
  return !sizeM || [stand.lengthM, stand.widthM, stand.heightM].every((room, i) => !room || !sizeM[i] || room > sizeM[i]);
}

/** The aircraft that are on the ground at the start, those that are statics too. */
function parkedAircraft(state) {
  const onGround = (group) =>
    group.category === 'static' ? STATIC_AIRCRAFT.includes(group.units[0]?.kind) : group.route[0]?.type !== 'turningPoint';
  return groups(state)
    .filter((group) => ['static', 'plane', 'helicopter'].includes(group.category) && onGround(group))
    .flatMap((group) => group.units.map((unit) => ({ x: unit.x, y: unit.y, groupId: group.id })));
}

/**
 * The stands of an airfield that a type fits on: `{ ...stand, takenBy }`, `takenBy` being the id of a group or null.
 * @param {{ state: object, terrain: object, tables: object }} ctx
 */
export function standsFor({ state, terrain, tables }, airbaseId, category, type) {
  const near = parkedAircraft(state),
    { sizeM } = typeInfo(tables, category, type);
  return findAirfield(terrain, airbaseId)
    .stands.filter((stand) => fits(stand, category, sizeM))
    .map((stand) => ({ ...stand, takenBy: near.find((aircraft) => distance(aircraft, stand) < TAKEN_M)?.groupId ?? null }));
}

/**
 * Free stands for a flight, close to one another, from `from` or from the middle of the airfield.
 * Refused: NO_STAND; for the stands that were asked for by name, NOT_FOUND, STAND_TAKEN and WRONG_STAND.
 */
export function chooseStands(ctx, airbaseId, category, type, count, { names, from } = {}) {
  const usable = standsFor(ctx, airbaseId, category, type),
    field = findAirfield(ctx.terrain, airbaseId);
  if (names) return names.map((name) => namedStand(field, usable, name));
  const chosen = [];
  while (chosen.length < count) {
    const near = chosen.at(-1) ?? from ?? field,
      free = usable.filter((stand) => stand.takenBy === null && !chosen.includes(stand));
    if (!free.length) throw new Refusal('NO_STAND', { airbaseId, type, wanted: count, free: chosen.length });
    chosen.push(free.reduce((best, stand) => (distance(near, stand) < distance(near, best) ? stand : best)));
  }
  return chosen;
}

function namedStand(field, usable, name) {
  if (!field.stands.some((stand) => stand.name === name)) throw new Refusal('NOT_FOUND', { kind: 'stand', name });
  const stand = usable.find((s) => s.name === name);
  if (!stand) throw new Refusal('WRONG_STAND', { stand: name });
  if (stand.takenBy !== null) throw new Refusal('STAND_TAKEN', { stand: name, groupId: stand.takenBy });
  return stand;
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
  const root = setIn(warehouses.root, ['airports', airbaseId, 'coalition'], side.toUpperCase());
  return { state: withRoot(state, 'warehouses', root), joined: true };
}
