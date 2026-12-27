/**
 * « Compose for me »: three sets of flights that work together, with what each side flew in the year of the mission. They only fill the
 * cards: everything can be changed afterwards.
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
 * @returns {{ flights: { type: string, count: number, airfieldId: null, role?: string }[], missing: string[] }}  `missing`: the roles that
 *   this side had no aircraft for that year
 */
export function composed(preset, { side, year }, tables) {
  const known = FLOWN[side], isThere = type => !tooRecent(type, year, tables);
  const isFit = (type, role) => !roleOptions(type, year, tables).find(option => option.role === role).why;
  const can = role => known[role].find(type => isThere(type) && isFit(type, role));
  const helicopters = { type: known.helicopters.find(isThere) ?? known.helicopters[0], count: 4, airfieldId: null };
  const roles = ROLES_OF[preset], found = roles.filter(can);
  const planes = found.map(role => ({ type: can(role), count: 2, airfieldId: null, role }));
  return { flights: [helicopters, ...planes], missing: roles.filter(role => !found.includes(role)) };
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
