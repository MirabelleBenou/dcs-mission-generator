/** What a unit covers of the ground, seen from above: the outline of its model, at the size that DCS gives it. Pure. */
import { VERTEX_NUMBERS } from '../../view3d/shape.js';
import { shapeOf } from '../../view3d/units.js';

const outlines = new Map();

/**
 * @param {Object} tables @param {'vehicle'|'static'} category @param {string} type
 * @returns {{ points: [number, number][], radiusM: number }}  to the right and behind, in metres; `radiusM`: its furthest point
 */
export function footprintOf(tables, category, type) {
  const { key, vertices, radiusM } = shapeOf(tables, category, { type });
  if (!outlines.has(key)) {
    const points = [];
    for (let i = 0; i < vertices.length; i += VERTEX_NUMBERS) points.push([vertices[i], vertices[i + 2]]);
    outlines.set(key, { points: hullOf(points), radiusM });
  }
  return outlines.get(key);
}

/** The smallest convex outline that holds these points. */
export function hullOf(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turns = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const half = list => {
    const line = [];
    for (const point of list) {
      while (line.length > 1 && turns(line.at(-2), line.at(-1), point) <= 1e-9) line.pop();
      line.push(point);
    }
    return line.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}
