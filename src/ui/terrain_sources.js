/** What a terrain was drawn from: its file says it in English, and a sentence that we know is said in the language of the page. */
import { el } from './dom.js';
import { t } from './i18n.js';

/** The sentence of the file, the key of ours, and the names of what it holds, in their order. */
const KNOWN = [
  [/^Drawn from DCS World, Eagle Dynamics SA\. Non-commercial use\.$/, 'credits', []],
  [/^DCS F10 map files \((.+)\), DCS (\S+)$/, 'files', ['files', 'version']],
  [/^DCS World (\S+) mission editor \(Eagle Dynamics\): airfields, runways, tower radios, beacons and parking stands; non-commercial use$/,
    'editor', ['version']],
  [/^DCS World taxiway files \(\.rn5\)$/, 'taxiways', []],
  [/^DCS World road file (\S+\.rn4), sha256 ([0-9a-f]+)$/, 'gameRoads', ['file', 'sha256']],
  [/^DCS F10 map tiles, zoom (\d+)$/, 'tiles', ['zoom']],
  [/^DCS F10 map tiles, zooms (\d+) and (\d+)$/, 'tilesOfTwo', ['one', 'two']],
  [/^DCS relief tiles, zoom (\d+)$/, 'relief', ['zoom']],
  [/^Relief: contour lines of the DCS F10 map, zoom (\d+), to about (\d+) m, set on those of the world$/, 'drawnRelief',
    ['zoom', 'metres']],
  [/^Relief: the shade and the contour lines of a basemap of the world, to about (\d+) m$/, 'shadedRelief', ['metres']],
  [/^Parking stands inside the footprint of a hardened, covered, .+ of the DCS mission editor \(footprints learned from the stands\)$/,
    'shelters', []],
  [/^Airfields, runways and parking stands: pydcs (\S+) \(LGPL-3\.0-or-later\)$/, 'pydcs', ['version']],
  [/^Airfields, runways and parking stands: dcs-retribution\/pydcs, commit (\S+) \(LGPL-3\.0\)$/, 'retribution', ['commit']],
  [/^Names of the places: © OpenStreetMap contributors \(ODbL 1\.0\)$/, 'names', []],
  [/^Open sea: 1:10m coastline of Natural Earth \(public domain\)$/, 'coast', []],
];

/** Is the relief that of the real world, and not the one of the game? @param {string[]} sources  those of a terrain */
export const hasWorldRelief = sources => sources.some(source => KNOWN.find(([pattern]) => pattern.test(source))?.[1] === 'shadedRelief');

/** @param {string} text @param {string} [tag] @returns {HTMLElement} */
export function sourceLine(text, tag = 'p') {
  for (const [pattern, key, names] of KNOWN) {
    const found = pattern.exec(text);
    if (found) return el(tag, {}, t(`source.${key}`, Object.fromEntries(names.map((name, i) => [name, found[i + 1]]))));
  }
  return el(tag, { lang: 'en' }, text);
}
