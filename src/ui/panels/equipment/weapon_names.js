/** The short names of weapons, for a line: ours where a loadout of ours has them, else the name of DCS cut to what tells it apart. */
import { weaponInfo } from '../../../core/loadouts.js';
import { loadTables } from '../../../core/tables.js';
import { language, t } from '../../i18n.js';

/** What a weapon is called by DCS; one that no table knows says so. */
export function weaponName(clsid) {
  const name = weaponInfo(loadTables(), clsid)?.name;
  return !name || name.startsWith('{') ? t('flight.unknownWeapon') : name.replaceAll(/\s+/g, ' ').trim();
}

const counted = text => {
  const [, n, name] = text.match(/^(\d+) ?x (.+)$/i) ?? [null, 1, text];
  return { n: Number(n), name };
};
/** What a pod holds is not its name; what hangs under a rack is. */
const IN_A_POD = /Rkts|Rocket|CBU|Dispenser|bomblets/i, HANGS = /^(\d+ x |AIM-|AGM-)/;

/** « TER-9/A - 2 x Mk-82 - 500lb GP Bomb LD » is two Mk-82; « UB-32A - 32 x UnGd Rkts, 57 mm » is a UB-32A. */
export function cutName(dcsName) {
  const [first, second = ''] = dcsName.replaceAll(/\s+\([^()]*\)/g, '').trim().split(/\s+-\s+/);
  const { n, name } = counted(HANGS.test(second) && !IN_A_POD.test(dcsName) ? second : first);
  return { n, name: name.split(',')[0].replace(/\s+(Semi-Active|Active Radar|IR AAM)\b.*$/, '') || dcsName };
}

/** How many of what a station holds; no name for what is only there to help. @returns {{ n: number, name: string }} */
function shortName(clsid) {
  const { short } = loadTables().loadouts, own = Object.hasOwn(short, clsid) && short[clsid];
  return own ? { n: own[0], name: own[language() === 'fr' ? 1 : 2] } : cutName(weaponName(clsid));
}

/** « 4 × 9M114 Chtourm, 2 × panier de S-8 », as our loadouts are named, for any others. @param {string[]} clsids */
export function shortNames(clsids) {
  const count = new Map();
  for (const { n, name } of clsids.map(shortName)) if (name) count.set(name, (count.get(name) ?? 0) + n);
  return [...count].map(([name, n]) => (n === 1 ? name : `${n} × ${name}`)).join(', ');
}
