/** Names: a title for the mission, and plain codes for its groups. */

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

/** Two words that are the same mission in both languages. */
export function missionName(random) {
  const noun = pick(random, NOUNS);
  const adjective = pick(random, ADJECTIVES);
  return { fr: `${noun[0]} ${adjective[0]}`, en: `${adjective[1]} ${noun[1]}` };
}

/** What a group is, in two or three letters: the same in every language, and it gives nothing away in the game. */
const CODES = {
  objective: 'OBJ', close: 'GRD', airDefence: 'AD', patrol: 'PTL', convoy: 'CVY', friendly: 'FRD', fighters: 'FTR', flight: 'FLT',
};

/** @param {Set<string>} taken every name of the mission; the new ones are added */
export function createNamer(taken) {
  return (what) => {
    const code = CODES[what];
    for (let n = 1; ; n++) {
      const name = `${code}-${String(n).padStart(2, '0')}`;
      if (taken.has(name)) continue;
      taken.add(name);
      return name;
    }
  };
}
