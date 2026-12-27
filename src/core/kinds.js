/** Small facts that many files need: which groups fly, the units of the Lua tables, where a table says it is. */
import { get } from './lua.js';

export const isAircraft = (category) => category === 'plane' || category === 'helicopter';

export const PLAYER_SKILLS = ['Client', 'Player'];
export const isPlayer = (skill) => PLAYER_SKILLS.includes(skill);

/** One metre a second, in km/h: the API speaks in km/h, the Lua tables in m/s. */
export const KMH = 3.6;

/** The march of a ground group that follows the roads: DCS takes them between two points that both have it. */
export const ON_ROAD = 'On Road';

/** The place of a group, of a unit, of a point or of a zone. */
export const placeOf = (table) => ({ x: get(table, 'x'), y: get(table, 'y') });
