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

/** The length of each leg of a polyline, that of its first point being 0: whoever goes along it many times measures it once. */
export const legsM = (points) => points.map((p, i) => (i ? distance(points[i - 1], p) : 0));

/** Point and heading at a distance along a polyline; the ends are not passed. `lengths`: those of `legsM`, when they are known. */
export function alongPath(points, distanceM, lengths = null) {
  let left = distanceM;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const length = lengths ? lengths[i] : distance(a, b);
    if (length > 0 && (left <= length || i === points.length - 1)) {
      const share = Math.min(1, Math.max(0, left / length));
      return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share, headingDeg: headingTo(a, b) };
    }
    left -= length;
  }
  return { x: points[0].x, y: points[0].y, headingDeg: 0 };
}

/** The start of a polyline, cut at a distance along it. */
export function startOfPath(points, distanceM) {
  const kept = [points[0]];
  let left = distanceM;
  for (let i = 1; i < points.length; i++) {
    const length = distance(points[i - 1], points[i]);
    if (left <= length) return [...kept, alongPath([points[i - 1], points[i]], left)].map(({ x, y }) => ({ x, y }));
    left -= length;
    kept.push(points[i]);
  }
  return kept;
}

/** Points along a polyline, no further apart than a step; both ends are in. */
export function samplesOf(points, stepM) {
  const samples = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const count = Math.max(1, Math.ceil(distance(a, b) / stepM));
    for (let k = 1; k <= count; k++) samples.push({ x: a.x + (b.x - a.x) * k / count, y: a.y + (b.y - a.y) * k / count });
  }
  return samples;
}

/** Distance from a point to the nearest point of a polyline. */
export function distanceToPath(p, points) {
  let nearest = Infinity;
  for (let i = 1; i < points.length; i++) {
    // it is asked millions of times: nothing is made here that has to be thrown away
    const a = points[i - 1], b = points[i], dx = b.x - a.x, dy = b.y - a.y;
    const share = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    nearest = Math.min(nearest, Math.hypot(a.x + dx * share - p.x, a.y + dy * share - p.y));
  }
  return nearest;
}

/** Is a polyline that near to this point? It is known at the first leg that is. */
export function isNearPath({ x, y }, points, metres) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = b.x - a.x, dy = b.y - a.y;
    const share = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const [alongX, alongY] = [a.x + dx * share - x, a.y + dy * share - y];
    if (Math.abs(alongX) < metres && Math.abs(alongY) < metres && Math.hypot(alongX, alongY) < metres) return true;
  }
  return false;
}

/** Where two segments cross, or null. Two that only share an end do not cross. */
export function crossingOf([a, b], [c, d]) {
  const [rx, ry, sx, sy] = [b.x - a.x, b.y - a.y, d.x - c.x, d.y - c.y];
  const det = rx * sy - ry * sx;
  if (det === 0) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / det;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / det;
  const isInside = (share) => share > 1e-6 && share < 1 - 1e-6;
  return isInside(t) && isInside(u) ? { x: a.x + rx * t, y: a.y + ry * t } : null;
}
