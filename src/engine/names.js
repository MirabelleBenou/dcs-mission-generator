/** Names: a title for the mission, and plain codes for its sites. */

import { pick } from './random.js';

/** [French, English], all masculine in French so that any pair agrees. */
const NOUNS = [
  ['VENT', 'WIND'], ['ORAGE', 'STORM'], ['GRANIT', 'GRANITE'], ['FAUCON', 'FALCON'], ['CÈDRE', 'CEDAR'], ['SABLE', 'SAND'],
  ['ACIER', 'STEEL'], ['LYNX', 'LYNX'], ['TONNERRE', 'THUNDER'], ['SCORPION', 'SCORPION'], ['BASALTE', 'BASALT'], ['CHACAL', 'JACKAL'],
];
const ADJECTIVES = [
  ['ROUGE', 'RED'], ['GRIS', 'GREY'], ['NOIR', 'BLACK'], ['SEC', 'DRY'], ['DORÉ', 'GOLDEN'], ['BLANC', 'WHITE'],
  ['LOINTAIN', 'DISTANT'], ['SILENCIEUX', 'SILENT'], ['DU SOIR', 'EVENING'], ['DU MATIN', 'MORNING'],
];
/** The moment of the day, from that hour on: a title that names one names that of the mission. */
const MOMENTS = [[22, ['DE NUIT', 'NIGHT']], [17, ['DU SOIR', 'EVENING']], [11, ['DE PLEIN JOUR', 'DAYLIGHT']],
  [4, ['DU MATIN', 'MORNING']], [0, ['DE NUIT', 'NIGHT']]];
const momentOf = (startS) => MOMENTS.find(([from]) => startS >= from * 3600)[1];
const isMoment = ([french]) => MOMENTS.some(([, [name]]) => name === french);

/** Two words that are the same mission in both languages. @param {() => number} random @param {number} startS  when the mission starts */
export function missionName(random, startS) {
  const noun = pick(random, NOUNS);
  const drawn = pick(random, ADJECTIVES), adjective = isMoment(drawn) ? momentOf(startS) : drawn;
  return { fr: `${noun[0]} ${adjective[0]}`, en: `${adjective[1]} ${noun[1]}` };
}

/** What a site is, in two or three letters: the same in every language, and it gives nothing away in the game. */
const CODES = {
  objective: 'OBJ', second: 'OBJ', decoy: 'OBJ', close: 'GRD', patrol: 'PTL', convoy: 'CVY', friendly: 'FRD', fighters: 'FTR',
  flight: 'FLT', farp: 'FARP', pickup: 'TRP', late: 'PTL', awacs: 'AEW', tanker: 'TKR',
};
const AIR_DEFENCE = 'AD';

/** The kind of group that a slot holds: `guns2` is a second one of `guns`. */
export const kindOfSlot = (slot) => slot.replace(/\d+$/, '');

/**
 * Gives each site a name that no other has. All its groups are named after it (`OBJ-01`, `OBJ-01-guard`, `OBJ-01-2`), so the name is only
 * free when nothing in the mission starts with it.
 * @param {string[]} taken the names of the mission and those of its sites
 * @param {number} [from] the first number
 * @returns {(slot: string) => string}
 */
export function createNamer(taken, from = 1) {
  const reserved = new Set(taken.flatMap((name) => /^[A-Z]+-\d+(?=-|$)/.exec(name) || []));
  return (slot) => {
    const code = CODES[kindOfSlot(slot)] || AIR_DEFENCE;
    let n = from;
    const name = () => `${code}-${String(n).padStart(2, '0')}`;
    while (reserved.has(name())) n++;
    reserved.add(name());
    return name();
  };
}
