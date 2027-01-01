/** The trucks without which a pad gives nothing: which types bring what, which of them a country had in a year, and those of a pad. */
import { distance } from './geo.js';
import { countryHas } from './tables.js';
import { groupById, groups } from './views.js';

/** What a pad needs beside it, and the trucks that bring it, those of the East first. */
export const PAD_SERVICES = {
  fuel: ['ATMZ-5', 'ATZ-10', 'M978 HEMTT Tanker', 'r11_volvo_drivable'],
  ammunition: ['Ural-375', 'Ural-4320T', 'M 818', 'Bedford_MWD'],
  power: ['ZiL-131 APA-80', 'Ural-4320 APA-5D'],
  command: ['SKP-11', 'ZIL-131 KUNG', 'Hummer', 'Land_Rover_109_S3', 'UAZ-469'],
};
/** How far from its pad DCS looks for a truck. */
const NEAR_M = 150;

const yearsOf = (tables, type) => tables.serviceYears?.vehicles?.[type] ?? [];

/** The first type of a role that the country has in that year, or null. */
export const usualTruck = (tables, role, country, year) => PAD_SERVICES[role]
  .find((type) => countryHas(tables, country, 'vehicle', type) && (yearsOf(tables, type)[0] ?? 0) <= year) ?? null;

/**
 * The types of a role: the usual ones of the country in that year, then the others, each with why it is one. A type that the country
 * does not have cannot be put: DCS would drop it.
 * @returns {{ usual: string[], others: { type: string, why: 'since' | 'until' | 'country', year?: number }[] }}
 */
export function trucksFor(tables, role, country, year) {
  const usual = [], others = [];
  for (const type of PAD_SERVICES[role]) {
    // the first year of the family, that of the model, and the last common one
    const [from, , until] = yearsOf(tables, type);
    if (!countryHas(tables, country, 'vehicle', type)) others.push({ type, why: 'country' });
    else if (from > year) others.push({ type, why: 'since', year: from });
    else if (until !== undefined && until !== null && until < year) others.push({ type, why: 'until', year: until });
    else usual.push(type);
  }
  return { usual, others };
}

export const isServiceTruck = (type) => Object.values(PAD_SERVICES).some((types) => types.includes(type));

/** The trucks of a pad: the group that was put with it, else one of its side that is beside it and holds nothing but trucks of the kind. */
export function trucksOfPad(state, pad) {
  const beside = (group) => group.category === 'vehicle' && group.side === pad.side
    && group.units.every(({ type }) => isServiceTruck(type)) && group.units.some((unit) => distance(unit, pad.units[0]) <= NEAR_M);
  const own = groups(state).find((group) => group.category === 'vehicle' && group.meta?.set === pad.id);
  const group = own ?? groups(state).find(beside);
  const roles = {};
  for (const [role, types] of Object.entries(PAD_SERVICES)) {
    const unit = group && groupById(state, group.id).units.find(({ type }) => types.includes(type));
    if (unit) roles[role] = unit;
  }
  return { group: group ?? null, roles };
}
