/**
 * How a group behaves, whatever it is doing: the options of DCS. One table for who gives them and for who reads them. The numbers and the
 * values are those of the DCS editor, which offers each option to some kinds of groups only and takes away one that is out of place.
 */
import { get, isTable } from './lua.js';
import { deedOf, entriesOf, option, withEntries, withParams } from './entries.js';
import { Refusal } from './refusal.js';

const PLANE = ['plane'],
  AIR = ['plane', 'helicopter'],
  GROUND = ['vehicle', 'ship'],
  VEHICLE = ['vehicle'];

/**
 * By name: the number of DCS, who can be told it, and what it can be: one of `values`, a number of `range`, or yes and no. The rules of
 * engagement have two sets of values: `free` means the same for all, and the two of `designated` are for aircraft alone.
 */
const OPTIONS = {
  roe: {
    number: 0,
    for: [...AIR, ...GROUND],
    values: { free: 0, returnFire: 3, hold: 4 },
    inTheAir: { designatedFirst: 1, designatedOnly: 2 },
  },
  reactionToThreat: { number: 1, for: AIR, values: { none: 0, defend: 1, evade: 2, abort: 4, stayLowUnderGuns: 5 } },
  radar: { number: 3, for: AIR, values: { never: 0, toAttack: 1, ifNeeded: 2, always: 3 } },
  flares: { number: 4, for: AIR, values: { never: 0, whenFiredAt: 1, inRangeOfMissiles: 2 } },
  flightFormation: {
    number: 5,
    for: PLANE,
    values: {
      lineAbreast: 65538,
      trail: 131074,
      wedge: 196610,
      echelonRight: 262146,
      echelonLeft: 327682,
      fingerFour: 393218,
      spread: 458754,
    },
  },
  rtbOnBingo: { number: 6, for: AIR, values: { no: false, refuelOrGoHome: true, goHome: 2 } },
  silence: { number: 7, for: AIR },
  dispersalS: { number: 8, for: VEHICLE, range: [0, 3600] },
  alarm: { number: 9, for: GROUND, values: { automatic: 0, green: 1, red: 2 } },
  ecm: { number: 13, for: PLANE, values: { never: 0, whenLocked: 1, whenSeen: 2, always: 3 } },
  noAirToAir: { number: 14, for: PLANE },
  keepStores: { number: 15, for: PLANE },
  noAfterburner: { number: 16, for: PLANE },
  noGroundAttack: { number: 17, for: PLANE },
  missileRange: { number: 18, for: PLANE, values: { longest: 0, noEscape: 1, halfWay: 2, byThreat: 3, random: 4 } },
  quietAtWaypoints: { number: 19, for: AIR },
  engageAirWeapons: { number: 20, for: GROUND },
  interceptRangePct: { number: 24, for: GROUND, range: [0, 100] },
  dropEmptyTanks: { number: 25, for: AIR },
  attackAtAllCosts: { number: 26, for: PLANE },
  targets: { number: 28, for: VEHICLE, values: { all: 0, aircraft: 1, ground: 2 } },
  columnGapM: { number: 30, for: VEHICLE, range: [0, 100] },
  evadeRadarMissiles: { number: 31, for: VEHICLE },
  verticalTakeOff: { number: 32, for: ['helicopter'] },
  swapSides: { number: 35, for: PLANE },
  landing: { number: 36, for: PLANE, values: { straightIn: 0, inPairs: 1, notInPairs: 2, overheadBreak: 3 } },
};
export const OPTION_NAMES = Object.keys(OPTIONS);
const NAME_OF = new Map(OPTION_NAMES.map((name) => [OPTIONS[name].number, name]));

/** The values of an option, if it has words for them; the rules of engagement have two more in the air. */
const valuesOf = ({ values, inTheAir }, category) => (inTheAir && AIR.includes(category) ? { ...values, ...inTheAir } : values);

/** What a group of this category can be told: `[{ option, values | range | yesNo }]`, for a screen. */
export function optionsFor(category) {
  return OPTION_NAMES.filter((name) => OPTIONS[name].for.includes(category)).map((name) => {
    const { values, range } = OPTIONS[name];
    if (values) return { option: name, values: Object.keys(valuesOf(OPTIONS[name], category)) };
    return range ? { option: name, range } : { option: name, yesNo: true };
  });
}

/** The value of DCS for that of the API. Refused: OPTION_NOT_FOR_CATEGORY, BAD_VALUE. */
function valueInFile(name, value, category) {
  const row = OPTIONS[name];
  if (!row.for.includes(category))
    throw new Refusal('OPTION_NOT_FOR_CATEGORY', { option: name, category, options: optionsFor(category).map((one) => one.option) });
  const { values, range } = { ...row, values: valuesOf(row, category) },
    bad = (what) => new Refusal('BAD_VALUE', { field: 'value', option: name, ...what });
  if (values) {
    if (!Object.hasOwn(values, value)) throw bad({ allowed: Object.keys(values) });
    return values[value];
  }
  if (range && !(Number.isFinite(value) && value >= range[0] && value <= range[1])) throw bad({ minimum: range[0], maximum: range[1] });
  if (!range && typeof value !== 'boolean') throw bad({ allowed: [true, false] });
  return value;
}

/** The option that an entry gives: `{ option, value }`, `value` in the words of the API if it has one; null when it gives none we know. */
export function optionOf(entry, category) {
  const { id, params } = deedOf(entry),
    name = id === 'Option' ? NAME_OF.get(get(params, 'name')) : undefined;
  if (!name) return null;
  const inFile = get(params, 'value'),
    values = valuesOf(OPTIONS[name], category);
  if (!values) return { option: name, value: inFile ?? null };
  const known = Object.keys(values).find((one) => values[one] === inFile);
  // the scripts of DCS say 2 for a ground group that fires at will, its editor says 0
  return { option: name, value: known ?? (name === 'roe' && inFile === 2 ? 'free' : (inFile ?? null)) };
}

/** The options that a point gives, by name: the last word counts, and an entry that is switched off says nothing. */
export function optionsOf(point, category) {
  const said = entriesOf(point)
    .filter((entry) => get(entry, 'enabled') !== false)
    .map((entry) => optionOf(entry, category))
    .filter(Boolean);
  return Object.fromEntries(said.map(({ option: name, value }) => [name, value]));
}

/** The point with an option at another value; null takes it away. One that is there keeps its place. Refused: those of `valueInFile`. */
export function withOption(point, name, value, category, groupId) {
  const isIt = (entry) => optionOf(entry, category)?.option === name,
    entries = entriesOf(point);
  if (value === null)
    return withEntries(
      point,
      entries.filter((entry) => !isIt(entry)),
      groupId,
    );
  const inFile = valueInFile(name, value, category),
    at = entries.findLastIndex((entry) => isIt(entry) && get(entry, 'enabled') !== false);
  if (at < 0)
    return withEntries(point, [...entries, { number: 0, auto: false, enabled: true, ...option(OPTIONS[name].number, inFile) }], groupId);
  return withEntries(point, entries.with(at, withParams(entries[at], { value: inFile })), groupId);
}
