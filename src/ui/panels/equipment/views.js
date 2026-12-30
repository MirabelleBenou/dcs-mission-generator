/**
 * The front views of the aircraft, drawn by Goldwolf: the build takes them from Mission Plan and packs them; one is unpacked the first time
 * that it is shown. What the author asks is in assets/views/LICENSE.md, and the window that shows them says his name.
 *
 * @typedef {{ drawing: string, width: number, height: number, stations: Record<string, { x: number, y: number }> }} View
 *   `stations`: where each one hangs, in the units of the drawing; those that cannot be seen from the front are not there
 */
import { stationsOf } from '../../../core/loadouts.js';
import { loadTables } from '../../../core/tables.js';

/** Drawn under another name of DCS: the same airframe from the front, and the same numbers for its stations. */
const SAME = {
  'F-14A-135-GR-Early': 'F-14A-135-GR', 'F-14A-95-GR': 'F-14A-135-GR', 'F-14BU': 'F-14B', 'F-5E': 'F-5E-3', 'F-5E-3_FC': 'F-5E-3',
  'F-86F_FC': 'F-86F Sabre', 'MiG-15bis_FC': 'MiG-15bis', 'MiG-29G': 'MiG-29A', 'MiG-29 Fulcrum': 'MiG-29A',
};
const drawnAs = type => SAME[type] ?? (type.startsWith('Mirage-F1') ? 'Mirage-F1EE' : type);

/** @param {string} type @returns {View | null} */
export function viewOf(type) {
  const { types = {} } = globalThis.MG_VIEWS ?? {}, view = Object.hasOwn(types, type) ? types[type] : types[drawnAs(type)];
  if (!view) return null;
  const has = new Set((stationsOf(loadTables(), type) ?? []).map(({ station }) => station)), [width, height] = view.size;
  const stations = Object.entries(view.stations).filter(([station]) => has.has(station)).map(([station, [x, y]]) => [station, { x, y }]);
  return { drawing: view.drawing, width, height, stations: Object.fromEntries(stations) };
}

const unpacked = new Map();

async function unpack(name) {
  const bytes = Uint8Array.from(atob(globalThis.MG_VIEWS.drawings[name]), letter => letter.charCodeAt(0));
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
  unpacked.set(name, new DOMParser().parseFromString(text, 'image/svg+xml').documentElement);
}

/** Puts the drawing in an element, at once when it was shown before. @param {View} view @param {HTMLElement} element */
export function drawInto({ drawing }, element) {
  const put = () => {
    const svg = document.importNode(unpacked.get(drawing), true);
    for (const name of ['width', 'height']) svg.removeAttribute(name);
    svg.setAttribute('aria-hidden', 'true');
    element.prepend(svg);
  };
  if (unpacked.has(drawing)) put();
  else unpack(drawing).then(put);
}

const NEAR = .02;                                          // of the width and of the height: the drawings were traced by hand

/** The station of the other wing: at the same distance from the middle, at the same height. @param {View} view @returns {string | null} */
export function mirrorOf({ width, height, stations }, station) {
  const here = stations[station];
  if (!here) return null;
  const [closest] = Object.entries(stations).filter(([other]) => other !== station)
    .map(([other, { x, y }]) => ({ other, dx: Math.abs(width - here.x - x) / width, dy: Math.abs(here.y - y) / height }))
    .filter(({ dx, dy }) => dx <= NEAR && dy <= NEAR).sort((a, b) => a.dx - b.dx);
  return closest?.other ?? null;
}
