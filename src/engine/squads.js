/** The men who are taken somewhere: infantry of the country that flies them. */

import { countryHas } from '../core/tables.js';
import { FAMILY_OF } from './kinds.js';

/** The first ones that will do: those of the side, and before their time those of the other one, for DCS has nobody else. */
const RIFLEMEN = { nato: ['Soldier M4', 'Soldier AK', 'Infantry AK'], east: ['Infantry AK', 'Soldier AK', 'Soldier M4'] };

/** The rifleman that the country of the players has in DCS, in the year of the mission. */
export function typesForSquad({ mission, order: { side, date }, tables }) {
  const country = mission.countryOf(side), year = Number(date.slice(0, 4)), line = RIFLEMEN[FAMILY_OF[side]];
  const ofTheirs = line.filter((type) => countryHas(tables, country, 'vehicle', type));
  const isInService = (type) => !(tables.serviceYears.vehicles[type]?.[0] > year);
  return ofTheirs.find(isInService) ?? ofTheirs[0] ?? line[0];
}
