/**
 * « Compose for me »: who comes with the flight of the user. Three sets, that say what each one does; the aircraft are cast among those
 * that the side flew that year, by the number of the draw. They only fill the cards: everything can be changed afterwards.
 *
 * @typedef {{ side: 'blue' | 'red' | null, year: number, seed: string }} Setting  what the aircraft are cast for
 * @typedef {{ type: string | null, count: number, airfieldId: number | null, role?: string, crew?: 'ai', placed?: number,
 *   cast?: true }} Card  `cast`: its aircraft was drawn here, nobody chose it
 */
import { flightRole, roleOptions, tooRecent } from '../../core/roles.js';
import { createRandom, pick } from '../../engine/random.js';

const STILL = Infinity;
/**
 * What each side takes for each role, and the last year when it is what one expects to see there. The first year is not here: it is that of
 * the aircraft and of its weapons, in the tables. To add one, a line is enough.
 */
const FLOWN = {
  blue: {
    strike: { 'P-47D-30': 1950, MosquitoFBMkVI: 1950, 'F4U-1D': 1953, 'F-86F Sabre': 1965, 'F-100D': 1972, 'F-4E-45MC': 1992,
      'F-5E-3': 1992, 'A-10A': 1995, 'Mirage-F1EE': 1998, 'M-2000C': STILL, 'FA-18C_hornet': STILL, 'F-15ESE': STILL, 'F-16C_50': STILL,
      AV8BNA: STILL, 'A-10C': STILL },
    cap: { 'P-51D': 1953, SpitfireLFMkIX: 1950, 'F-86F Sabre': 1965, 'F-100D': 1970, 'F-4E-45MC': 1990, 'F-5E-3': 1990, 'Mirage-F1CE': 1998,
      'F-14A-135-GR': 1995, 'F-15C': STILL, 'M-2000C': STILL, 'FA-18C_hornet': STILL, 'F-16C_50': STILL },
    sead: { 'F-100D': 1972, 'F-4E-45MC': 1993, 'FA-18C_hornet': STILL, 'F-16C_50': STILL },
  },
  red: {
    strike: { 'FW-190A8': 1945, 'La-7': 1954, 'MiG-15bis': 1965, 'MiG-19P': 1975, 'MiG-21Bis': 1992, 'L-39ZA': 1995, 'Su-25': STILL,
      'Su-25T': STILL },
    cap: { 'Bf-109K-4': 1945, 'FW-190D9': 1945, 'La-7': 1950, 'MiG-15bis': 1965, 'MiG-19P': 1975, 'MiG-21Bis': 1992, 'MiG-29A': STILL,
      'Su-27': STILL, 'MiG-29S': STILL, 'J-11A': STILL },
    sead: { 'Su-25T': STILL, 'JF-17': STILL },
  },
};
/** Who escorts is who covers. */
const flownFor = (side, role) => FLOWN[side][role === 'escort' ? 'cap' : role];

const ALL = ['strike', 'cap', 'sead'];
/** The roles of those who come, by what the user does himself: nobody does it twice, and somebody is there to be covered or escorted. */
const ROLES_OF = {
  alone: () => [],
  supported: part => ['strike', 'cap'].filter(role => role !== part && !(role === 'cap' && part === 'escort')),
  full: part => [...ALL.filter(role => role !== part), ...(part === 'sead' ? ['escort'] : [])],
};
export const PRESETS = Object.keys(ROLES_OF);

/** The flight of the user: the first that has pilots. An order of before may begin with one of the AI. @param {Card[]} flights */
export const yoursOf = flights => flights.find(({ crew }) => crew !== 'ai') ?? flights[0];

/**
 * What the user does, among those roles; null when it takes nobody's part. Helicopters that strike are in that case: the planes that
 * strike with them go first, for the guns. Without a role, the generator gives the attack to an aircraft that can do it.
 */
function partOf(card, year, tables) {
  if (!card.type) return null;
  const able = roleOptions(card.type, year, tables).filter(({ why }) => !why || why.code === 'NOT_YET').map(({ role }) => role);
  const chosen = flightRole(card, year, tables) ?? (able.includes('strike') ? 'strike' : able[0]);
  const role = chosen === 'support' ? 'strike' : chosen;
  return !role || (role === 'strike' && tables.aircraft.types[card.type].helicopter) ? null : role;
}

/** The roles of a set, for this flight. @param {string} preset @param {Card[]} flights @param {number} year */
export const rolesWith = (preset, flights, year, tables) => ROLES_OF[preset](partOf(yoursOf(flights), year, tables));

const canFly = (type, role, year, tables) => !tooRecent(type, year, tables)
  && !roleOptions(type, year, tables).find(option => option.role === role).why;

/** Those that a side has for a role that year. */
export const castFor = (role, { side, year }, tables) => Object.entries(flownFor(side, role))
  .filter(([type, last]) => year <= last && canFly(type, role, year, tables)).map(([type]) => type);

/**
 * @param {'alone' | 'supported' | 'full'} preset
 * @param {Setting} setting
 * @param {Card[]} flights  the cards that are there: that of the user stays, as it is
 * @param {Object} tables
 * @returns {{ flights: Card[], missing: { role: string, from: number }[] }}
 *   `missing`: the roles that this side had no aircraft for that year, and the year when one comes
 */
export function composed(preset, setting, flights, tables) {
  const { side, year, seed } = setting, cards = [], missing = [];
  for (const role of rolesWith(preset, flights, year, tables)) {
    const all = castFor(role, setting, tables), others = all.filter(type => !cards.some(card => card.type === type));
    if (!all.length) missing.push({ role, from: firstYear(role, setting, tables) });
    else cards.push({ type: pick(createRandom(seed, 'cast', side, role), others.length ? others : all), count: 2, airfieldId: null, role,
      crew: 'ai', cast: true });
  }
  return { flights: [yoursOf(flights), ...cards], missing };
}

/** Each role has one today. */
const firstYear = (role, setting, tables) => (castFor(role, setting, tables).length ? setting.year
  : firstYear(role, { ...setting, year: setting.year + 1 }, tables));

const isRotor = (type, tables) => Boolean(tables.aircraft.types[type]?.helicopter);

/**
 * Who flies a card that gets another type: planes that come with the helicopters of pilots are for the AI, and helicopters that come with
 * their planes too. One that was already so keeps whoever was chosen.
 */
export function crewFor(flights, index, type, tables) {
  const isOther = flight => isRotor(flight.type, tables) !== isRotor(type, tables);
  const withPilots = flights.some((flight, i) => i !== index && flight.crew !== 'ai' && isOther(flight));
  return isOther(flights[index]) && withPilots ? { crew: 'ai' } : {};
}

const said = ({ count, airfieldId, role, crew }) => [count, airfieldId ?? null, role ?? null, crew ?? null].join();

/**
 * The set that the cards still are, or null: the same roles, whatever the aircraft. Where a side lacks one, two sets can be the same:
 * `preset`, the one that was touched last, comes first.
 */
export function presetOf({ flights, preset }, setting, tables) {
  if (flights[0] !== yoursOf(flights)) return null;
  if (!isSettled(setting)) return flights.length === 1 ? 'alone' : null;
  const others = list => list.slice(1).map(said).join('|');
  return [preset, ...PRESETS].find(name => name && others(composed(name, setting, flights, tables).flights) === others(flights)) ?? null;
}

/** Are the side and the year known? Nobody can be cast before. @param {Setting} setting */
export const isSettled = ({ side, year }) => Boolean(side) && Number.isFinite(year);

/**
 * The cards once the side, the year, the number of the draw or the flight of the user has changed: those of a set are those of the same
 * set, now; what somebody made stays. An aircraft that was chosen by hand stays too, as long as its side does, and it can do it that year.
 * @param {{ flights: Card[], preset?: string, setting: Setting }} before
 * @param {{ flights: Card[], setting: Setting }} after  the cards of before, but for that of the user
 */
export function flightsFor(before, after, tables) {
  const preset = presetOf(before, before.setting, tables), { flights, setting } = after;
  if (!preset || !isSettled(setting)) return flights;
  const isSameSide = before.setting.side === setting.side;
  const stays = (card, role) => card && isSameSide && !card.cast && canFly(card.type, role, setting.year, tables);
  return composed(preset, setting, flights, tables).flights.map((card, i) => {
    const old = i > 0 && flights.slice(1).find(({ role }) => role === card.role);
    return old && (old.type === card.type || stays(old, card.role)) ? old : card;
  });
}
