/**
 * What is drawn on the map of the page, kept with an ensemble (src/core/ensembles.js) and drawn again elsewhere, on any map of DCS. A
 * drawing knows degrees on the globe; an ensemble knows metres from its middle. What is turned is turned on the plane of DCS, as its groups.
 *
 * @typedef {{ x: number, y: number, headingDeg: number }} At
 */
import { distance, normalDeg, offset } from '../core/geo.js';
import { placeAt } from '../core/ensembles.js';
import { placesOf } from './drawn_places.js';
import { drawingsOf, gridHeading, isSound } from './f10.js';
import { fromLatLon, hasProjection, toLatLon } from './projection.js';

/**
 * The layers of the page, each with only what is whole in a circle; what nobody sees on the map is not taken.
 * @param {import('../core/state.js').State} state @param {{ x: number, y: number, radiusM: number }} circle
 * @returns {{ name: string, to: string | null, items: object[] }[]}
 */
export function drawnWithin({ theatre, meta: { drawings } }, circle) {
  if (!hasProjection(theatre)) return [];
  const isIn = (item) => {
    if (!isSound(item)) return false;
    const { lat, lon } = item, places = drawingsOf(theatre, item).flatMap(placesOf);
    const all = places.length ? places : lat === undefined ? [] : [fromLatLon(theatre, { lat, lon })];
    return all.length > 0 && all.every((place) => distance(place, circle) <= circle.radiusM);
  };
  return drawings.filter(({ visible }) => visible !== false)
    .map(({ name = '', to = null, items }) => ({ name, to, items: items.filter(isIn) })).filter(({ items }) => items.length);
}

/** These layers with their places in metres from a middle. */
export function fromMiddle(theatre, middle, layers) {
  const spot = (lat, lon) => {
    const { x, y } = fromLatLon(theatre, { lat, lon });
    return { ahead: round(x - middle.x), right: round(y - middle.y) };
  };
  const moved = ({ lat, lon, lat2, lon2, points, brg, ...item }) => ({ ...item,
    ...(lat !== undefined && { at: spot(lat, lon) }), ...(lat2 !== undefined && { at2: spot(lat2, lon2) }),
    ...(points && { spots: points.map(([a, b]) => spot(a, b)) }),
    ...(brg !== undefined && { headingDeg: fine(gridHeading(theatre, { lat, lon }, brg)) }) });
  return layers.map((layer) => ({ ...layer, items: layer.items.map(moved) }));
}

const round = (number) => Math.round(number * 10) / 10, fine = (deg) => Math.round(deg * 1000) / 1000;
const isSpot = (spot) => Number.isFinite(spot?.ahead) && Number.isFinite(spot?.right);

/**
 * The layers of an ensemble, as the page draws them around a place. What comes damaged from a file is left out.
 * @param {string} theatre @param {(what: 'layer' | 'item') => string} newId
 * @returns {(layers: { name: string, to: string | null, items: object[] }[], at: At) => object[]}
 */
export const layersAt = (theatre, newId) => (layers, at) => {
  if (!hasProjection(theatre)) return [];
  const pair = (spot) => {
    const { lat, lon } = toLatLon(theatre, placeAt(at, spot));
    return [lat, lon];
  };
  const drawn = ({ at: spot, at2, spots, headingDeg, id, ...item }) => {
    if ([spot, at2, ...(Array.isArray(spots) ? spots : [])].some((one) => one !== undefined && !isSpot(one))) return null;
    const [lat, lon] = spot ? pair(spot) : [], [lat2, lon2] = at2 ? pair(at2) : [];
    const brg = headingDeg !== undefined && spot && trueOf(theatre, { lat, lon }, headingDeg + at.headingDeg);
    const made = { ...item, id: newId('item'), ...(spot && { lat, lon }), ...(at2 && { lat2, lon2 }),
      ...(spots && { points: spots.map(pair) }), ...(brg !== false && { brg }) };
    return isSound(made) ? made : null;
  };
  return layers.map(({ name, to, items }) => ({ id: newId('layer'), name, to, visible: true, source: { kind: 'drawn' },
    items: items.map(drawn).filter(Boolean) })).filter(({ items }) => items.length);
};

/** The true heading that goes that way on the plane of DCS, whose north is not that of the globe. */
const trueOf = (theatre, place, gridDeg) => fine(normalDeg(gridDeg - gridHeading(theatre, place, 0)));

/** Where each of these drawings goes, for a picture: lists of places, one for each. */
export const outlinesOf = (theatre, layers) => layers.flatMap(({ items }) => items.flatMap((item) => drawingsOf(theatre, item))
  .filter(({ kind }) => kind !== 'text')
  .map(({ points, pos, radiusM, kind }) => {
    const around = points ?? Array.from({ length: 33 }, (_, i) => offset(pos, i * 11.25, radiusM));
    return kind === 'area' ? [...around, around[0]] : around;
  }));
