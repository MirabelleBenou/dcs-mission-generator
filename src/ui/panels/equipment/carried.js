/** What the aircraft of a flight have, as their file says it, and in the words of the user. */
import { settingsOf } from '../../../core/equipment.js';
import { loadoutsOf, takeOffMass } from '../../../core/loadouts.js';
import { radiosOfFlight } from '../../../core/radios.js';
import { loadTables } from '../../../core/tables.js';
import { language, t } from '../../i18n.js';
import { number } from '../../words.js';
import { shortNames } from './weapon_names.js';

/** A Lua table with numbers for keys comes as a list when they follow each other from 1, and as an object when not. */
const numbered = table => (Array.isArray(table) ? table.map((value, i) => [i + 1, value])
  : Object.entries(table ?? {}).map(([key, value]) => [Number(key), value]));

const detail = ({ store }, { id }, part) => store.run('get_object', { ref: { kind: 'group', id }, parts: [part] }).object[part];

/**
 * @typedef {{ unitId: number, pylons: Record<string, string>, fuelKg: number, flare: number, chaff: number, gunPct: number }} Load
 *   `pylons`: the CLSID of the weapon by station
 */
/** @returns {Load[]} in the order of the flight */
export const loadsOf = (app, group) => detail(app, group, 'payload').map(({ unitId, pylons, fuel, flare, chaff, gun }) => ({
  unitId,
  pylons: Object.fromEntries(numbered(pylons).map(([station, weapon]) => [station, weapon.CLSID])),
  fuelKg: Number(fuel) || 0, flare: Number(flare) || 0, chaff: Number(chaff) || 0, gunPct: Number(gun ?? 100),
}));

export const massOf = (type, load) => takeOffMass(loadTables(), type, load);

const isSame = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(station => a[station] === b[station]);

/** What DCS did not count aboard when this loadout was tried, or nothing. */
export const notAboardText = ({ notAboard } = {}) => (notAboard ? t('load.notAboard', notAboard) : null);

/** The loadout of our tables that an aircraft has, or undefined. */
export const readyMade = (type, { pylons }) => loadoutsOf(loadTables(), type).find(ready => isSame(ready.pylons, pylons));

/** « 4 × 9M114 Chtourm, 2 × panier de S-8 », with the same words when it is no loadout of ours, « Sans arme ». */
export function weaponsText(type, load) {
  const carried = Object.values(load.pylons), ours = readyMade(type, load);
  if (!carried.length) return t('flight.unarmed');
  if (ours) return ours.name[language()];
  return shortNames(carried);
}

export const kilos = kg => `${number(Math.round(kg))} kg`;

/**
 * The radios of an aircraft of a player, as `radiosOfFlight` reads them, with of each channel what `set_radio` takes.
 * @returns {{ radio: number, name: string | null, bandsMhz: number[][], modulations: (string | null)[], first: number,
 *   channels: { channel: number, mhz: number, modulation?: 'AM' | 'FM', name?: string }[] }[]}
 */
export const radiosIn = ({ store }, group, { id }) => (radiosOfFlight(store.state, loadTables(), group.id).aircraft
  .find(one => one.id === id).radios ?? []).map(radio => ({ ...radio, channels: radio.channels.map(({ shown, tied, ...one }) => one) }));

/** The settings of the type that the file gives an aircraft: `{ id: value }`. */
export const fittingsIn = (app, group, { id }) => numbered(detail(app, group, 'raw').units).map(([, unit]) => unit)
  .find(({ unitId }) => unitId === id)?.AddPropAircraft ?? {};

/** Those that our tables know for the type, at their value in this aircraft. */
export const fittingsOf = (app, group, unit) => {
  const own = fittingsIn(app, group, unit);
  return settingsOf(loadTables(), unit.type).map(setting => ({ ...setting, value: own[setting.id] ?? setting.usual }));
};
