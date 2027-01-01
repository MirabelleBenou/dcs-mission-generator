/**
 * What an aircraft carries: the loadouts of data/tables/loadouts.json by role and by year, and the rules of the DCS editor for any other,
 * from data/tables/pylons.json.
 *
 * @typedef {{ id: string, roles: string[], from: number, name: { fr: string, en: string }, pylons: Record<string, string>,
 *   fuelShare?: number, origin: 'ours' | 'mission', notAboard?: { weapon: string, type: string } }} Loadout  `pylons`: the CLSID of the
 *   weapon by station; `from`: the first year; `notAboard`: what it has on paper, and that DCS did not count aboard when we tried it
 */
import { roleOf, taskOf } from './tasks.js';
import { typeInfo } from './tables.js';
import { Refusal } from './refusal.js';

const isBare = (clsid) => clsid.startsWith('<CLEAN'); // the station without its pylon
/** Where to look for the weapons of a role. The other roles carry none. */
const WEAPONS_OF_ROLE = {
  strike: ['strike', 'cas'],
  cas: ['cas', 'strike'],
  cap: ['cap'],
  sead: ['sead'],
  intercept: ['cap'],
  escort: ['cap'],
  afac: ['cas'],
};
/** @type {Loadout} */
const UNARMED = Object.freeze({ id: 'none', roles: [], from: 0, name: { fr: 'sans arme', en: 'unarmed' }, pylons: {}, origin: 'ours' });

/** Every loadout of a type, for a list on the screen. @returns {Loadout[]} */
export function loadoutsOf(tables, type) {
  return Object.hasOwn(tables.loadouts.types, type) ? tables.loadouts.types[type] : [];
}

/** The loadouts of a type for a role; those of a role that is close when it has none, or none yet in that year. */
function forRole(tables, type, role, year = Infinity) {
  const known = loadoutsOf(tables, type),
    some = WEAPONS_OF_ROLE[role].map((name) => known.filter(({ roles }) => roles.includes(name))).filter((one) => one.length);
  return some.find((one) => inYear(one, year).length) ?? some[0] ?? [];
}

/** The same for a screen: none for a role that carries no weapon, or none that we know. */
export const loadoutsFor = (tables, type, role) => (WEAPONS_OF_ROLE[role] ? forRole(tables, type, role) : []);

const inYear = (loadouts, year) => loadouts.filter(({ from }) => from <= year);

/**
 * What a type takes for a role in a year: the newest that was there already, else the oldest; one whose weapon DCS did not count aboard
 * comes after any other of the year. Nothing for a role or a type that carries no weapon; null when we have none to give, which has to be
 * said.
 * @returns {Loadout | null}
 */
export function defaultLoadout(tables, type, role, year) {
  if (!WEAPONS_OF_ROLE[role] || tables.loadouts.unarmed.includes(type)) return UNARMED;
  const byAge = [...forRole(tables, type, role, year)].sort((a, b) => a.from - b.from);
  const there = inYear(byAge, year);
  return there.findLast(({ notAboard }) => !notAboard) ?? there.at(-1) ?? byAge[0] ?? null;
}

/**
 * The role, the task and the loadout of a new flight. A role that the type cannot have gives way to its usual one: a pure fighter on a
 * strike goes as a fighter. So does one for which it has no weapon yet in that year, if it has some for its usual one.
 * @param {{ category: string, type: string, role: string | undefined, year: number }} flight  no role: the usual one of the type
 * @returns {{ role: string | null, task: string, loadout: Loadout | null }}
 */
export function assignment(tables, { category, type, role, year, anyYear = false }) {
  const [usualTask] = typeInfo(tables, category, type).tasks,
    usual = { role: roleOf(usualTask), task: usualTask };
  const wanted = { role, task: role === undefined ? null : taskOf(tables, category, type, role) };
  const weapons = (it) => (WEAPONS_OF_ROLE[it.role] ? forRole(tables, type, it.role, year) : []),
    armedNow = (it) => inYear(weapons(it), year).length > 0,
    neverArmed = tables.loadouts.unarmed.includes(type) || (loadoutsOf(tables, type).length > 0 && !weapons(wanted).length);
  const givesWay = WEAPONS_OF_ROLE[role] && !armedNow(wanted) && (neverArmed || (!anyYear && armedNow(usual))),
    chosen = wanted.task === null || givesWay ? usual : wanted;
  return { ...chosen, loadout: defaultLoadout(tables, type, chosen.role, year) };
}

// ---------------------------------------------------------------- any loadout

const catalogues = new WeakMap();

/** The weapons of the table by CLSID: `{ place, name, massKg }`. */
function catalogue({ pylons }) {
  if (!catalogues.has(pylons)) {
    const byClsid = new Map(pylons.weapons.map(([clsid, name, massKg], place) => [clsid, { place, name, massKg }]));
    catalogues.set(pylons, byClsid);
  }
  return catalogues.get(pylons);
}

/** What a weapon is called, and its mass in kg (null: unknown); null for a CLSID that no table has. */
export function weaponInfo(tables, clsid) {
  return catalogue(tables).get(clsid) ?? null;
}

/** The stations of a type and what each one takes: `[{ station, weapons: [CLSID] }]`; null when nobody knows them. */
export function stationsOf(tables, type) {
  const { types, sets, weapons } = tables.pylons;
  if (!Object.hasOwn(types, type)) return null;
  return Object.entries(types[type].stations).map(([station, set]) => ({ station, weapons: sets[set].map((place) => weapons[place][0]) }));
}

/** Is this something that our tables ignore, the weapon or the station? DCS is newer than they are, or has a module that they lack. */
export function isBeyondTables(tables, type, station, clsid) {
  const known = tables.pylons.types[type]?.stations;
  return Boolean(clsid && known) && (known[station] === undefined || !weaponInfo(tables, clsid));
}

/**
 * The first thing that the DCS editor would not have in these weapons: `{ code, params, set }`, `set` being what is needed; or null. What
 * our tables ignore and that is there already is let alone, with whatever was there beside it.
 * @param {Record<string, string>[]} there  what these aircraft carry
 */
function wrongIn(tables, type, pylons, there) {
  const { types, sets } = tables.pylons,
    placeOf = placesIn(tables),
    stays = (station) => there.some((had) => had[station] === pylons[station]),
    isLeft = (station) => isBeyondTables(tables, type, station, pylons[station]) && stays(station);
  const known = Object.hasOwn(types, type) ? types[type] : null;
  if (!known) return Object.keys(pylons).length ? { code: 'STATIONS_UNKNOWN', params: { type } } : null;
  const places = Object.fromEntries(Object.entries(pylons).map(([station, clsid]) => [station, placeOf(clsid)]));
  for (const [station, clsid] of Object.entries(pylons)) {
    if (isLeft(station)) continue;
    const set = known.stations[station];
    if (set === undefined) return { code: 'UNKNOWN_STATION', params: { type, station, stations: Object.keys(known.stations) } };
    if (!sets[set].includes(places[station])) return { code: 'WEAPON_REFUSED', params: { type, station, weapon: clsid } };
  }
  const holds = (station, set) =>
    pylons[station] !== undefined && (set === null ? !isBare(pylons[station]) : sets[set].includes(places[station]));
  // nobody knows what goes with a weapon that nobody knows: beside what was there, it stays
  const isOld = (station, other) => (isLeft(station) && stays(other)) || (isLeft(other) && stays(station));
  const conflict = (station, other, needs, set) => ({ code: 'STATION_CONFLICT', params: { type, station, other, needs }, set });
  for (const [station, set, other, otherSet] of known.excludes ?? [])
    if (holds(station, set) && holds(other, otherSet) && !isOld(station, other)) return conflict(station, other, false, otherSet);
  for (const [station, set, other, otherSet] of known.needs ?? [])
    if (holds(station, set) && !holds(other, otherSet) && !isLeft(station) && !isOld(station, other))
      return conflict(station, other, true, otherSet);
  return null;
}

const placesIn = (tables) => (clsid) => weaponInfo(tables, clsid)?.place;

/**
 * Refuses the weapons that the DCS editor would not put there: STATIONS_UNKNOWN, UNKNOWN_STATION, WEAPON_REFUSED, STATION_CONFLICT.
 * @param {Record<string, string>} pylons  the CLSID by station
 * @param {Record<string, string>[]} [there]  what these aircraft carry already: what our tables ignore of it is no reason to refuse
 */
export function requirePylons(tables, type, pylons, there = []) {
  const wrong = wrongIn(tables, type, pylons, there);
  if (wrong) throw new Refusal(wrong.code, wrong.params);
}

/**
 * What an aircraft carries once some stations were given something else, as the DCS editor takes it: what does not go with them leaves,
 * and what they need elsewhere comes, the same weapon if it can. What our tables ignore stays, unless its own station is given something.
 * @param {Record<string, string>} pylons
 * @param {Record<string, string>} wanted  the CLSID by station; '' takes it off
 * @returns {{ pylons: Record<string, string>, left: string[], come: string[], because: Record<string, string> } | null}
 *   `left`, `come`: the other stations that were emptied and armed; `because`: the station that each of them is for, none when DCS
 *   never has what was there; null when these cannot be together
 */
export function withWeapons(tables, type, pylons, wanted) {
  const { types, sets, weapons } = tables.pylons,
    now = Object.fromEntries(Object.entries({ ...pylons, ...wanted }).filter(([, clsid]) => clsid)),
    left = new Set(),
    come = new Set(),
    because = {},
    isFixed = (station) => Object.hasOwn(wanted, station) || come.has(station) || isBeyondTables(tables, type, station, now[station]);
  const leaves = (station, other) => {
    left.add(station);
    if (other !== undefined) because[station] = other;
    delete now[station];
  };
  // each turn settles a station, and none is settled twice
  for (let turns = 2 * Object.keys(types[type]?.stations ?? {}).length + 1; turns > 0; turns--) {
    const wrong = wrongIn(tables, type, now, [pylons]);
    if (!wrong) return { pylons: now, left: [...left].filter((station) => !now[station]), come: [...come], because };
    const { station, other, needs } = wrong.params;
    if (needs && isFixed(station)) {
      if (isFixed(other)) return null;
      const offered = sets[wrong.set].map((place) => weapons[place][0]),
        name = weaponInfo(tables, now[station])?.name;
      come.add(other);
      because[other] = station;
      const same = offered.includes(now[station]) ? now[station] : offered.find((clsid) => weaponInfo(tables, clsid).name === name);
      now[other] = same ?? offered[0];
    } else if (!isFixed(station)) leaves(station, other);
    else if (other !== undefined && !isFixed(other)) leaves(other, station);
    else return null;
  }
  return null;
}

/**
 * The mass at take-off as the DCS editor counts it, and the highest that the type can have; null when a mass is not known.
 * @param {{ pylons: Record<string, string>, fuelKg: number, gunPct: number }} load
 * @returns {{ massKg: number, maxKg: number } | null}
 */
export function takeOffMass(tables, type, { pylons, fuelKg, gunPct }) {
  const { emptyKg, maxKg, roundsKg } = tables.pylons.types[type] ?? {},
    masses = Object.values(pylons).map((clsid) => weaponInfo(tables, clsid)?.massKg ?? NaN);
  const massKg = masses.reduce((sum, mass) => sum + mass, emptyKg + fuelKg + (roundsKg * gunPct) / 100);
  return Number.isFinite(massKg) ? { massKg, maxKg } : null;
}

/** Refuses more flares and chaff than there is room for: TOO_MANY_DECOYS. */
export function requireDecoys(tables, category, type, { flare, chaff }) {
  const usual = typeInfo(tables, category, type),
    [room, perFlare, perChaff] = tables.pylons.types[type]?.decoys ?? [];
  const fits = room === undefined ? flare <= usual.flare && chaff <= usual.chaff : flare * perFlare + chaff * perChaff <= room;
  if (!fits) throw new Refusal('TOO_MANY_DECOYS', { type, flare, chaff, usual: { flare: usual.flare, chaff: usual.chaff } });
}

/** The fuel for a share of the internal tanks, in kg. */
export function fuelFor(info, share = 1) {
  return Math.round(info.fuelKg * share * 10) / 10;
}

/** The `payload` of a new aircraft, as DCS writes it. */
export function newPayload(tables, category, type, loadout) {
  const info = typeInfo(tables, category, type),
    { pylons, fuelShare } = loadout ?? UNARMED;
  return {
    pylons: Object.fromEntries(Object.entries(pylons).map(([station, CLSID]) => [station, { CLSID }])),
    fuel: fuelFor(info, fuelShare),
    flare: info.flare,
    chaff: info.chaff,
    gun: 100,
  };
}
