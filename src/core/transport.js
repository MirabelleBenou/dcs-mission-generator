/**
 * Who goes aboard what, and what an aircraft can lift: what our tables know of it, and « nobody knows » for the rest. The table
 * `data/tables/transports.json` says where each thing comes from.
 */
import { get, list } from './lua.js';
import { takeOffMass, weaponInfo } from './loadouts.js';
import { typeInfo } from './tables.js';

/** Does DCS let this type climb aboard? True for the infantry, false for what is surely not, null when nobody knows. */
export function climbsAboard(tables, type) {
  const family = tables.vehicles.types[type]?.family;
  if (family === undefined || tables.transports.onFoot.includes(type)) return null;
  return family === 'infantry';
}

/** The first type of a list that surely never climbs aboard, or undefined. */
export const neverAboard = (tables, types) => types.find((type) => climbsAboard(tables, type) === false);

/** Are they all infantry, by our tables? Those are the men that a sentence carries. @param {{ category: string, units: object[] }} group */
export const isInfantry = (tables, { category, units }) =>
  category === 'vehicle' && units.every(({ type }) => climbsAboard(tables, type) === true);

const known = (tables, type) => tables.transports.aircraft[type] ?? {};

/** Does DCS take men aboard this type? True, false, or null when nobody knows. */
export const hasCabin = (tables, type) => known(tables, type).cabin ?? null;

/** Can this type sling a load? True, false, or null when nobody knows. */
export const hasHook = (tables, type) => known(tables, type).hook ?? null;

/** How many men of this mass the cabin of a type takes, or null when nobody knows. */
export function menRoom(tables, type, manKg = tables.transports.manKg) {
  const { roomKg } = known(tables, type);
  return roomKg === undefined ? null : Math.floor(roomKg / manKg);
}

/**
 * Which groups go in which aircraft. Where the room of each is known, the largest group takes the aircraft with the most room left; else one
 * after the other. A group that fits nowhere goes in the roomiest all the same: DCS has the last word.
 * @param {{ id: number, room: number | null }[]} carriers
 * @param {{ id: number, men: number }[]} groups
 * @returns {Record<number, number[]>} the groups of each aircraft, in the order in which they were given
 */
export function sharedOut(carriers, groups) {
  const ids = groups.map(({ id }) => id);
  if (carriers.some(({ room }) => room === null))
    return Object.fromEntries(carriers.map(({ id }, i) => [id, ids.filter((_, k) => k % carriers.length === i)]));
  const left = new Map(carriers.map(({ id, room }) => [id, room])),
    aboard = new Map(carriers.map(({ id }) => [id, []]));
  for (const { id, men } of groups.toSorted((a, b) => b.men - a.men)) {
    const [carrier] = [...left].reduce((best, one) => (one[1] > best[1] ? one : best));
    aboard.get(carrier).push(id);
    left.set(carrier, left.get(carrier) - men);
  }
  return Object.fromEntries([...aboard].map(([carrier, all]) => [carrier, ids.filter((id) => all.includes(id))]));
}

// ---------------------------------------------------------------- the mass

const pylonsOf = (payload) =>
  Object.fromEntries((get(payload, 'pylons')?.keys ?? []).map((station) => [station, get(payload, 'pylons', station, 'CLSID')]));

/**
 * What an aircraft of the mission can still take, as it is loaded; null where our tables have no mass for it.
 * @param {object} unit  its table
 * @returns {{ leftKg: number, fuelKg: number, weaponsKg: number } | null}  `leftKg`: under 0 when it is too heavy already
 */
export function massLeft(tables, unit) {
  const payload = get(unit, 'payload'),
    pylons = pylonsOf(payload),
    fuelKg = Number(get(payload, 'fuel') ?? 0),
    mass = takeOffMass(tables, get(unit, 'type'), { pylons, fuelKg, gunPct: get(payload, 'gun') ?? 0 });
  if (!mass) return null;
  const weaponsKg = Object.values(pylons).reduce((sum, clsid) => sum + (weaponInfo(tables, clsid)?.massKg ?? 0), 0);
  return { leftKg: mass.maxKg - mass.massKg, fuelKg, weaponsKg };
}

/**
 * What must come off a flight for each of its aircraft to take this much, or null when it can, or when nobody knows.
 * @param {object} table  that of the group
 * @returns {{ type: string, overKg: number, weaponsKg: number, fuelShare: number | null } | null}  `fuelShare`: that of the internal tanks
 *   with which it would do, its weapons as they are; null when no share would, or when it would leave less than a third
 */
export function toShed(tables, category, table, cargoKg) {
  const over = list(get(table, 'units'))
    .map((unit) => ({ unit, mass: massLeft(tables, unit) }))
    .filter(({ mass }) => mass && mass.leftKg < cargoKg)
    .toSorted((a, b) => a.mass.leftKg - b.mass.leftKg)[0];
  if (!over) return null;
  const type = get(over.unit, 'type'),
    tankKg = typeInfo(tables, category, type)?.fuelKg,
    overKg = cargoKg - over.mass.leftKg,
    share = tankKg ? Math.floor(((over.mass.fuelKg - overKg) / tankKg) * 100) / 100 : 0;
  return { type, overKg: Math.ceil(overKg), weaponsKg: Math.round(over.mass.weaponsKg), fuelShare: share >= LEAST_FUEL ? share : null };
}
const LEAST_FUEL = 1 / 3;
