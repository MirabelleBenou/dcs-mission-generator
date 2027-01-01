/**
 * What a flight does in a mission of several, and whether its type can do it in that year. The generator reads the role from the order;
 * without one, it gives the one that suits the type best.
 *
 * @typedef {'strike' | 'support' | 'sead' | 'cap' | 'escort'} FlightRole  a team of a mission of transport has one more: `CARRIES`
 * @typedef {{ role: FlightRole, why: { code: 'NO_TASK' | 'NO_WEAPON' | 'NOT_YET', params: { year?: number } } | null }} RoleOption  `why`:
 *   what keeps the type from it, or null when it can: DCS has no such task for it, nothing to arm it with, or not before that year
 */
import { loadoutsOf } from './loadouts.js';
import { taskOf } from './tasks.js';
import { takesSquad } from './transport.js';

/** The role of the core that each one goes by, and the loadouts that will do. */
const KNOWN_AS = {
  strike: { role: 'strike', armedFor: ['strike', 'cas'] },
  support: { role: 'cas', armedFor: ['cas', 'strike'] },
  sead: { role: 'sead', armedFor: ['sead'] },
  cap: { role: 'cap', armedFor: ['cap'] },
  escort: { role: 'escort', armedFor: ['cap'] },
};
export const FLIGHT_ROLES = Object.keys(KNOWN_AS);
/** The role of whoever takes men somewhere: it only makes sense in a mission of transport, and it is the cabin that decides. */
export const CARRIES = 'transport';
/** Every role that a flight of a team may have, in the kind of mission or in another one. */
export const TEAM_ROLES = [...FLIGHT_ROLES, CARRIES];

/** @param {string} type @param {number} year @param {Object} tables @returns {RoleOption[]} every role, those it cannot have too */
export const roleOptions = (type, year, tables) => FLIGHT_ROLES.map(role => ({ role, why: whyNot(KNOWN_AS[role], type, year, tables) }));

function whyNot({ role, armedFor }, type, year, tables) {
  const known = loadoutsOf(tables, type), fit = known.filter(({ roles }) => roles.some(name => armedFor.includes(name)));
  if (!taskOf(tables, tables.aircraft.types[type].helicopter ? 'helicopter' : 'plane', type, role)) return { code: 'NO_TASK', params: {} };
  if (tables.loadouts.unarmed.includes(type)) return { code: 'NO_WEAPON', params: {} };
  if (!known.length) return null;                             // its loadouts are not in our tables: the user knows better
  if (!fit.length) return { code: 'NO_WEAPON', params: {} };
  const first = Math.min(...fit.map(({ from }) => from));
  return first > year ? { code: 'NOT_YET', params: { year: first } } : null;
}

/**
 * The roles that a type may have in a kind of mission: in a transport, a helicopter has one more, that its cabin decides.
 * @returns {RoleOption[]}
 */
export function roleOptionsIn(genre, type, year, tables) {
  const options = roleOptions(type, year, tables);
  if (genre !== 'transport' || !tables.aircraft.types[type]?.helicopter) return options;
  return [{ role: CARRIES, why: takesSquad(tables, type) ? null : { code: 'NO_ROOM', params: {} } }, ...options];
}

/** DCS keeps the type from that role: it has no such task for it, or nothing to arm it with. The year only advises. */
export const isShut = why => Boolean(why) && why.code !== 'NOT_YET';

/** Can the author give this role to that type, in any year? */
export const mayHave = (type, role, year, tables) => roleOptions(type, year, tables).some(option => option.role === role
  && !isShut(option.why));

/** The role that was chosen for a flight, as long as DCS lets its type have it; null leaves it to the generator. */
export const flightRole = ({ type, role }, year, tables) => (role && mayHave(type, role, year, tables) ? role : null);

/**
 * The first year of this very model: the one year that the lists, the cards and the checks tell of an aircraft. Radar aircraft, tankers and
 * rescue helicopters that our table of service years does not have take it from what else we know of them; undefined when nobody knows.
 * @param {Object} tables
 * @param {string} type
 * @returns {number | undefined}
 */
export function modelYear({ serviceYears, airSupport, ships }, type) {
  const own = (table) => (table && Object.hasOwn(table, type) ? table[type] : null);
  return own(serviceYears?.aircraft)?.[1] ?? own(airSupport?.posts)?.years?.[0] ?? own(ships?.rescue) ?? undefined;
}

/** The first year of this very model, when it comes after the year of the mission; or null. */
export function tooRecent(type, year, { serviceYears }) {
  const [, model] = serviceYears.aircraft[type] ?? [];
  return model > year ? model : null;
}
