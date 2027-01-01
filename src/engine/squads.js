/** The men who are taken somewhere: infantry of the country that flies them. */

import { countryHas } from '../core/tables.js';
import { FAMILY_OF } from './kinds.js';

const RIFLEMEN = { nato: ['Soldier M4', 'Soldier AK', 'Infantry AK'], east: ['Infantry AK', 'Soldier AK', 'Soldier M4'] };

/** The rifleman that the country of the players has in DCS. */
export function typesForSquad({ mission, order: { side }, tables }) {
  const country = mission.countryOf(side), line = RIFLEMEN[FAMILY_OF[side]];
  return line.find((type) => countryHas(tables, country, 'vehicle', type)) ?? line[0];
}
