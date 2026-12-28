/**
 * « Compose for me »: three sets of flights that work together, with what each side flew in the year of the mission. They only fill the
 * cards: everything can be changed afterwards. The pilots are in the helicopters, and the AI flies the planes that go with them.
 */
import { roleOptions, tooRecent } from '../../core/roles.js';

/** What each side takes, the best first: the first type that existed that year, and could do it, goes. */
const FLOWN = {
  blue: {
    cap: ['M-2000C', 'Mirage-F1CE', 'F-4E-45MC', 'F-86F Sabre'],
    strike: ['A-10C', 'F-4E-45MC', 'F-5E-3', 'F-100D', 'F-86F Sabre'],
    sead: ['F-16C_50', 'F-4E-45MC', 'F-100D'],
    helicopters: ['Mi-24P', 'UH-1H'],
  },
  red: {
    cap: ['MiG-29S', 'MiG-21Bis', 'MiG-19P', 'MiG-15bis'],
    strike: ['Su-25', 'MiG-21Bis', 'MiG-19P', 'MiG-15bis'],
    sead: ['Su-25T'],
    helicopters: ['Mi-24P', 'Mi-8MT'],
  },
};
/** The roles of the planes that go with the helicopters. */
const ROLES_OF = { alone: [], supported: ['strike', 'cap'], full: ['strike', 'cap', 'sead'] };
export const PRESETS = Object.keys(ROLES_OF);

/**
 * @param {'alone' | 'supported' | 'full'} preset
 * @param {{ side: 'blue' | 'red', year: number }} mission
 * @param {Object} tables
 * @returns {{ flights: { type: string, count: number, airfieldId: null, role?: string, crew?: 'ai' }[],
 *   missing: { role: string, from: number }[] }}
 *   `missing`: the roles that this side had no aircraft for that year, and the year when one comes
 */
export function composed(preset, { side, year }, tables) {
  const known = FLOWN[side], isThere = (type, when = year) => !tooRecent(type, when, tables);
  const isFit = (type, role, when) => !roleOptions(type, when, tables).find(option => option.role === role).why;
  const can = (role, when = year) => known[role].find(type => isThere(type, when) && isFit(type, role, when));
  const firstYear = (role, when = year) => (can(role, when) ? when : firstYear(role, when + 1));   // each role has one today
  const helicopters = { type: known.helicopters.find(type => isThere(type)) ?? known.helicopters[0], count: 4, airfieldId: null };
  const roles = ROLES_OF[preset], found = roles.filter(role => can(role));
  const planes = found.map(role => ({ type: can(role), count: 2, airfieldId: null, role, crew: 'ai' }));
  const missing = roles.filter(role => !can(role)).map(role => ({ role, from: firstYear(role) }));
  return { flights: [helicopters, ...planes], missing };
}

/**
 * Who flies a card that gets another type: the planes that go with helicopters are for the AI, since the pilots are in these. One that was
 * already a plane keeps whoever was chosen.
 */
export function crewFor(flights, index, type, tables) {
  const isRotor = name => Boolean(tables.aircraft.types[name]?.helicopter);
  const isTheirs = isRotor(flights[index].type) && !isRotor(type) && flights.some((flight, i) => i !== index && isRotor(flight.type));
  return isTheirs ? { crew: 'ai' } : {};
}

const said = ({ type, count, airfieldId, role, crew }) => [type, count, airfieldId ?? null, role ?? null, crew ?? null].join();
const isSame = (some, others) => some.length === others.length && some.every((flight, i) => said(flight) === said(others[i]));

/**
 * The preset that the cards still are, to the letter, or null. Where a side lacks an aircraft, two presets can be the same: `preset`, the
 * one that was touched last, comes first.
 */
export const presetOf = ({ flights, preset }, mission, tables) =>
  [preset, ...PRESETS].find(name => name && isSame(flights, composed(name, mission, tables).flights)) ?? null;

/** The cards for another side or another year: those of a preset change with it, those that somebody made stay. */
export function flightsFor(order, before, after, tables) {
  const preset = presetOf(order, before, tables);
  return preset ? composed(preset, after, tables).flights : order.flights;
}
