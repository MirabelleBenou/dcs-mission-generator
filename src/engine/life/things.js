/** What the year and the country give to a base: its aircraft, its trucks, its men, and what stands beside an aircraft. */
import { liveriesOf } from '../../core/liveries.js';
import { countryHas, typeInfo } from '../../core/tables.js';

const AIRCRAFT = ['plane', 'helicopter'];
/** The sorts of aircraft that fight, and the others. */
export const FIGHTS = ['fighter', 'attack', 'trainer'];

/** `west`, `east` or `axis`: what a country was equipped with. */
export function familyOf({ life }, country) {
  return Object.keys(life.families).find((family) => life.families[family].includes(country)) ?? 'west';
}

export const categoryOf = ({ aircraft }, type) => (aircraft.types[type].helicopter ? 'helicopter' : 'plane');

/** Whose aircraft a country flew that year: its own, or those of the one that it was a part of. */
function flyersOf({ life: { formerly } }, country, year) {
  const [whose, until] = Object.hasOwn(formerly, country) ? formerly[country] : [country, null];
  return year <= (until ?? Infinity) ? whose : country;
}

/**
 * The colours of a country for a type of aircraft, or undefined when DCS has none: then those of the side are shown, whoever's they are.
 */
export function coloursOf(tables, type, country) {
  const { types, countries, defaults } = tables.liveries, ours = tables.life.colours[type] ?? {};
  const code = Object.keys(countries).find((key) => countries[key] === country), place = defaults[type]?.[code];
  if (ours[country]) return ours[country];
  if (place !== undefined) return [types[type][place]].flat()[0];
  return liveriesOf(tables, type, country).find(({ countries: some }) => some.includes(country))?.id ?? ours['*'];
}

/**
 * The aircraft that were common in a country that year; for one of which we know nothing that year, what everybody of its side had.
 * @returns {{ type: string, sort: 'fighter'|'attack'|'trainer'|'transport'|'helicopter', category: string, sizeM: number[],
 *   livery?: string }[]}
 */
export function aircraftOf(tables, country, year) {
  const { aircraft: byCountry } = tables.life;
  const listOf = (name) => (byCountry[name] ?? []).filter(([, , from, until]) => from <= year && year <= (until ?? Infinity))
    .map(([type, sort]) => ({ type, sort, category: categoryOf(tables, type), sizeM: tables.aircraft.types[type].sizeM }))
    .filter(({ type, category, sizeM }) => Boolean(sizeM) && countryHas(tables, country, category, type));
  const own = listOf(flyersOf(tables, country, year));
  return (own.length ? own : listOf(familyOf(tables, country))).map((one) => {
    const livery = coloursOf(tables, one.type, country);
    return livery ? { ...one, livery } : one;
  });
}

/** The same form for the type of a flight that is there. */
export function flownAs(tables, { category, units: [{ type, livery }], country }) {
  const info = AIRCRAFT.includes(category) ? typeInfo(tables, category, type) : null;
  return info?.sizeM ? { type, sort: category === 'helicopter' ? category : 'fighter', category, sizeM: info.sizeM, country,
    ...(livery && { livery }) } : null;
}

/**
 * What of a sort of gear, a truck or a man that year had, for this country: what the country has in DCS first, else what its friends had.
 * @returns {{ type: string, radiusM: number }[]} empty when the year had none
 */
export function gearOf(tables, sort, country, year) {
  const family = familyOf(tables, country);
  const known = tables.life.gear[sort]
    .filter(([, of, from, , until]) => (of === null || of === family) && from <= year && year <= (until ?? Infinity));
  const own = known.filter(([type]) => countryHas(tables, country, 'vehicle', type));
  return (own.length ? own : known).map(([type, , , radiusM]) => ({ type, radiusM }));
}
