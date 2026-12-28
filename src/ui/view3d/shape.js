/**
 * The brush that the models are made with: boxes, tubes and wings, in metres, from the middle of the unit on the ground. A point is
 * [ahead, up, right]. No DOM.
 */
import { RADIANS, add, cross, dot, length, minus, times, unit } from './vectors.js';

/**
 * What a face is painted with: [kind, shade]. The kind is 0 for the colour of the side, 1 for a grey, 2 for sand; between 0 and 1, the
 * colour of the side goes towards the grey.
 */
export const SIDE = [0, 1];
export const SIDE_DARK = [0, 0.66];
export const SIDE_LIGHT = [0.42, 0.92];
export const RUBBER = [1, 0.13];
export const GLASS = [1, 0.1];
export const METAL = [1, 0.42];
export const CONCRETE = [1, 0.55];
export const WHITE = [1, 0.93];
export const SAND = [2, 0.95];

/** The numbers of a vertex: its place, its normal, its place on its face (for the line along the edges), its paint. */
export const VERTEX_NUMBERS = 10;

const TURNING = 0.03;                          // how close to a square
const CORNER_ORDER = [0, 1, 2, 0, 2, 3];
const middleOf = points => times(points.reduce(add), 1 / points.length);

export class Shape {
  constructor() {
    this.vertices = [];
    this.barrels = new Set();                  // the vertices of the barrels, by the place of their first number
    this.inBarrel = false;
    this.tilt = null;
  }

  /** How high it stands. */
  get heightM() {
    return this.reach(1)[1];
  }

  /** The least and the most of a coordinate: 0 to the right, 1 up, 2 behind. */
  reach(axis, withBarrels = true) {
    const { vertices, barrels } = this;
    let [least, most] = [Infinity, -Infinity];
    for (let i = 0; i < vertices.length; i += VERTEX_NUMBERS) {
      if (!withBarrels && barrels.has(i)) continue;
      least = Math.min(least, vertices[i + axis]);
      most = Math.max(most, vertices[i + axis]);
    }
    return [least, most];
  }

  /**
   * Stretches what was drawn to the box that DCS gives. As in DCS, a barrel goes past the box, unless `withBarrels`.
   * @param {[number, number, number, number, number]} box  how far it goes ahead, behind, to the right, to the left, and up
   */
  fit([ahead, behind, right, left, up], withBarrels) {
    const reaches = [0, 1, 2].map(axis => this.reach(axis, withBarrels)), sizes = reaches.map(([least, most]) => most - least);
    const box = [[-left, right], [0, up], [-ahead, behind]], scales = box.map(([least, most], axis) => (most - least) / sizes[axis]);
    if (Math.abs(right + left - ahead - behind) < TURNING * (right + left)) {
      // a square box is the room that something needs to turn: the model keeps its proportions in it
      scales[0] = scales[2] = (right + left) / Math.max(sizes[0], sizes[2]);
    }
    const middles = [0, 1, 2].map(axis => [box[axis], reaches[axis]].map(([least, most]) => (least + most) / 2));
    for (let i = 0; i < this.vertices.length; i += VERTEX_NUMBERS) {
      const normal = [0, 1, 2].map(axis => this.vertices[i + 3 + axis] / scales[axis]), long = Math.hypot(...normal);
      for (let axis = 0; axis < 3; axis++) {
        const [to, from] = middles[axis];
        this.vertices[i + axis] = to + (this.vertices[i + axis] - from) * scales[axis];
        this.vertices[i + 3 + axis] = normal[axis] / long;
      }
    }
  }

  /** Half the longest side of what was drawn, seen from above; at least that of a man. */
  get radiusM() {
    const { vertices } = this;
    let most = 0.9;
    for (let i = 0; i < vertices.length; i += VERTEX_NUMBERS) most = Math.max(most, Math.hypot(vertices[i], vertices[i + 2]));
    return most;
  }

  /** What `draw` draws is raised by an angle around a point: a tube on its carriage. */
  raised(ahead, up, degrees, draw) {
    this.tilt = { ahead, up, cos: Math.cos(degrees * RADIANS), sin: Math.sin(degrees * RADIANS) };
    draw();
    this.tilt = null;
  }

  /** A face of four corners, turned away from `inside`. `edges`: where the face is across, when it is a strip of something round. */
  face(paint, corners, inside, edges = null) {
    let normal = cross(minus(corners[1], corners[0]), minus(corners[3], corners[0]));
    if (length(normal) < 1e-9) normal = cross(minus(corners[2], corners[1]), minus(corners[3], corners[1]));
    normal = unit(normal);
    const outwards = dot(normal, minus(middleOf(corners), inside)) >= 0;
    if (!outwards) normal = times(normal, -1);
    // seen from outside, every face turns the same way
    for (const i of outwards ? CORNER_ORDER : [...CORNER_ORDER].reverse()) {
      const across = edges ? edges[i >> 1] : i === 1 || i === 2 ? 1 : 0;
      this.vertex(this.turned(corners[i], true), this.turned(normal, false), [across, edges ? 0.5 : i > 1 ? 1 : 0], paint);
    }
  }

  turned([ahead, up, right], moved) {
    if (!this.tilt) return [ahead, up, right];
    const { cos, sin } = this.tilt, from = moved ? this.tilt : { ahead: 0, up: 0 };
    return [from.ahead + cos * ahead - sin * up, from.up + sin * ahead + cos * up, right];
  }

  vertex([ahead, up, right], [toAhead, toUp, toRight], onFace, paint) {
    if (this.inBarrel) this.barrels.add(this.vertices.length);
    this.vertices.push(right, up, -ahead, toRight, toUp, -toAhead, ...onFace, ...paint);
  }

  /** A solid between two faces of four corners each. */
  solid(paint, low, high) {
    const inside = middleOf([...low, ...high]);
    this.face(paint, low, inside);
    this.face(paint, high, inside);
    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      this.face(paint, [low[i], low[next], high[next], high[i]], inside);
    }
  }

  /**
   * A box from back to front, from bottom to top, from left to right.
   * @param {{ front?: number, back?: number, sides?: number }} [slopes]  how much shorter its top is, at each end and on each side
   */
  box(paint, [back, front], [bottom, top], [left, right], { front: atFront = 0, back: atBack = 0, sides = 0 } = {}) {
    this.solid(paint, [[back, bottom, left], [front, bottom, left], [front, bottom, right], [back, bottom, right]],
      [[back + atBack, top, left + sides], [front - atFront, top, left + sides], [front - atFront, top, right - sides],
        [back + atBack, top, right - sides]]);
  }

  /** A box that sits in the middle, `half` its half width. */
  block(paint, length, height, half, slopes) {
    this.box(paint, length, height, [-half, half], slopes);
  }

  /** The same box on the right and on the left. */
  pair(paint, length, height, [near, far], slopes) {
    this.box(paint, length, height, [near, far], slopes);
    this.box(paint, length, height, [-far, -near], slopes);
  }

  /** A round bar from one point to another, as thick at each end as asked. */
  bar(paint, from, to, [radius, radiusAtEnd = radius], { sides = 10, open = false } = {}) {
    const along = unit(minus(to, from)), across = unit(cross(along, Math.abs(along[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const over = cross(along, across), inside = middleOf([from, to]);
    const rim = (centre, r, k) => {
      const angle = (k + 0.5) / sides * 2 * Math.PI;
      return add(centre, add(times(across, r * Math.cos(angle)), times(over, r * Math.sin(angle))));
    };
    for (let k = 0; k < sides; k++) {
      const next = k + 1;
      const strip = [rim(from, radius, k), rim(from, radius, next), rim(to, radiusAtEnd, next), rim(to, radiusAtEnd, k)];
      this.face(paint, strip, inside, [0, 1]);
      if (open) continue;
      for (const [centre, r] of [[from, radius], [to, radiusAtEnd]]) {
        if (r > 0.03) this.face(paint, [centre, rim(centre, r, k), rim(centre, r, next), centre], inside, [0.5, 0.5]);
      }
    }
  }

  /** The same bar on the right and on the left. */
  bars(paint, from, to, radii, how) {
    for (const side of [1, -1]) this.bar(paint, [from[0], from[1], side * from[2]], [to[0], to[1], side * to[2]], radii, how);
  }

  /** A bar that stands. */
  post(paint, ahead, right, [bottom, top], radii, how) {
    this.bar(paint, [ahead, bottom, right], [ahead, top, right], radii, how);
  }

  /** The barrel of a gun. */
  barrel(ahead, up, right, degrees, lengthM, radius) {
    this.inBarrel = true;
    this.raised(ahead, up, degrees, () => this.bar(RUBBER, [0, 0, right], [lengthM, 0, right], [radius, radius * 0.8], { sides: 8 }));
    this.inBarrel = false;
  }

  /** Two wings: the outline of the right one, [ahead, right] by [ahead, right]. */
  wings(paint, outline, up, thick) {
    for (const side of [1, -1]) {
      this.solid(paint, outline.map(([ahead, right]) => [ahead, up, side * right]),
        outline.map(([ahead, right]) => [ahead, up + thick, side * right]));
    }
  }
}
