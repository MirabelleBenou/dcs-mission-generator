/** What each station can take, with what the others carry: the rules are those of the DCS editor. */
import { isBeyondTables, requirePylons, stationsOf, weaponInfo, withWeapons } from '../../../core/loadouts.js';
import { Refusal } from '../../../core/refusal.js';
import { loadTables } from '../../../core/tables.js';
import { t } from '../../i18n.js';
import { listName, weaponName } from './weapon_names.js';

/** DCS sorts its weapons by hand; their names say enough to find one in a list of a hundred. The first family that fits takes it. */
const FAMILIES = [
  ['airToAir', /\bAAM\b|AIM-|Sidewinder|Magic|MICA|Mistral|FIM-92|Igla|\bAA-\d+|\bPL-\d|\b(?:Super |[RS])530/i],
  ['missiles', /AGM|ATGM|\bASM\b|\bARM\b|AShM|\bA[ST]-\d+|SACLOS|MCLOS|HOT ?3|TOW|Kh-|missile/i],
  ['rockets', /Rkt|rocket|\bS-(?:5|8|13|24|25)|HVAR|Hydra|ZUNI|\bRS-\d+/i],
  ['tanks', /tank|\bgal\b|\bPTB/i],
  ['bombs', /bomb|GBU|CBU|BLU-|BDU-|Mk[- ]?(?:8\d|20)|\bAB ?\d|FAB|KAB|RBK|KMGU|\bLD\b|\bHD\b|\d+ ?lb\b|ODAB|JDAM|JSOW|AN-M|Belouga/i],
  ['guns', /gun|cannon|GSh|UPK|MMG|HMG|\bMG\b|SUU-23|\bM60|\bM240|M3P/i],
  ['pods', /pod|LITENING|LANTIRN|FLIR|ALQ|ECM|designat|datalink/i],
];
export const FAMILY_NAMES = [...FAMILIES.map(([name]) => name), 'others'];
/** One of FAMILY_NAMES. @param {string} clsid */
export const familyOf = clsid => FAMILIES.find(([, words]) => words.test(weaponName(clsid)))?.[0] ?? 'others';

/** What refuses a set of weapons, or null: a file can hold what the editor would not have. @returns {Refusal | null} */
export function wrongWith(type, pylons) {
  try {
    requirePylons(loadTables(), type, pylons, [pylons]);
    return null;
  } catch (error) {
    if (error instanceof Refusal) return error;
    throw error;
  }
}

/** The stations that carry something that our tables ignore: it is kept as it is. @returns {string[]} */
export const unknownIn = (type, pylons) => Object.entries(pylons)
  .filter(([station, clsid]) => isBeyondTables(loadTables(), type, station, clsid)).map(([station]) => station);

/** The station on the other wing: the stations of a wing are numbered up to its tip and back, and take as many weapons on each side. */
export function twinOf(stations, station) {
  const counts = stations.map(({ weapons }) => weapons.length), at = stations.findIndex(one => one.station === station);
  for (let last = counts.length; last > 1; last--) {
    const wings = counts.slice(0, last);
    if (at < last && wings.every((count, i) => count === wings[last - 1 - i])) {
      return at === last - 1 - at ? null : stations[last - 1 - at].station;
    }
  }
  return null;
}

/** The same weapon for the other side: DCS has one of its own for a left and a right one, with the same name. */
const mirrored = (clsid, weapons) => (weapons.includes(clsid) ? clsid : weapons.find(other => weaponName(other) === weaponName(clsid)));

/**
 * What the aircraft carries once a station was given a weapon, or emptied; its twin gets the same when it can. Null when DCS would never
 * have it.
 * @param {{ type: string, pylons: Record<string, string>, station: string, clsid: string, twin: string | null }} choice
 *   `clsid`: '' for none; `twin`: the station that follows
 * @returns {{ pylons: Record<string, string>, left: string[], come: string[], because: Record<string, string>,
 *   isTwinned: boolean } | null}  `left`, `come`, `because`: see withWeapons()
 */
export function outcomeOf({ type, pylons, station, clsid, twin }) {
  const tables = loadTables(), given = wanted => withWeapons(tables, type, pylons, wanted);
  // what nobody knows in front is only replaced from its own station
  if (twin && !isBeyondTables(tables, type, twin, pylons[twin])) {
    const [here, there] = [station, twin].map(name => stationsOf(tables, type).find(one => one.station === name).weapons);
    const before = pylons[station] && mirrored(pylons[station], there);
    // a station that is emptied empties its twin when they carried the same, and leaves it alone when not
    const same = clsid ? here.includes(clsid) && mirrored(clsid, there) : before && pylons[twin] === before && '';
    const both = typeof same === 'string' ? given({ [station]: clsid, [twin]: same }) : null;
    if (both) return { ...both, isTwinned: true };
  }
  const alone = given({ [station]: clsid });
  return alone && { ...alone, isTwinned: false };
}

/**
 * The weapons of a station, by family and by name, each with what choosing it would do. Two that DCS calls the same way have a number.
 * @returns {{ clsid: string, name: string, massKg: number | null, family: string, outcome: ReturnType<typeof outcomeOf> }[]}
 */
export function weaponsFor({ type, pylons, station, twin }) {
  const { weapons = [] } = stationsOf(loadTables(), type).find(one => one.station === station) ?? {}, seen = new Map();
  return weapons.map(clsid => ({ clsid, name: listName(clsid), massKg: weaponInfo(loadTables(), clsid)?.massKg ?? null,
    family: familyOf(clsid), outcome: outcomeOf({ type, pylons, station, clsid, twin }) }))
    .map(one => {
      const n = (seen.get(one.name) ?? 0) + 1;
      seen.set(one.name, n);
      return n > 1 ? { ...one, name: t('load.weapon.again', { name: one.name, n }) } : one;
    })
    .sort((a, b) => FAMILY_NAMES.indexOf(a.family) - FAMILY_NAMES.indexOf(b.family) || a.name.localeCompare(b.name));
}
