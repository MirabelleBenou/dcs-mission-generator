/** The categories of the long lists of types: what `select` of kit.js takes as `categories`. */
import { loadTables } from '../core/tables.js';
import { t } from './i18n.js';

const UNITS = ['tank', 'carrier', 'artillery', 'aaa', 'sam', 'radar', 'infantry', 'truck', 'ship', 'civilian', 'train', 'other'];
/** The families of ships, as they follow one another: carriers, cruisers and frigates, patrol boats, submarines, merchantmen. */
export const SHIP_ORDER = ['aircraftCarrier', 'amphibious', 'cruiser', 'destroyer', 'frigate', 'corvette', 'patrol', 'submarine',
  'merchant', 'auxiliary'];
const AIRCRAFT = ['fighter', 'attack', 'transport', 'helicopter', 'other'];
const BY_TASK = { CAP: 'fighter', Intercept: 'fighter', CAS: 'attack', 'Ground Attack': 'attack', Transport: 'transport' };

const listOf = (ids, key) => ids.map(id => ({ id, label: t(`${key}.${id}`) }));
const bare = value => value.replace(/^(vehicle|static) /, '');

function unitCategory(value) {
  const { vehicles, ships, statics } = loadTables(), type = bare(value);
  if (value.startsWith('static ') && Object.hasOwn(statics.types, type)) return 'building';
  if (Object.hasOwn(ships.types, type)) return 'ship';
  const family = vehicles.types[type]?.family;
  return UNITS.includes(family) ? family : 'other';
}

/** Ground units and ships. @param {{ buildings?: boolean }} [also]  `buildings`: the list holds buildings too */
export const unitCategories = ({ buildings = false } = {}) => ({ key: 'units', of: unitCategory,
  list: listOf(buildings ? [...UNITS, 'building'] : UNITS, 'cats.units') });

export function buildingCategories() {
  const { types } = loadTables().statics, roles = [...new Set(Object.values(types).map(({ role }) => role))];
  return { key: 'buildings', of: value => types[bare(value)]?.role ?? '',
    list: listOf(roles, 'building').sort((a, b) => a.label.localeCompare(b.label)) };
}

export const aircraftCategories = () => ({ key: 'aircraft', list: listOf(AIRCRAFT, 'cats.aircraft'), of: value => {
  const info = loadTables().aircraft.types[value];
  if (!info) return 'other';
  return info.helicopter ? 'helicopter' : BY_TASK[info.task] ?? 'other';
} });
