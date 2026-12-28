/** Plane geometry in the frame of a DCS map: x north, y east, metres; headings clockwise from north. */

const TURN = 2 * Math.PI;

/** Degrees in [0, 360), without the noise of the conversion. */
export function degrees(radians) {
  return normalDeg(Math.round(normalDeg(radians * (180 / Math.PI)) * 1e6) / 1e6);
}

/** The same direction, in [0, 360). */
export function normalDeg(deg) {
  const rest = deg % 360;
  return rest < 0 ? rest + 360 : rest || 0;
}

/** Radians in [0, 2π): the only form that every part of DCS reads. */
export function radians(deg) {
  const angle = normalDeg(deg) * (Math.PI / 180);
  return angle < TURN ? angle : 0;
}

export function distance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** The heading from one point to another, in degrees. */
export function headingTo(from, to) {
  return normalDeg(Math.atan2(to.y - from.y, to.x - from.x) * (180 / Math.PI));
}

/** The point at `ahead` metres in the heading and `right` metres to its right. */
export function offset({ x, y }, headingDeg, ahead, right = 0) {
  const a = headingDeg * (Math.PI / 180),
    cos = Math.cos(a),
    sin = Math.sin(a);
  return { x: x + ahead * cos - right * sin, y: y + ahead * sin + right * cos };
}

/** The point turned around a pivot. */
export function turn(point, pivot, byDeg) {
  return offset(pivot, byDeg, point.x - pivot.x, point.y - pivot.y);
}

export function centre(points) {
  const n = points.length;
  return { x: points.reduce((sum, p) => sum + p.x, 0) / n, y: points.reduce((sum, p) => sum + p.y, 0) / n };
}

/** The points every `step` metres from one point to another, both ends included. */
export function along(from, to, step) {
  const parts = Math.max(1, Math.ceil(distance(from, to) / step));
  return Array.from({ length: parts + 1 }, (_, i) => ({
    x: from.x + ((to.x - from.x) * i) / parts,
    y: from.y + ((to.y - from.y) * i) / parts,
  }));
}

/** The length of a broken line. */
export const pathLength = (points) => points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0);

/** How far along the segment a-b a circle begins, 0 when a is in it; null when the segment stays outside. */
export function entryInCircle(a, b, centre, radiusM) {
  if (distance(a, centre) < radiusM) return 0;
  if (!lengthInCircle(a, b, centre, radiusM)) return null;
  const length = distance(a, b);
  const middle = ((centre.x - a.x) * (b.x - a.x) + (centre.y - a.y) * (b.y - a.y)) / length;
  const off = distance(centre, { x: a.x + (b.x - a.x) * middle / length, y: a.y + (b.y - a.y) * middle / length });
  return middle - Math.sqrt(radiusM * radiusM - off * off);
}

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
