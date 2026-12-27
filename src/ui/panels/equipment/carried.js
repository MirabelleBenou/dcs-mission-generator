/** What the aircraft of a flight have, as their file says it, and in the words of the user. */
import { radiosOf, settingsOf } from '../../../core/equipment.js';
import { loadoutsOf, takeOffMass, weaponInfo } from '../../../core/loadouts.js';
import { loadTables } from '../../../core/tables.js';
import { language, t } from '../../i18n.js';
import { number } from '../../words.js';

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

/** The loadout of our tables that an aircraft has, or undefined. */
export const readyMade = (type, { pylons }) => loadoutsOf(loadTables(), type).find(ready => isSame(ready.pylons, pylons));

/** What a weapon is called by DCS; one that no table knows says so. */
export function weaponName(clsid) {
  const name = weaponInfo(loadTables(), clsid)?.name;
  return !name || name.startsWith('{') ? t('flight.unknownWeapon') : name.replaceAll(/\s+/g, ' ').trim();
}

/** « 4 × 9M114 Chtourm, 2 × panier de S-8 », the weapons one by one when it is no loadout of ours, « Sans arme ». */
export function weaponsText(type, load) {
  const carried = Object.values(load.pylons), ours = readyMade(type, load);
  if (!carried.length) return t('flight.unarmed');
  if (ours) return ours.name[language()];
  const count = new Map();
  for (const name of carried.map(weaponName)) count.set(name, (count.get(name) ?? 0) + 1);
  return [...count].map(([name, n]) => `${n} × ${name}`).join(', ');
}

export const kilos = kg => `${number(Math.round(kg))} kg`;

/**
 * The channels of an aircraft, those of the DCS editor when its file has none.
 * @returns {{ radio: number, name: string | null, bandsMhz: number[][], first: number,
 *   channels: { channel: number, mhz: number, modulation?: 'AM' | 'FM', name?: string }[] }[]}
 */
export function radiosIn(app, group, { id, type }) {
  const own = new Map(numbered(detail(app, group, 'radio').find(({ unitId }) => unitId === id)?.channels));
  return radiosOf(loadTables(), type).map(({ channels: usual, ...radio }) => {
    const set = own.get(radio.radio), [mhz, modulations, names] = ['channels', 'modulations', 'channelsNames']
      .map(field => new Map(numbered(set?.[field])));
    return { ...radio, channels: Object.entries(usual).map(([key, usualMhz]) => {
      const channel = Number(key), modulation = { 0: 'AM', 1: 'FM' }[modulations.get(channel)], name = names.get(channel);
      return { channel, mhz: mhz.get(channel) ?? usualMhz, ...(modulation && { modulation }), ...(name && { name }) };
    }) };
  });
}

/** The settings of the type that the file gives an aircraft: `{ id: value }`. */
export const fittingsIn = (app, group, { id }) => numbered(detail(app, group, 'raw').units).map(([, unit]) => unit)
  .find(({ unitId }) => unitId === id)?.AddPropAircraft ?? {};

/** Those that our tables know for the type, at their value in this aircraft. */
export const fittingsOf = (app, group, unit) => {
  const own = fittingsIn(app, group, unit);
  return settingsOf(loadTables(), unit.type).map(setting => ({ ...setting, value: own[setting.id] ?? setting.usual }));
};
