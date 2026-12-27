/**
 * What a group is, for somebody who reads a briefing: a depot, tanks, a missile site… The word for each is in briefing_fr.json and
 * briefing_en.json, under `things`.
 */
import { systemsOf } from './systems.js';

/** What the role of a template of the generator makes; the other roles are things of their own. */
const THING_OF_TEMPLATE = { samLong: 'samSite', samMedium: 'samSite', samShort: 'samSite' };
const THING_OF_STATIC = {
  command: 'commandPost',
  barracks: 'barracks',
  building: 'building',
  transport: 'station',
  factory: 'factory',
  power: 'powerPlant',
  water: 'waterWorks',
  relay: 'radioRelay',
  depot: 'stores',
  fuel: 'fuelDepot',
  hangar: 'hangar',
  bunker: 'bunker',
  guard: 'bunker',
  helipad: 'farp',
  camp: 'camp',
};
/** The family that a group has most of says what it is; between two, the first here. */
const THING_OF_FAMILY = {
  airDefence: 'guns',
  command: 'commandPost',
  radar: 'earlyWarning',
  artillery: 'artillery',
  tank: 'armour',
  carrier: 'mechanised',
  infantry: 'infantry',
  truck: 'vehicles',
};
/** What we count, by family of data/tables/vehicles.json. The other families are vehicles like the others. */
const COUNTED = { sam: 'airDefence', aaa: 'airDefence', radar: 'radar', tank: 'tank', carrier: 'carrier', artillery: 'artillery' };
const PARKED = ['parkingCold', 'parkingHot', 'runway', 'groundCold', 'groundHot'];
const MOVES_FROM_M = 500;

/** Mission Plan's code for the symbol of a thing (APP-6), or none: the installations have no symbol in its list. */
const SYMBOLS = {
  samSite: 'GPEWMS--',
  guns: 'GPEWAH--',
  earlyWarning: 'GPESR---',
  armour: 'GPUCA---',
  mechanised: 'GPUCIZ--',
  infantry: 'GPUCI---',
  artillery: 'GPUCF---',
  convoy: 'GPUSS---',
  vehicles: 'GPUSS---',
  depot: 'GPUSS---',
  fuelDepot: 'GPUSS---',
  stores: 'GPUSS---',
  farp: 'CPSPR---',
  aircraft: 'APMF----',
  flight: 'APMFF---',
};

export const symbolOf = (thing) => SYMBOLS[thing] ?? null;
export const isAircraft = ({ category }) => category === 'plane' || category === 'helicopter';

/** The usual name of an aircraft: « Mi-8MTV2 » for the type `Mi-8MT`. */
export const modelOf = (tables, type) => tables.aircraft.types[type]?.name ?? type;

/** Does a ground group go somewhere, or a ship? */
export function moves({ category, route }) {
  if (category !== 'vehicle' && category !== 'ship') return false;
  return route.some((p) => Math.hypot(p.x - route[0].x, p.y - route[0].y) > MOVES_FROM_M);
}

/** What a unit counts as: a static vehicle is a vehicle, a static aircraft an aircraft. */
function countedAs(tables, category, { type, kind }) {
  if (category === 'ship') return 'ship';
  if (category === 'plane' || category === 'helicopter' || kind === 'Planes' || kind === 'Helicopters') return 'aircraft';
  const known = category === 'static' && tables.statics.types[type] ? null : tables.vehicles.types[type];
  if (category === 'static' && !known) return 'installation';
  if (known?.family === 'infantry' || known?.family === 'command') return known.family;
  return COUNTED[known?.family] ?? 'truck';
}

/** How many of each: `{ tank: 10, truck: 2 }`. */
export function countsOf(groups, tables) {
  const counts = {};
  for (const { category, units } of groups) {
    for (const unit of units) {
      const what = countedAs(tables, category, unit);
      counts[what] = (counts[what] ?? 0) + 1;
    }
  }
  return counts;
}

function templateRole({ meta }, { templates }) {
  const all = [...(templates?.templates ?? []), ...(templates?.sites ?? [])];
  return all.find(({ id }) => id === meta?.template)?.role;
}

/** @returns {string} a key of `things` */
export function thingOf(group, tables) {
  const role = templateRole(group, tables);
  if (role) return THING_OF_TEMPLATE[role] ?? role;
  if (isAircraft(group)) return PARKED.includes(group.route[0]?.type) ? 'aircraft' : 'flight';
  if (group.category === 'ship') return 'ship';
  const counts = countsOf([group], tables);
  if (counts.aircraft) return 'aircraft';
  if (counts.installation) return THING_OF_STATIC[tables.statics.types[group.units[0].type]?.role] ?? 'building';
  const [most] = Object.keys(THING_OF_FAMILY).sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0));
  if (most === 'airDefence' && systemsOf(group.units.map((u) => u.type))[0]?.kind === 'site') return 'samSite';
  return most === 'truck' && moves(group) ? 'convoy' : THING_OF_FAMILY[most];
}
