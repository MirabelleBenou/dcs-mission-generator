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

/** The men with their arms that the real aircraft takes; 0 when a squad has no room in it, null when nobody said. */
export const seatsOf = (tables, type) => known(tables, type).seats ?? null;

/** Is it one that takes a squad somewhere? What the generator offers « Transport » to. */
export const takesSquad = (tables, type) => hasCabin(tables, type) === true || seatsOf(tables, type) > 0;

/** How many men of this mass the cabin of a type takes, or null when nobody knows. */
export function menRoom(tables, type, manKg = tables.transports.manKg) {
  const { roomKg } = known(tables, type);
  return roomKg === undefined ? null : Math.floor(roomKg / manKg);
}

/** The squads that some men make, no more than `most` in each: as few as can be, and as even. @returns {number[]} */
export function squadSizes(men, most) {
  const squads = Math.ceil(men / most);
  return Array.from({ length: squads }, (_, i) => Math.floor(men / squads) + (i < men % squads ? 1 : 0));
}

/**
 * Which groups go in which aircraft. Where the room of each is known, the largest takes the aircraft with the most room left; else one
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

// ---------------------------------------------------------------- the crates

/** Can it hang under a helicopter? @param {import('./views.js').UnitView} unit */
export const isLoad = ({ look }) => look?.canCargo === true;

/**
 * The least and the most that a crate of this type weighs; `known`: as DCS has them, and not as we chose.
 * @returns {{ minKg: number, maxKg: number, known: boolean }}
 */
export function crateRange(tables, type) {
  const own = tables.statics.types[type]?.rangeKg,
    [minKg, maxKg] = own ?? tables.transports.crateKg;
  return { minKg, maxKg, known: own !== undefined };
}

/**
 * The helicopters that could lift a load, each with what it can still take as it is loaded.
 * @param {{ id: number, category: string, units: object[] }[]} flights
 * @param {(id: number) => object} tableOf  the table of a group
 * @returns {{ id: number, type: string, hook: boolean | null, leftKg: number | null, lifts: boolean | null }[]}  `lifts`: null when our
 *   tables have no mass for it
 */
export function liftersOf(tables, flights, tableOf, massKg) {
  return flights
    .filter(({ category }) => category === 'helicopter')
    .map(({ id, units: [{ type }] }) => {
      const left = list(get(tableOf(id), 'units')).map((unit) => massLeft(tables, unit)?.leftKg ?? null),
        leftKg = left.includes(null) ? null : Math.floor(Math.min(...left)),
        { hookKg = Infinity } = known(tables, type);
      return { id, type, hook: hasHook(tables, type), leftKg, lifts: leftKg === null ? null : Math.min(leftKg, hookKg) >= massKg };
    });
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
 * @returns {{ type: string, overKg: number, weaponsKg: number, fuelShare: number | null, bareShare: number | null, mostKg: number } | null}
 *   `fuelShare`: that of the internal tanks with which it would do, its weapons as they are; null when it would leave less than a third;
 *   `bareShare`: the same without its weapons; `mostKg`: what it could take without them and with a third of its fuel
 */
export function toShed(tables, category, table, cargoKg) {
  const over = list(get(table, 'units'))
    .map((unit) => ({ unit, mass: massLeft(tables, unit) }))
    .filter(({ mass }) => mass && mass.leftKg < cargoKg)
    .toSorted((a, b) => a.mass.leftKg - b.mass.leftKg)[0];
  if (!over) return null;
  const type = get(over.unit, 'type'),
    tankKg = typeInfo(tables, category, type)?.fuelKg,
    { leftKg, fuelKg, weaponsKg } = over.mass,
    overKg = cargoKg - leftKg;
  const shareWithout = (kg) => {
    const share = tankKg ? Math.floor(((fuelKg - Math.max(0, kg)) / tankKg) * 100) / 100 : 0;
    return share >= LEAST_FUEL ? share : null;
  };
  return {
    ...{ type, overKg: Math.ceil(overKg), weaponsKg: Math.round(weaponsKg) },
    ...{ fuelShare: shareWithout(overKg), bareShare: weaponsKg > 0 ? shareWithout(overKg - weaponsKg) : null },
    mostKg: Math.floor(leftKg + weaponsKg + Math.max(0, fuelKg - LEAST_FUEL * (tankKg ?? 0))),
  };
}
const LEAST_FUEL = 1 / 3;
