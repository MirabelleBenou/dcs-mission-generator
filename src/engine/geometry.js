/** What the generator needs beyond the plane geometry of the core. Headings are in degrees, clockwise from north. */

import { distance, headingTo, normalDeg, offset } from '../core/geo.js';

/** Smallest angle between two headings, 0 to 180. */
export const angleBetween = (a, b) => Math.abs(normalDeg(a - b + 180) - 180);

/** The point reached from p along a heading. */
export const travel = (p, headingDeg, distanceM) => offset(p, headingDeg, distanceM);

/** Metres to the nearest centimetre: more than DCS can show, and a text that does not change. */
export const roundM = (value) => Math.round(value * 100) / 100;

/** A heading to the nearest tenth of a degree, in [0, 360[. */
export const roundDeg = (deg) => (Math.round(normalDeg(deg) * 10) % 3600) / 10;

/** Point and heading at a distance along a polyline; the ends are not passed. */
export function alongPath(points, distanceM) {
  let left = distanceM;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const length = distance(a, b);
    if (length > 0 && (left <= length || i === points.length - 1)) {
      const share = Math.min(1, Math.max(0, left / length));
      return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share, headingDeg: headingTo(a, b) };
    }
    left -= length;
  }
  return { x: points[0].x, y: points[0].y, headingDeg: 0 };
}

export const pathLength = (points) => points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0);

/** Length of the part of the segment a-b inside a circle. */
export function lengthInCircle(a, b, centre, radiusM) {
  const length = distance(a, b);
  if (length === 0) return 0;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const middle = (centre.x - a.x) * ux + (centre.y - a.y) * uy;
  const off = Math.hypot(a.x + ux * middle - centre.x, a.y + uy * middle - centre.y);
  if (off >= radiusM) return 0;
  const half = Math.sqrt(radiusM * radiusM - off * off);
  return Math.max(0, Math.min(length, middle + half) - Math.max(0, middle - half));
}
