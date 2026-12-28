/** The stations of an aircraft one by one: each offers only what the DCS editor would put there, with what the others have. */
import { requirePylons, stationsOf, weaponInfo } from '../../../core/loadouts.js';
import { Refusal } from '../../../core/refusal.js';
import { loadTables } from '../../../core/tables.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, note, select } from '../../kit.js';
import { kilos, massOf } from './carried.js';
import { weaponName } from './weapon_names.js';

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
/** One of FAMILIES, or `others`. @param {string} clsid */
export const familyOf = clsid => FAMILIES.find(([, words]) => words.test(weaponName(clsid)))?.[0] ?? 'others';

/** What refuses a set of weapons, or null. */
function wrongWith(type, pylons) {
  try {
    requirePylons(loadTables(), type, pylons);
    return null;
  } catch (error) {
    if (error instanceof Refusal) return error;
    throw error;
  }
}

/** What the other stations carry, without what is wrong already in the file: it must not empty the list of this one. */
function besides(type, pylons, station) {
  const others = { ...pylons };
  delete others[station];
  for (let wrong = wrongWith(type, others); wrong && wrong.params.station in others; wrong = wrongWith(type, others)) {
    delete others[wrong.params.station];
  }
  return others;
}

/** The weapons of a station with what the others carry, and the stations that keep the rest of them away. */
function offered(type, pylons, { station, weapons }) {
  const others = besides(type, pylons, station), keepers = new Set();
  const free = weapons.filter(clsid => {
    const { params } = wrongWith(type, { ...others, [station]: clsid }) ?? {};
    if (params) keepers.add(params.station === station ? params.other : params.station);
    return !params;
  });
  return { free, kept: weapons.length - free.length, keepers: [...keepers].filter(Boolean) };
}

/** The station on the other wing: the stations of a wing are numbered up to its tip and back, and take as many weapons on each side. */
function twinOf(stations, station) {
  const counts = stations.map(({ weapons }) => weapons.length), at = stations.findIndex(one => one.station === station);
  for (let last = counts.length; last > 1; last--) {
    const wings = counts.slice(0, last);
    if (at < last && wings.every((count, i) => count === wings[last - 1 - i])) return at === last - 1 - at ? null : stations[last - 1 - at];
  }
  return null;
}

/** The same weapon for the other side: DCS has one of its own for a left and a right one, with the same name. */
const mirrored = (clsid, { weapons }) => (weapons.includes(clsid) ? clsid : weapons.find(other => weaponName(other) === weaponName(clsid)));

/** @param {{ type: string, load: import('./carried.js').Load, give: Function }} parts  `give`: see load.js */
export function pylonFields({ type, load, give }) {
  const stations = stationsOf(loadTables(), type), { pylons } = load;
  const put = (changes, place) => give({ pylons: Object.fromEntries(Object.entries({ ...pylons, ...changes })
    .filter(([, clsid]) => clsid)) },
    place);
  const field = one => {
    const { station } = one, now = pylons[station] ?? '', { free, kept, keepers } = offered(type, pylons, one),
      twin = twinOf(stations, station);
    const same = now && twin && mirrored(now, twin), line = lineFor(type, load, station);
    const list = select({ label: t('load.pylon', { station }), name: `pylon.${station}`, value: now, search: true,
      options: [{ value: '', label: t('load.pylon.empty') }, ...(now && !free.includes(now) ? [line(now)] : []), ...byFamily(free, line)],
      onChange: clsid => put({ [station]: clsid }, () => list) });
    return el('div', { class: 'mg-pylon' }, list,
      same && pylons[twin.station] !== same && button({ label: t('load.pylon.twin', { station: twin.station }),
        name: `pylon.${station}.twin`,
        onClick: () => list.refuse(put({ [twin.station]: same }, () => list)) }),
      kept > 0 && note(t('load.pylon.kept', { n: kept, stations: keepers.join(', ') })));
  };
  return [...stations.map(field), note(t('load.pylons.text'))];
}

/** « B-8V20A, 344 kg », with a mark when the aircraft would be too heavy with it. */
function lineFor(type, load, station) {
  return clsid => {
    const { massKg } = weaponInfo(loadTables(), clsid) ?? {},
      mass = massOf(type, { ...load, pylons: { ...load.pylons, [station]: clsid } });
    const words = [weaponName(clsid) + sideOf(clsid), Number.isFinite(massKg) && kilos(massKg),
      mass && mass.massKg > mass.maxKg && `⚠ ${t('load.heavy.short')}`];
    return { value: clsid, label: words.filter(Boolean).join(', ') };
  };
}

const sideOf = clsid => {
  const side = /left/i.test(clsid) || /_L\}?$/.test(clsid) ? 'left' : /right/i.test(clsid) || /_R\}?$/.test(clsid) ? 'right' : null;
  return side ? ` (${t(`load.side.${side}`)})` : '';
};

/** The weapons in their families. Two that DCS calls the same way are told apart by a number. */
function byFamily(weapons, line) {
  const named = new Map(), lines = weapons.map(clsid => ({ ...line(clsid), family: familyOf(clsid) }));
  for (const one of lines) {
    const n = (named.get(one.label) ?? 0) + 1;
    named.set(one.label, n);
    if (n > 1) one.label = `${one.label} (${n})`;
  }
  return [...FAMILIES.map(([name]) => name), 'others'].map(name => ({ group: t(`load.family.${name}`),
    options: lines.filter(({ family }) => family === name).sort((a, b) => a.label.localeCompare(b.label)) }))
    .filter(({ options }) => options.length);
}
