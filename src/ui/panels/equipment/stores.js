/** What hangs under a station, seen from the front: a sign for each family of weapons, in the units of the drawings. */
import { shape } from '../../dom.js';
import { familyOf } from './pylons.js';
import { shortName } from './weapon_names.js';

const ring = (x, y, r) => shape('circle', { cx: x, cy: y, r });
const dot = (x, y, r) => shape('circle', { cx: x, cy: y, r, class: 'mg-full' });
const line = d => shape('path', { d });
/** Fins, from the body out: straight up and across, or at 45 degrees. */
const fins = (x, y, from, to, isTurned) => line([0, 1, 2, 3].map(i => {
  const angle = (i + (isTurned ? .5 : 0)) * Math.PI / 2, [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  return `M${(x + dx * from).toFixed(2)} ${(y + dy * from).toFixed(2)}L${(x + dx * to).toFixed(2)} ${(y + dy * to).toFixed(2)}`;
}).join(''));

/** By family: how far a body goes from its middle, and what is drawn there. */
const BODIES = {
  bombs: { r: 5, draw: (x, y) => [ring(x, y, 4.2), dot(x, y, 1.2)] },
  missiles: { r: 6.5, draw: (x, y) => [fins(x, y, 3.2, 6.5, true), ring(x, y, 3.2)] },
  airToAir: { r: 6.5, draw: (x, y) => [fins(x, y, 2.2, 6.5, false), ring(x, y, 2.2)] },
  rockets: { r: 7, draw: (x, y) => [ring(x, y, 7), dot(x, y, 1.1),
    ...[0, 1, 2, 3, 4, 5].map(i => dot(x + 4 * Math.cos(i * Math.PI / 3), y + 4 * Math.sin(i * Math.PI / 3), 1.1))] },
  tanks: { r: 9, draw: (x, y) => [ring(x, y, 9), line(`M${x - 5.5} ${y - 2.5}A6 6 0 0 1 ${x - .5} ${y - 6}`)] },
  pods: { r: 6, draw: (x, y) => [ring(x, y, 6), ring(x, y + 1, 2.8)] },
  guns: { r: 4.5, draw: (x, y) => [ring(x, y, 4.5), dot(x, y, 2)] },
  others: { r: 4.5, draw: (x, y) => [line(`M${x - 4.5} ${y - 4.5}h9v9h-9z`)] },
};

/** Where the bodies go under the station: one, two side by side, three as on a rack, four in two rows. What is behind is not seen. */
const PLACES = [[[0, 1]], [[-1, 1], [1, 1]], [[-1, 1], [1, 1], [0, 2.7]], [[-1, 1], [1, 1], [-1, 3], [1, 3]]];

/** @param {string} clsid @param {number} x @param {number} y  the place of the station @returns {SVGGElement} */
export function storeAt(clsid, x, y) {
  const { r, draw } = BODIES[familyOf(clsid)], n = Math.min(3, Math.max(1, shortName(clsid).n));
  return shape('g', { class: 'mg-store' }, ...PLACES[n - 1].flatMap(([right, down]) => draw(x + right * r, y + down * r)));
}

/** The same sign alone, for a button. */
export function storeSign(clsid) {
  const sign = storeAt(clsid, 0, 0);
  return shape('svg', { viewBox: '-14 -2 28 26', class: 'mg-store-sign', 'aria-hidden': 'true' }, sign);
}
