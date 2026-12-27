/**
 * What is in hand, with a line all around it: the whole site or the whole group in a full line; and, once a part of it is in hand, the
 * whole that it belongs to in a lighter one. The line can be touched: it is the whole.
 */
import { leaflet, map, overlay } from '../rp.js';
import { setOf } from '../sets.js';
import { INK, PAPER } from './look.js';
import { where } from './where.js';

const MARGIN_PX = 30;            // around each unit
const SPREAD_PX = 14;            // under it, the ring of the symbol says the same
const ARC = Array.from({ length: 16 }, (_, i) => [Math.cos(i * Math.PI / 8) * MARGIN_PX, Math.sin(i * Math.PI / 8) * MARGIN_PX]);
const FULL = [{ color: INK, weight: 7 }, { color: PAPER, weight: 3 }];
const LIGHT = [{ color: PAPER, weight: 4, opacity: 0.75 }, { color: INK, weight: 1.5, dashArray: '7 6' }];

/** @typedef {{ x: number, y: number }} Point  in pixels of the map, from its top left corner */

/** The shape that goes around these points, corner by corner. Pure: the tests run it in Node. @param {Point[]} points @returns {Point[]} */
export function around(points) {
  const all = points.flatMap(({ x, y }) => ARC.map(([right, down]) => ({ x: x + right, y: y + down })))
    .sort((a, b) => a.x - b.x || a.y - b.y);
  const half = list => list.reduce((line, point) => {
    while (line.length > 1 && !turnsLeft(line.at(-2), line.at(-1), point)) line.pop();
    return [...line, point];
  }, []).slice(0, -1);
  return [...half(all), ...half(all.reverse())];
}

const turnsLeft = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;

/**
 * The lines to draw: `{ grip, light, shape }`. `grip` says what a hand takes there: 'site 12', the site of this group, or 'whole 12', this
 * group.
 * @param {{ level: import('../held.js').Level, group: Object, inSite: boolean } | null} held  see heldBy()
 */
export function contoursOf(state, held) {
  if (!held) return [];
  const { level, group } = held, site = { grip: `site ${group.id}`, groups: setOf(state, group.id).members };
  const own = { grip: `whole ${group.id}`, groups: [group] };
  const wanted = { site: [site], group: [...(held.inSite ? [{ ...site, light: true }] : []), own], unit: [{ ...own, light: true }] }[level];
  return wanted.map(({ groups, ...line }) => ({ ...line, points: groups.flatMap(({ units }) => units).map(spotOf) }))
    .filter(({ points }) => spread(points) >= SPREAD_PX)
    .map(({ points, ...line }) => ({ ...line, shape: around(points) }));
}

/**
 * A line around each of the groups in hand, once one is close enough to tell their units apart.
 * @param {import('./things.js').Thing[]} things
 */
export const contoursOfMany = things => things.map(({ key, view }) => ({ grip: key, points: view.units.map(spotOf) }))
  .filter(({ points }) => spread(points) >= SPREAD_PX)
  .map(({ grip, points }) => ({ grip, shape: around(points) }));

const spotOf = thing => {
  const { x, y } = map().latLngToContainerPoint(where(thing).at);
  return { x, y };
};
const spread = points => Math.max(0, ...points.map(({ x, y }) => Math.hypot(x - points[0].x, y - points[0].y)));

export function contourLayer() {
  const lib = leaflet(), layer = overlay('contours', 604), { pane } = layer.options, drawn = new Map();
  layer.getPane().style.pointerEvents = 'none';
  const renderer = lib.svg({ pane, padding: 0.2 });
  const line = (at, style) => lib.polygon(at, { pane, renderer, interactive: false, fill: false, ...style }).addTo(layer);
  const put = (at, { grip, light }) => {
    const hand = line(at, { weight: 26, opacity: 0, className: 'mg-contour-hand' });
    hand.getElement().dataset.grip = grip;
    return [...(light ? LIGHT : FULL).map(style => line(at, { ...style, className: 'mg-contour' })), hand];
  };
  return {
    draw({ contours }) {
      const wanted = new Map(contours.map(contour => [`${contour.grip} ${Boolean(contour.light)}`, contour]));
      for (const [key, lines] of drawn) {
        if (wanted.has(key)) continue;
        lines.forEach(item => layer.removeLayer(item));
        drawn.delete(key);
      }
      for (const [key, contour] of wanted) {
        const at = contour.shape.map(({ x, y }) => map().containerPointToLatLng([x, y]));
        if (drawn.has(key)) drawn.get(key).forEach(item => item.setLatLngs(at));
        else drawn.set(key, put(at, contour));
      }
    },
  };
}
