/** What the year and the country give to a base: its aircraft, its trucks, its men, and what stands beside an aircraft. */
import { countryHas, typeInfo } from '../../core/tables.js';

const AIRCRAFT = ['plane', 'helicopter'];
/** The sorts of aircraft that fight, and the others. */
export const FIGHTS = ['fighter', 'attack', 'trainer'];

/** `west`, `east` or `axis`: what a country was equipped with. */
export function familyOf({ life }, country) {
  return Object.keys(life.families).find((family) => life.families[family].includes(country)) ?? 'west';
}

export const categoryOf = ({ aircraft }, type) => (aircraft.types[type].helicopter ? 'helicopter' : 'plane');

/**
 * The aircraft that were common in a country that year.
 * @returns {{ type: string, sort: 'fighter'|'attack'|'trainer'|'transport'|'helicopter', category: string, sizeM: number[] }[]}
 */
export function aircraftOf(tables, country, year) {
  const { aircraft: byCountry } = tables.life, family = familyOf(tables, country);
  return (byCountry[country] ?? byCountry[family] ?? [])
    .filter(([, , from, until]) => from <= year && year <= (until ?? Infinity))
    .map(([type, sort]) => ({ type, sort, category: categoryOf(tables, type), sizeM: tables.aircraft.types[type].sizeM }))
    .filter(({ type, category, sizeM }) => Boolean(sizeM) && countryHas(tables, country, category, type));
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
  const known = tables.life.gear[sort].filter(([, of, from]) => (of === null || of === family) && from <= year);
  const own = known.filter(([type]) => countryHas(tables, country, 'vehicle', type));
  return (own.length ? own : known).map(([type, , , radiusM]) => ({ type, radiusM }));
}
