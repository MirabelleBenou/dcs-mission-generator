/**
 * Distances, heights and speeds as the user reads them, in the units of the Display menu: kilometres or nautical miles, metres or feet.
 * The only place where the page writes one. What is exported keeps the words of src/export: a file does not change with a setting.
 */
import { distance, headingTo } from '../core/geo.js';
import { t } from './i18n.js';
import { spoken } from './words.js';

const M_PER_NM = 1852, KMH_PER_KT = 1.852, M_PER_FT = 0.3048;
const SHORTEST_NM = 0.1, WHOLE_FROM = 100;

let chosen = { distance: 'km', altitude: 'm' };

/** @typedef {{ distance: 'km'|'nm', altitude: 'm'|'ft' }} Units */
/** @param {Units} units */
export function useUnits(units) {
  chosen = { ...units };
}

const miles = () => chosen.distance === 'nm', feet = () => chosen.altitude === 'ft';

/** « 400 m », « 2,5 km », « 53 km »; « 1,3 NM », « 29 NM »; what is too short for miles is written as a height. @param {number} metres */
export function distanceText(metres) {
  if (!miles()) return spoken().distance(metres);
  const long = Math.round(metres / M_PER_NM * 10) / 10;
  if (long < SHORTEST_NM) return heightText(metres);
  return `${spoken().number(long, long < 10 && long % 1 ? 1 : 0)} NM`;
}

/**
 * « 340 m au 005° », « 2,0 km au 090° », or nothing for a hand that did not move: how far something went, and where to. The decimal stays,
 * so that the words do not jump under a hand that slides.
 * @param {{ x: number, y: number }} from @param {{ x: number, y: number }} to  in DCS metres
 */
export function wayText(from, to) {
  const metres = distance(from, to), long = metres / (miles() ? M_PER_NM : 1000), isShort = long < (miles() ? SHORTEST_NM : 1);
  if (metres < 1) return '';
  const heading = String(Math.round(headingTo(from, to)) % 360).padStart(3, '0');
  const said = isShort ? heightText(metres) : `${spoken().number(long, long < WHOLE_FROM ? 1 : 0)} ${miles() ? 'NM' : 'km'}`;
  return t('map.way', { distance: said, heading });
}

/** « 1 200 m », « 3 937 ft »: a height, or a length that is small. @param {number} metres */
export const heightText = metres => fieldText(heightField(), metres);

/** « 220 km/h », « 119 kt »: a speed goes with the distances, as in the Route Planner. @param {number} kmh */
export const speedText = kmh => fieldText(speedField(), kmh);

const fieldText = ({ unit, shown }, value) => `${spoken().number(shown(value))} ${unit}`;

/**
 * What a field to type in needs: `unit`, its name; `shown(value)`, the whole number to show; `kept(number)`, the value of what is typed.
 * @typedef {{ unit: string, shown: (value: number) => number, kept: (typed: number) => number }} Field
 */
/** A height, or a small length such as a spacing, that the mission keeps in metres. @returns {Field} */
export const heightField = () => (feet() ? field('ft', M_PER_FT) : field('m', 1));
/** A long way, that the mission keeps in metres. @returns {Field} */
export const wayField = () => (miles() ? field('NM', M_PER_NM) : field('km', 1000));
/** A speed, that the mission keeps in km/h. @returns {Field} */
export const speedField = () => (miles() ? field('kt', KMH_PER_KT) : field('km/h', 1));

const field = (unit, size) => ({ unit, shown: value => Math.round(value / size), kept: typed => typed * size });
