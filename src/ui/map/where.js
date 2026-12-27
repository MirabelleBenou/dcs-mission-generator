/** Where the things of a mission are on the map. Kept as long as the thing does not change: a view of the core is another object then. */
import { leaflet, map, toDcs, toLatLng } from '../rp.js';

const known = new WeakMap();

/**
 * @param {{ x: number, y: number }} thing  a view of src/core, or any object that does not change
 * @returns {{ at: Object, x: number, y: number }}  its Leaflet position, and its place in pixels at zoom 0
 */
export function where(thing) {
  let place = known.get(thing);
  if (!place) {
    const at = toLatLng(thing), { x, y } = leaflet().CRS.EPSG3857.latLngToPoint(at, 0);
    place = { at, x, y };
    known.set(thing, place);
  }
  return place;
}

/** Pixels of the map at the current zoom for one pixel at zoom 0. */
export const scale = () => 2 ** map().getZoom();

/** What is in sight, with a margin around it, in pixels at zoom 0. @param {number} marginPx */
export function sight(marginPx) {
  const { min, max } = map().getPixelBounds(), by = scale();
  return { left: (min.x - marginPx) / by, top: (min.y - marginPx) / by, right: (max.x + marginPx) / by, bottom: (max.y + marginPx) / by };
}

export const inside = ({ left, top, right, bottom }, { x, y }) => x >= left && x <= right && y >= top && y <= bottom;

/** Is any part of this circle or of this line in the frame? Said of the box around the points: a few too many do no harm. */
export function touches({ left, top, right, bottom }, points) {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return maxX >= left && minX <= right && maxY >= top && minY <= bottom;
}

/** Pixels on the screen for a metre of the ground, around a point. */
export function pixelsPerMetre(point) {
  const from = where(point), to = leaflet().CRS.EPSG3857.latLngToPoint(toLatLng({ x: point.x + 1000, y: point.y }), 0);
  return Math.hypot(to.x - from.x, to.y - from.y) * scale() / 1000;
}

/** The angle on the screen of the north of DCS, at a point: its grid leans on ours by a degree or two. */
export function northDeg(point) {
  const from = where(point), to = leaflet().CRS.EPSG3857.latLngToPoint(toLatLng({ x: point.x + 1000, y: point.y }), 0);
  return Math.atan2(to.x - from.x, from.y - to.y) * 180 / Math.PI;
}

/** The place in the map of a pointer event, in DCS metres. @param {{ clientX: number, clientY: number }} event */
export const pointUnder = event => toDcs(map().mouseEventToLatLng(event));

/** The point that is some pixels away from another on the screen: to the right and down. */
export function movedOnScreen(point, right, down) {
  const spot = map().latLngToContainerPoint(toLatLng(point));
  return toDcs(map().containerPointToLatLng(spot.add([right, down])));
}
