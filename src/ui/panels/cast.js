/**
 * Who flies what the AI is asked for, and what nobody chose: the aircraft are cast among those that the side flew that year, by the number
 * of the draw. They only fill the cards: everything can be changed afterwards.
 *
 * @typedef {import('./cards.js').Card} Card
 * @typedef {{ genre: string, side: 'blue' | 'red', year: number, seed: string }} Setting  what the aircraft are cast for
 */
import { CARRIES, flightRole, mayHave, roleOptions, roleOptionsIn, tooRecent } from '../../core/roles.js';
import { takesSquad } from '../../core/transport.js';
import { createRandom, pick } from '../../engine/random.js';
import { SUPPORTS, isPiloted, isSupport, onlyThose, supportOf } from './cards.js';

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
    lift: { 'UH-1H': STILL, 'CH-47Fbl1': STILL },
  },
  red: {
    strike: { 'FW-190A8': 1945, 'La-7': 1954, 'MiG-15bis': 1965, 'MiG-19P': 1975, 'MiG-21Bis': 1992, 'L-39ZA': 1995, 'Su-25': STILL,
      'Su-25T': STILL },
    cap: { 'Bf-109K-4': 1945, 'FW-190D9': 1945, 'La-7': 1950, 'MiG-15bis': 1965, 'MiG-19P': 1975, 'MiG-21Bis': 1992, 'MiG-29A': STILL,
      'Su-27': STILL, 'MiG-29S': STILL, 'J-11A': STILL },
    sead: { 'Su-25T': STILL, 'JF-17': STILL },
    helicopter: { 'Mi-8MT': STILL, 'Mi-24P': STILL, 'Ka-50': STILL },
    lift: { 'Mi-8MT': STILL, 'Mi-24P': STILL },
  },
};
/** Is it one of those that this side is expected to fly, whatever the year? */
export const isOfSide = (type, side) => Object.values(FLOWN[side] ?? {}).some(line => type in line);
/** Who escorts is who covers, who supports the troops is who attacks, and men are taken by what lifts them. */
const LIKE = { escort: 'cap', support: 'strike', [CARRIES]: 'lift' };

/** What a flight does when nobody said it. Helicopters go where there are troops to meet. */
const ROLE_OF = { strike: 'strike', support: 'support', interdiction: 'strike', airDefence: 'sead', transport: CARRIES };
const WITH_HELICOPTERS = ['support', 'interdiction'];
const ATTACKS = ['strike', 'support', 'sead'];

const isRotor = (type, tables) => Boolean(tables.aircraft.types[type]?.helicopter);

/** Has a squad room in it? */
export const takesMen = (type, tables) => isRotor(type, tables) && takesSquad(tables, type);

/** The role that was chosen for a flight, as long as its aircraft can have it in this kind of mission. */
export const chosenRole = (card, { genre, year }, tables) => (card.role === CARRIES
  ? (genre === 'transport' && takesMen(card.type, tables) ? CARRIES : null) : flightRole(card, year, tables));

/** Can it be told so, in any year? */
const mayDo = (type, role, year, tables) => (role === CARRIES ? takesMen(type, tables) : mayHave(type, role, year, tables));

/** Can this aircraft do that, in that year? */
export const canFly = (type, role, year, tables) => !tooRecent(type, year, tables) && (role === CARRIES ? takesMen(type, tables)
  : !roleOptions(type, year, tables).find(option => option.role === role).why);

/** Those of a line of the table that can have a role that year. */
const ableIn = (line, role, year, tables) => Object.entries(line)
  .filter(([type, last]) => year <= last && canFly(type, role, year, tables)).map(([type]) => type);

/** The planes that a side has for a role that year. */
export const castFor = (role, { side, year }, tables) => ableIn(FLOWN[side][LIKE[role] ?? role], role, year, tables);

/** The first year from which a side has a plane for a role: each role has one today. */
export const firstYear = (role, setting, tables) => (castFor(role, setting, tables).length ? setting.year
  : firstYear(role, { ...setting, year: setting.year + 1 }, tables));

// ---- what a flight does

/** The role of the kind of mission, or the attack as long as that side has nothing for it. */
function roleOfGenre(setting, tables) {
  const role = ROLE_OF[setting.genre];
  return castFor(role, setting, tables).length ? role : 'strike';
}

/**
 * What a flight does: what was chosen, as long as its aircraft can; else what the kind of mission asks, or what comes closest to it. Null
 * for an aircraft that can do nothing of all this.
 */
export function roleFor(card, setting, tables) {
  if (!card.type) return card.role ?? roleOfGenre(setting, tables);
  const chosen = chosenRole(card, setting, tables), options = roleOptionsIn(setting.genre, card.type, setting.year, tables);
  if (chosen) return chosen;
  const today = options.filter(({ why }) => !why), later = options.filter(({ why }) => why?.code === 'NOT_YET');
  const able = (today.length ? today : later).map(({ role }) => role), genre = ROLE_OF[setting.genre];
  // helicopters are there for those on the ground, whatever else they carry
  const wanted = isRotor(card.type, tables) && genre === 'sead' ? 'strike' : genre;
  // beside men who are taken somewhere, one helps them rather than look for something to strike
  const others = genre === CARRIES ? ['support', 'strike'] : ['strike', 'support'];
  return [wanted, ...others].find(role => able.includes(role)) ?? able[0] ?? null;
}

/**
 * What the AI can do for a flight: who goes for the ground wants the sky, the radars and the company of fighters; who hunts radars wants
 * the sky; who holds the sky or goes with others has nobody above him, and nobody goes beside helicopters at the speed of a fighter.
 */
const HELPS = { strike: SUPPORTS, support: SUPPORTS, [CARRIES]: SUPPORTS, sead: ['cap'], cap: ['sead'], escort: [] };

/** @returns {('cap' | 'sead' | 'escort')[]} what makes sense for a flight */
export const supportsFor = (card, setting, tables) => (HELPS[roleFor(card, setting, tables)] ?? SUPPORTS)
  .filter(role => role !== 'escort' || !isRotor(card.type, tables));

/**
 * Is nobody there to attack, once somebody flies, or to take the men in a mission of transport? Who hunts radars for another one does not go
 * for the objective.
 */
export const lacksAttack = (flights, setting, tables) => flights.length > 0 && !flights.some(card => !isSupport(card)
  && (setting.genre === 'transport' ? [CARRIES] : ATTACKS).includes(roleFor(card, setting, tables)));

// ---- in what

/** What can fly for the kind of mission when nobody chose: the planes, and the helicopters where they have their place. */
export function castForGenre(setting, tables) {
  const { genre, side, year } = setting, role = roleOfGenre(setting, tables);
  const helicopters = WITH_HELICOPTERS.includes(genre) ? ableIn(FLOWN[side].helicopter, role, year, tables) : [];
  return { role, kinds: [castFor(role, setting, tables), helicopters].filter(list => list.length) };
}

/** What a card may be drawn in, by kinds: planes and helicopters. Nothing but a plane keeps the pace of an escort. */
function kindsFor({ role }, isEscorted, setting, tables) {
  const able = role ? castFor(role, setting, tables) : [];
  if (able.length) return [able];
  const { kinds } = castForGenre(setting, tables);
  return isEscorted ? kinds.slice(0, 1) : kinds;
}

/** Planes or helicopters first, then the model: there are fewer helicopters in the table. */
function drawnFor(card, isEscorted, setting, tables) {
  const { genre, side, seed } = setting, { role } = card, kinds = kindsFor(card, isEscorted, setting, tables);
  if (role && castFor(role, setting, tables).length) return pick(createRandom(seed, 'cast', side, role), kinds[0]);
  const random = createRandom(seed, 'main', side, genre);
  return pick(random, pick(random, kinds));
}

/**
 * An aircraft of a sort, when somebody says « helicopters » and no model: one that the side flew that year. Null when it had none.
 * @param {'helicopter' | 'plane'} sort @param {string | undefined} role @param {Setting} setting
 */
export function castOfSort(sort, role, setting, tables) {
  const { side, year, seed } = setting, wanted = role ?? roleOfGenre(setting, tables);
  const able = one => (sort === 'helicopter' ? ableIn(FLOWN[side].helicopter, one, year, tables) : castFor(one, setting, tables));
  // no helicopter hunts radars: it goes for what is on the ground
  const list = [wanted, 'strike'].map(able).find(some => some.length);
  return list ? pick(createRandom(seed, 'cast', side, sort), list) : null;
}

const isEscortedIn = flights => (_, i) => supportOf(flights, i, 'escort') >= 0;

/** The cards once the draw has chosen what was left to it: the same order and the same number give the same aircraft. */
export const withAircraft = (flights, setting, tables) => flights.map((card, i) => (card.type ? card
  : { ...card, type: drawnFor(card, isEscortedIn(flights)(card, i), setting, tables), cast: true }));

/**
 * One flight of the AI. Two that serve the same flight are not of the same model when the side has another one.
 * @param {string} role
 * @param {{ setting: Setting, tables: Object, taken?: string[] }} context  `taken`: what the others of the same flight fly
 * @returns {Card | null}  null when that side has nothing for it that year
 */
export function aiFlight(role, { setting, tables, taken = [] }) {
  const all = castFor(role, setting, tables), others = all.filter(type => !taken.includes(type));
  if (!all.length) return null;
  const type = pick(createRandom(setting.seed, 'cast', setting.side, role), others.length ? others : all);
  return { type, count: 2, airfieldId: null, role, crew: 'ai', cast: true };
}

/** The list with one more flight of the AI, that serves the one at a place, or nobody. */
export function withAi(flights, role, { setting, tables, index }) {
  const link = index === undefined ? {} : { for: index };
  const taken = flights.filter(card => index !== undefined && card.for === index).map(({ type }) => type);
  const card = aiFlight(role, { setting, tables, taken });
  return card ? [...flights, { ...card, ...link }] : flights;
}

// ---- when the order changes

/** An aircraft that was drawn stays as long as it suits the kind of mission, the side and the year; else it is left to the draw again. */
function pilotedNow(card, isEscorted, setting, tables) {
  if (!card.cast) return card;
  const { cast, ...rest } = card;
  return kindsFor(card, isEscorted, setting, tables).flat().includes(card.type) ? card : { ...rest, type: null };
}

/**
 * The cards once the kind of mission, the side, the year, the number of the draw or one of the flights has changed. Those of players stay,
 * with what was chosen for them. What the AI flies is cast again, but for an aircraft that somebody chose, as long as its side does, and it
 * can do it that year. Whoever makes no sense any more goes, and whoever that side has nothing for.
 * @param {{ flights: Card[], setting: Setting }} before
 * @param {{ flights: Card[], setting: Setting }} after  the same cards, at the same places
 * @returns {Card[]}
 */
export function recast(before, after, tables) {
  const { setting, flights } = after, isSameSide = before.setting.side === setting.side;
  const makesSense = ({ flights: list, setting: its }, card) => supportsFor(list[card.for], its, tables).includes(card.role);
  // one that already made none, in the order of an older version, is the business of the user
  const isLost = card => isSupport(card) && makesSense(before, card) && !makesSense(after, card);
  // who takes men has nobody to take in another kind of mission
  const isOutOfPlace = ({ role }) => role === CARRIES && setting.genre !== 'transport';
  const left = onlyThose(flights, card => isPiloted(card)
    || (castFor(card.role, setting, tables).length > 0 && !isLost(card) && !isOutOfPlace(card)));
  // the same draw casts the same aircraft: what it had chosen stays with it
  const isSameCast = ['side', 'year', 'seed'].every(name => before.setting[name] === setting[name]);
  // one that the author chose stays whatever the year: DCS alone says no
  const stays = card => card.type && (card.cast ? isSameCast && canFly(card.type, card.role, setting.year, tables)
    : isSameSide && mayDo(card.type, card.role, setting.year, tables));
  const next = left.map((card, i) => (isPiloted(card) ? pilotedNow(card, isEscortedIn(left)(card, i), setting, tables) : card));
  left.forEach((card, i) => {
    if (isPiloted(card) || stays(card)) return;
    const isBeside = (other, j) => j !== i && isSupport(card) && other.for === card.for && (j < i || stays(other));
    const taken = next.filter((_, j) => isBeside(left[j], j)).map(({ type }) => type);
    next[i] = { ...card, type: aiFlight(card.role, { setting, tables, taken }).type, cast: true };
  });
  return next;
}
