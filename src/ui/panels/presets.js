/**
 * « Compose for me »: who comes with the main flight. Three sets, that say what each one does; the aircraft are cast among those that the
 * side flew that year, by the number of the draw. They only fill the cards: everything can be changed afterwards. The aircraft of a flight
 * that is left to the draw come from the same table.
 *
 * @typedef {{ genre: string, side: 'blue' | 'red', year: number, seed: string }} Setting  what the aircraft are cast for
 * @typedef {{ type: string | null, count: number, airfieldId: number | null, role?: string, crew?: 'ai', placed?: number,
 *   cast?: true }} Card  `type` null: left to the draw; `cast`: its aircraft was drawn here, nobody chose it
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
    helicopter: { 'UH-1H': 1990, SA342L: 1990, SA342M: STILL, OH58D: 2017, 'AH-64D_BLK_II': STILL },
  },
  red: {
    strike: { 'FW-190A8': 1945, 'La-7': 1954, 'MiG-15bis': 1965, 'MiG-19P': 1975, 'MiG-21Bis': 1992, 'L-39ZA': 1995, 'Su-25': STILL,
      'Su-25T': STILL },
    cap: { 'Bf-109K-4': 1945, 'FW-190D9': 1945, 'La-7': 1950, 'MiG-15bis': 1965, 'MiG-19P': 1975, 'MiG-21Bis': 1992, 'MiG-29A': STILL,
      'Su-27': STILL, 'MiG-29S': STILL, 'J-11A': STILL },
    sead: { 'Su-25T': STILL, 'JF-17': STILL },
    helicopter: { 'Mi-8MT': STILL, 'Mi-24P': STILL, 'Ka-50': STILL },
  },
};
/** Who escorts is who covers, and who supports the troops is who attacks. */
const LIKE = { escort: 'cap', support: 'strike' };

/** What the main flight does when its aircraft is left to the draw. Helicopters go where there are troops to meet. */
const ROLE_OF = { strike: 'strike', support: 'support', interdiction: 'strike', airDefence: 'sead' };
const WITH_HELICOPTERS = ['support', 'interdiction'];

const ALL = ['strike', 'cap', 'sead'];
/** The roles of those who come, by what the main flight does: nobody does it twice, and somebody is there to be covered or escorted. */
const ROLES_OF = {
  alone: () => [],
  supported: part => ['strike', 'cap'].filter(role => role !== part && !(role === 'cap' && part === 'escort')),
  full: part => [...ALL.filter(role => role !== part), ...(part === 'sead' ? ['escort'] : [])],
};
export const PRESETS = Object.keys(ROLES_OF);

/** The main flight: the first that has players, else the first. An order of before may begin with one of the AI. @param {Card[]} flights */
export const mainOf = flights => flights.find(({ crew }) => crew !== 'ai') ?? flights[0];

/** Who supports the troops has the part of who attacks. */
const partFor = role => (role === 'support' ? 'strike' : role);

/**
 * What the main flight does, among those roles; null when it takes nobody's part. Helicopters that strike are in that case: the planes that
 * strike with them go first, for the guns. Without a role, the generator gives the attack to an aircraft that can do it. One that is left
 * to the draw does what the genre asks, and keeps that part whatever was drawn.
 */
function partOf(card, setting, tables) {
  const { year } = setting;
  if (!card.type || card.cast) return partFor(card.role ?? roleOfGenre(setting, tables));
  const able = roleOptions(card.type, year, tables).filter(({ why }) => !why || why.code === 'NOT_YET').map(({ role }) => role);
  const chosen = flightRole(card, year, tables) ?? (able.includes('strike') ? 'strike' : able[0]);
  const role = partFor(chosen);
  return !role || (role === 'strike' && tables.aircraft.types[card.type].helicopter) ? null : role;
}

const canFly = (type, role, year, tables) => !tooRecent(type, year, tables)
  && !roleOptions(type, year, tables).find(option => option.role === role).why;

/** Those of a line of the table that can have a role that year. */
const ableIn = (line, role, year, tables) => Object.entries(line)
  .filter(([type, last]) => year <= last && canFly(type, role, year, tables)).map(([type]) => type);

/** The planes that a side has for a role that year. */
export const castFor = (role, { side, year }, tables) => ableIn(FLOWN[side][LIKE[role] ?? role], role, year, tables);

/** The role of the genre, or the attack as long as that side has nothing for it. */
function roleOfGenre(setting, tables) {
  const role = ROLE_OF[setting.genre];
  return castFor(role, setting, tables).length ? role : 'strike';
}

/** What can fly for the genre when nobody chose: the planes, and the helicopters where they have their place. */
export function castForGenre(setting, tables) {
  const { genre, side, year } = setting, role = roleOfGenre(setting, tables);
  const helicopters = WITH_HELICOPTERS.includes(genre) ? ableIn(FLOWN[side].helicopter, role, year, tables) : [];
  return { role, kinds: [castFor(role, setting, tables), helicopters].filter(list => list.length) };
}

/** Planes or helicopters first, then the model: there are fewer helicopters in the table. */
function drawnFor({ role }, setting, tables) {
  const { genre, side, seed } = setting, able = role ? castFor(role, setting, tables) : [];
  if (able.length) return { type: pick(createRandom(seed, 'cast', side, role), able) };
  const random = createRandom(seed, 'main', side, genre), all = castForGenre(setting, tables);
  return { type: pick(random, pick(random, all.kinds)), role: all.role };
}

/** The cards once the draw has chosen what was left to it: the same order and the same number give the same aircraft. */
export const withAircraft = (flights, setting, tables) => flights.map(card => (card.type ? card
  : { ...card, ...drawnFor(card, setting, tables), cast: true }));

/** A main flight that was drawn stays as long as it suits the genre, the side and the year; else it is left to the draw again. */
function mainFor(card, setting, tables) {
  if (!card.cast) return card;
  const { type, role: was, cast, ...rest } = card, { role, kinds } = castForGenre(setting, tables);
  if (!kinds.flat().includes(type)) return { ...rest, type: null };
  return was === role ? card : { ...card, role };
}

// ---- somebody has to attack

const ATTACKS = ['strike', 'support', 'sead'];
const canAttack = (type, year, tables) => roleOptions(type, year, tables).some(({ role, why }) => !why && ATTACKS.includes(role));

function attacks(card, year, tables) {
  const role = card.type ? flightRole(card, year, tables) : card.role;
  return role ? ATTACKS.includes(role) : !card.type || canAttack(card.type, year, tables);
}

/** Is the aircraft of the main flight one that attacks nothing, with nobody else to do it? @param {Card[]} flights */
export const lacksAttack = ([main, ...others], year, tables) => Boolean(main.type) && !canAttack(main.type, year, tables)
  && !others.some(card => attacks(card, year, tables));

const cardOf = (type, role) => ({ type, count: 2, airfieldId: null, role, crew: 'ai', cast: true });

/** One flight more, of the AI, for the attack. @returns {Card} */
export const attackFlight = (setting, tables) => cardOf(pick(createRandom(setting.seed, 'cast', setting.side, 'strike'),
  castFor('strike', setting, tables)), 'strike');

/**
 * @param {'alone' | 'supported' | 'full'} preset
 * @param {Setting} setting
 * @param {Card[]} flights  the cards that are there: the main one stays, as it is
 * @param {Object} tables
 * @returns {{ flights: Card[], missing: { role: string, from: number }[] }}
 *   `missing`: the roles that this side had no aircraft for that year, and the year when one comes
 */
export function composed(preset, setting, flights, tables) {
  const { side, seed } = setting, cards = [], missing = [];
  for (const role of ROLES_OF[preset](partOf(mainOf(flights), setting, tables))) {
    const all = castFor(role, setting, tables), others = all.filter(type => !cards.some(card => card.type === type));
    if (!all.length) missing.push({ role, from: firstYear(role, setting, tables) });
    else cards.push(cardOf(pick(createRandom(seed, 'cast', side, role), others.length ? others : all), role));
  }
  return { flights: [mainOf(flights), ...cards], missing };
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
  if (!type) return {};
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
  if (flights[0] !== mainOf(flights)) return null;
  const others = list => list.slice(1).map(said).join('|');
  return [preset, ...PRESETS].find(name => name && others(composed(name, setting, flights, tables).flights) === others(flights)) ?? null;
}

/**
 * The cards once the genre, the side, the year, the number of the draw or the main flight has changed: those of a set are those of the
 * same set, now; what somebody made stays. An aircraft that was chosen by hand stays too, as long as its side does, and it can do it that
 * year.
 * @param {{ flights: Card[], preset?: string, setting: Setting }} before
 * @param {{ flights: Card[], setting: Setting }} after  the cards of before, but for the main one
 */
export function flightsFor(before, after, tables) {
  const preset = presetOf(before, before.setting, tables), { setting } = after, main = mainFor(after.flights[0], setting, tables);
  const flights = main === after.flights[0] ? after.flights : after.flights.with(0, main);
  if (!preset) return flights;
  const isSameSide = before.setting.side === setting.side;
  const stays = (card, role) => card && isSameSide && !card.cast && canFly(card.type, role, setting.year, tables);
  return composed(preset, setting, flights, tables).flights.map((card, i) => {
    const old = i > 0 && flights.slice(1).find(({ role }) => role === card.role);
    return old && (old.type === card.type || stays(old, card.role)) ? old : card;
  });
}
