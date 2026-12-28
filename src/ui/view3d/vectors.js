/** Vectors of three numbers and matrices of sixteen, by columns as WebGL reads them. */

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const times = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = a => Math.hypot(a[0], a[1], a[2]);
export const unit = a => times(a, 1 / (length(a) || 1));
export const between = (a, b, share) => add(a, times(minus(b, a), share));
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const mix = (a, b, share) => a + (b - a) * share;
export const RADIANS = Math.PI / 180;

/** The direction of a heading, and of an angle above the horizon, in the frame of the view: x east, y up, z south. */
export const towards = (heading, above = 0) => [Math.sin(heading) * Math.cos(above), Math.sin(above), -Math.cos(heading) * Math.cos(above)];

export function multiply(a, b) {
  const out = new Float32Array(16);
  for (let column = 0; column < 16; column += 4) {
    for (let row = 0; row < 4; row++) {
      out[column + row] = a[row] * b[column] + a[row + 4] * b[column + 1] + a[row + 8] * b[column + 2] + a[row + 12] * b[column + 3];
    }
  }
  return out;
}

/** What an eye sees that looks in a direction. */
export function looking(eye, direction) {
  const right = unit(cross(direction, [0, 1, 0])), up = cross(right, direction);
  return new Float32Array([right[0], up[0], -direction[0], 0, right[1], up[1], -direction[1], 0, right[2], up[2], -direction[2], 0,
    -dot(right, eye), -dot(up, eye), dot(direction, eye), 1]);
}

/**
 * @param {number} tangent  of half the height of the field of view
 * @param {number} aside    how far to the right of the middle one looks, in halves of the width
 * @param {number} lift     how far above it, in halves of the height
 */
export const perspective = (tangent, widthToHeight, near, far, aside, lift) => new Float32Array([1 / tangent / widthToHeight, 0, 0, 0,
  0, 1 / tangent, 0, 0, -aside, -lift, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);

/** A box without perspective, for the light of the sun: `half` its half width, `deep` its half depth. */
export const parallel = (half, deep) => new Float32Array([1 / half, 0, 0, 0, 0, 1 / half, 0, 0, 0, 0, -1 / deep, 0, 0, 0, 0, 1]);
