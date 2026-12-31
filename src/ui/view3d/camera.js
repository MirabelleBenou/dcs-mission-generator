/**
 * Where the view is looked at from: around the table, or from a unit. No DOM: the clock and the size of the picture are given.
 */
import { AROUND_M, TABLE_M } from './ground.js';
import { footOf } from './units.js';
import {
  RADIANS, add, between, clamp, cross, dot, length, looking, minus, mix, multiply, perspective, times, towards, unit,
} from './vectors.js';

const HALF_M = TABLE_M / 2;
const BIG_M = 60;                                // from its middle to its end: larger than any vehicle or building
/** Half the side of the board on which the table lies, with its graduated edge. */
export const BOARD_M = HALF_M * 1.14;
export const EYE_OVER_UNIT_M = 3;
export const NARROW_PX = 620;

const CLEAR_AIR_M = 2800;                      // beyond, on the ground, what is seen melts into the haze
const FURTHEST_M = 100000;                     // from where the view was opened: beyond, the device counts too coarsely
const LEAST_DOWN = 0.05, MOST_SHARE = 2.5;     // a finger near the horizon holds the ground no further than that many times the middle
const LEVEL_SHARE = 0.5;                       // of the distance of the eye, over which it takes the height of the ground it slides over
const LEAST_FREE = 0.25;                       // of the height of the picture, whatever the words cover
const NEAREST_M = 22, FURTHEST_EYE_M = TABLE_M * 3.2;
const ALMOST_ALL = 0.92;                       // of how far the eye is to see the last corner of the board
const ALMOST_M = 0.002, TRIES = 5;             // how close to the finger the ground that it holds is brought, and in how many times

/**
 * @typedef {'table' | 'unit'} Mode
 *
 * @typedef {Object} Frame   what one picture is made from
 * @property {number[]} eye @property {number[]} direction @property {number[]} right @property {number[]} up
 * @property {number} tangent    of half the height of the field of view
 * @property {number} focalPx    how many pixels a thing of one metre has at one metre
 * @property {number} distanceM  from the eye to what it looks at
 * @property {number[]} target
 * @property {Float32Array} matrix
 * @property {number} outdoors   0 around the table, 1 from a unit, between the two on the way
 * @property {number} hazeM
 * @property {number} stretch    how much the heights are exaggerated
 * @property {number} width @property {number} height
 * @property {number} lift       how far above the middle of the picture one looks, in pixels
 * @property {[number, number]} table  x and z of the middle of the ground that is shown: it goes with the eye
 */

export class Camera {
  /** @param {{ ground: import('./ground.js').Ground, calm: () => boolean }} options  `calm`: the user wants no movement */
  constructor({ ground, calm }) {
    this.ground = ground;
    this.calm = calm;
    /** @type {Mode} */
    this.mode = 'table';
    this.unit = null;                          // the ViewUnit that the other mode is about
    this.width = this.height = 1;
    this.aside = this.lift = 0;                // from the middle of the picture to the middle of what the words leave of it, in pixels
    this.orbit = { x: 0, z: 0, y: ground.heightAt(0, 0), over: 0, heading: 0, tilt: 0.7, distanceM: TABLE_M };
    this.byHand = false;                       // a hand has moved or touched what is seen since the eye went somewhere by itself
    this.held = null;                          // the point of the ground that a hand holds, at its height
    this.look = { heading: 0, above: 0, fovDeg: 52 };
    this.wantedStretch = this.stretch = 1;
    this.journey = null;
    this.frame = null;
  }

  /**
   * The words leave another part of the picture: what one looks at is in its middle. What was shown comes along; but once a hand has been
   * there, the ground stays where that hand left it.
   * @returns {boolean}  is another picture needed?
   */
  leave(lift, aside = 0) {
    if (Math.abs(lift - this.lift) < 1 && aside === this.aside) return false;
    const before = this.middle, change = () => Object.assign(this, { lift, aside });
    if (this.byHand && this.mode === 'table' && !this.journey) this.holding(before, change, before);
    else change();
    return true;
  }

  /** @param {number} width @param {number} height @param {number} [aside]  how far to the right of the middle one looks, in pixels */
  resize(width, height, aside = 0) {
    const first = !this.frame;
    Object.assign(this, { width, height, aside });
    if (first) this.seeAll();
  }

  // ---- where the eye is

  get tableFovDeg() {
    return this.width < this.height ? Math.min(56, 36 / Math.sqrt(this.width / this.height)) : 36;
  }

  /** The point of the chosen unit that is looked for: the top of a vehicle, the shoulders of a man. */
  aim(unit = this.unit) {
    const { x, z, shape } = unit;
    return [x, footOf(unit, this.stretch) + Math.max(1.2, shape.heightM * 0.7), z];
  }

  /** @returns {{ eye: number[], target: number[], fovDeg: number, outdoors: number, hazeM: number, lift: number }} */
  pose() {
    return this.mode === 'unit' ? this.fromUnit() : this.fromAbove();
  }

  fromAbove() {
    const { x, y, z, heading, tilt, distanceM } = this.orbit, target = [x, y * this.stretch, z];
    const eye = this.overGround(minus(target, times(towards(heading, -tilt), distanceM)), 2);
    return { eye, target, fovDeg: this.tableFovDeg, outdoors: 0, hazeM: CLEAR_AIR_M, lift: this.lift };
  }

  fromUnit() {
    const { x, y, z, groundY, shape } = this.unit, { heading, above, fovDeg } = this.look;
    const eye = [x, footOf(this.unit, this.stretch) + shape.heightM + EYE_OVER_UNIT_M, z];
    const hazeM = CLEAR_AIR_M + 3 * (y - groundY);
    return { eye, target: add(eye, times(towards(heading, above), 100)), fovDeg, outdoors: 1, hazeM, lift: 0 };
  }

  /** Above the table, the eye never goes under the ground. */
  overGround([x, y, z], leastM) {
    return [x, this.ground.table.holds(x, z) ? Math.max(y, this.ground.heightAt(x, z) * this.stretch + leastM) : y, z];
  }

  /** Works out the picture of this instant. @param {number} now  milliseconds @returns {Frame} */
  compute(now) {
    const pose = this.journey ? this.travel(now) : this.pose(), { width, height, orbit, ground } = this;
    const { distanceM, direction, right, up, tangent, focalPx } = this.sightOf(pose);
    const table = pose.outdoors === 0 ? [pose.target[0], pose.target[2]] : [orbit.x, orbit.z];
    const near = pose.outdoors === 0 ? Math.max(0.5, distanceM * 0.03) : 0.4;
    const far = (pose.outdoors > 0 ? AROUND_M : 4 * TABLE_M) + distanceM;
    [ground.table.x, ground.table.z] = table;
    const matrix = multiply(perspective(tangent, width / height, near, far, 2 * this.aside / width, 2 * pose.lift / height),
      looking(pose.eye, direction));
    this.frame = { ...pose, width, height, distanceM, direction, right, up, tangent, stretch: this.stretch, table, focalPx, matrix };
    return this.frame;
  }

  /** Which way a pose looks, and how large it sees. */
  sightOf({ eye, target, fovDeg }) {
    const way = minus(target, eye), direction = unit(way), right = unit(cross(direction, [0, 1, 0]));
    const tangent = Math.tan(fovDeg * RADIANS / 2);
    return { distanceM: length(way), direction, right, up: cross(right, direction), tangent, focalPx: this.height / 2 / tangent };
  }

  travel(now) {
    const { from, start, ms, stretch } = this.journey, time = clamp((now - start) / ms, 0, 1), share = time * time * (3 - 2 * time);
    this.stretch = mix(stretch, this.wantedStretch, share);
    const to = this.pose();
    if (time === 1) this.journey = null;
    const numbers = ['fovDeg', 'outdoors', 'hazeM', 'lift'].map(name => [name, mix(from[name], to[name], share)]);
    return { eye: between(from.eye, to.eye, share), target: between(from.target, to.target, share), ...Object.fromEntries(numbers) };
  }

  /** Changes something, and goes there in a moment. @param {() => void} change @param {number} now @param {number} [ms] */
  go(change, now, ms = 650) {
    const from = this.journey ? this.frame : this.pose(), { stretch } = this;
    this.journey = null;
    change();
    this.journey = this.calm() ? null : { from, start: now, ms, stretch };
    if (!this.journey) this.stretch = this.wantedStretch;
  }

  /** The hand takes over: the journey stops where it leads. */
  settle() {
    this.journey = null;
    this.stretch = this.wantedStretch;
  }

  // ---- where it may go

  /** The whole table around what one looks at, with its board: as large as fits in what the words leave of the picture. */
  seeAll() {
    const { width, height, lift, orbit, ground } = this, narrow = width < NARROW_PX;
    Object.assign(orbit, { y: ground.heightAt(orbit.x, orbit.z), over: 0, tilt: narrow ? 1.02 : 0.76, heading: narrow ? -0.1 : -0.38 });
    Object.assign(this, { mode: 'table', byHand: false });
    const { direction, right, up, focalPx } = this.sightOf({ eye: [0, 0, 0], target: towards(orbit.heading, -orbit.tilt),
      fovDeg: this.tableFovDeg });
    const across = width / 2 - Math.abs(this.aside), down = Math.max(LEAST_FREE * height, height / 2 - Math.abs(lift));
    // how far the eye is for a corner to come to the edge
    const distances = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([east, south]) => {
      const corner = [east * BOARD_M, 0, south * BOARD_M], [aside, over] = [dot(corner, right), dot(corner, up)].map(Math.abs);
      return focalPx * Math.max(aside / across, over / down) - dot(corner, direction);
    });
    orbit.distanceM = clamp(ALMOST_ALL * Math.max(...distances), NEAREST_M, FURTHEST_EYE_M);
  }

  /**
   * @param {import('./units.js').ViewUnit[]} units  of a group
   * @param {{ top: number, bottom: number }} [covered]  what words cover of the picture, in pixels: the units are between
   * @param {{ x: number, z: number }[]} [others]  what is to be in it too, around them
   */
  seeUnits(units, { top, bottom } = { top: 0, bottom: 0 }, others = []) {
    const middle = axis => units.reduce((sum, one) => sum + one[axis], 0) / units.length, [x, z] = [middle('x'), middle('z')];
    // a ship is no point: its hull is in sight whole
    const hullM = ({ shape }) => (shape?.radiusM > BIG_M ? shape.radiusM : 0);
    const reach = Math.max(28, ...[...units, ...others].map(one => Math.hypot(one.x - x, one.z - z) + hullM(one))) * 1.06;
    const over = units.every(one => one.flying) ? middle('y') - this.ground.heightAt(x, z) : 0;
    this.mode = 'table';
    const { width, height } = this, tilt = clamp(this.orbit.tilt, 0.45, 0.8);
    // the ground is seen at an angle: less high than wide
    const free = Math.min(1, width / height, Math.max(LEAST_FREE, 1 - (top + bottom) / height) * 0.9 / Math.sin(tilt));
    Object.assign(this, { lift: (bottom - top) / 2, byHand: false });
    this.orbit = { x, z, y: this.ground.heightAt(x, z) + over, over, heading: this.orbit.heading, tilt,
      distanceM: clamp(reach * 1.1 / Math.tan(this.tableFovDeg * RADIANS / 2) / free, 30, FURTHEST_EYE_M) };
  }

  /** A point of the ground, from as far as now. */
  seeSpot(x, z) {
    Object.assign(this, { mode: 'table', byHand: false });
    Object.assign(this.orbit, { x, z, y: this.ground.heightAt(x, z), over: 0 });
  }

  /** The table waits under the unit from which one looks. */
  seeFrom() {
    const { x, y, z, groundY } = this.unit;
    Object.assign(this.orbit, { x, z, y, over: y - groundY });
  }

  seeFromUnit() {
    const { turn, y, groundY } = this.unit;
    this.mode = 'unit';
    this.seeFrom();
    this.wantedStretch = 1;
    this.look = { heading: turn, above: -0.1 - Math.atan((y - groundY) / 4000), fovDeg: this.width < this.height ? 62 : 50 };
  }

  seeTable() {
    if (this.unit) this.seeFrom();
    this.mode = 'table';
  }

  faceNorth() {
    if (this.mode === 'unit') this.look.heading = 0;
    else this.orbit.heading = 0;
  }

  // ---- by hand, in pixels

  turn(dx, dy) {
    this.byHand = true;
    if (this.mode === 'unit') {
      this.look.heading -= dx / this.frame.focalPx;
      this.look.above = clamp(this.look.above + dy / this.frame.focalPx, -1.3, 0.9);
    } else {
      this.orbit.heading -= dx * 0.0055;
      this.orbit.tilt = clamp(this.orbit.tilt + dy * 0.0045, 0.09, 1.55);
    }
  }

  /** A hand takes the ground that is under this pixel, or what is at the height of the middle where there is none. */
  grab(at) {
    this.byHand = true;
    const { eye, target, stretch } = this.frame, way = this.ray(at), metres = this.hitGround(way);
    const [x, y, z] = metres < Infinity ? add(eye, times(way, metres)) : this.onLevel(this.frame, at, target[1]);
    this.held = { x, y: y / stretch, z, farM: Math.hypot(x - eye[0], y - eye[1], z - eye[2]) };
  }

  /** What the hand holds comes under this pixel: the eye goes along, and takes the height of the ground it slides over little by little. */
  carry(at) {
    if (this.mode !== 'table' || !this.held) return;
    const { orbit, ground } = this, { x, z } = orbit;
    this.bringUnder(at);
    const level = ground.heightAt(orbit.x, orbit.z) + orbit.over, gone = Math.hypot(orbit.x - x, orbit.z - z);
    orbit.y = mix(level, orbit.y, Math.exp(-gone / (LEVEL_SHARE * orbit.distanceM)));
    this.bringUnder(at);
  }

  /** The eye keeps its height. In more than one time, as it goes over a hill when it must. */
  bringUnder(at) {
    const { orbit, held, stretch } = this;
    for (let i = 0; i < TRIES; i++) {
      const pose = this.fromAbove(), [x, , z] = this.onLevel({ ...pose, ...this.sightOf(pose) }, at, held.y * stretch, held.farM);
      const [east, south] = [held.x - x, held.z - z];
      orbit.x = clamp(orbit.x + east, -FURTHEST_M, FURTHEST_M);
      orbit.z = clamp(orbit.z + south, -FURTHEST_M, FURTHEST_M);
      if (Math.hypot(east, south) < ALMOST_M) return;
    }
  }

  /** Holds the ground under a pixel while something changes, then brings it under another. */
  holding(from, change, to) {
    const { held } = this;
    if (!this.journey) this.compute(0);                      // the last picture may be older than the last step
    this.grab(from);
    change();
    this.carry(to);
    this.held = held;
  }

  /**
   * The ground goes along with the hand: what was under it stays there.
   * @param {number} dx @param {number} dy @param {[number, number]} [at]  the pixel where the hand is now
   */
  slide(dx, dy, at = this.middle) {
    if (this.mode !== 'table') this.turn(dx, dy);
    else this.holding([at[0] - dx, at[1] - dy], () => {}, at);
  }

  /** The pixel of what one looks at. */
  get middle() {
    const { width, height, aside, lift } = this;
    return [width / 2 + aside, height / 2 - lift];
  }

  /** The point under a pixel at a height, from a pose and its sight; near the horizon, not much further than what a hand took there. */
  onLevel(sight, at, y, farM = 0) {
    const { eye, distanceM } = sight, way = this.ray(at, sight), most = Math.max(MOST_SHARE * distanceM, 2 * farM);
    const metres = Math.abs(way[1]) < LEAST_DOWN && !farM ? most : (y - eye[1]) / way[1];
    return add(eye, times(way, metres > 0 ? Math.min(metres, most) : most));
  }

  /** @param {number} factor  under 1, closer @param {[number, number]} [at]  when one comes closer, the pixel that stays where it is */
  zoom(factor, at) {
    if (this.mode === 'unit') this.look.fovDeg = clamp(this.look.fovDeg * factor, 6, 75);
    else if (at && factor < 1) this.holding(at, () => this.come(factor), at);
    else this.come(factor);
  }

  come(factor) {
    this.byHand = true;
    this.orbit.distanceM = clamp(this.orbit.distanceM * factor, NEAREST_M, FURTHEST_EYE_M);
  }

  /** Two fingers: the ground that was between them stays there. @param {number} factor @param {[number, number]} at */
  pinch(factor, at) {
    if (this.mode === 'unit') return void this.zoom(factor);
    this.come(factor);
    this.carry(at);
  }

  // ---- between the picture and the ground

  /** The pixel of a point, and how far it is ahead: behind the eye, that is under 0. */
  toScreen([x, y, z]) {
    const { matrix: m, width, height } = this.frame, row = k => m[k] * x + m[k + 4] * y + m[k + 8] * z + m[k + 12], ahead = row(3);
    return [(row(0) / ahead + 1) * width / 2, (1 - row(1) / ahead) * height / 2, ahead];
  }

  /** The direction of a pixel, in this picture or from another pose. */
  ray([px, py], { focalPx, direction, right, up, lift } = this.frame) {
    const { width, height } = this;
    return unit(add(direction, add(times(right, (px - width / 2 - this.aside) / focalPx), times(up, (height / 2 - lift - py) / focalPx))));
  }

  hitGround(way) {
    const { ground, stretch, frame } = this, reach = this.mode === 'table' ? ground.table : null;
    return ground.hit(frame.eye, way, 4 * TABLE_M, stretch, reach);
  }

  /** What a pixel covers, in metres, that far ahead. */
  metresAt(aheadM) {
    return aheadM / this.frame.focalPx;
  }

  /** How far a unit is from the eye. */
  distanceTo(unit) {
    return length(minus(this.frame.eye, [unit.x, footOf(unit, this.stretch), unit.z]));
  }

  /** How many times its size a unit is drawn: from afar, twice at most, or nobody would see it. */
  growthOf(one) {
    if (this.frame.outdoors > 0.5) return 1;
    return clamp(GROWN_PX / (2 * one.shape.radiusM * this.frame.focalPx / this.distanceTo(one)), 1, MOST_GROWTH);
  }

  /** Where the north is in the picture, degrees. */
  get northDeg() {
    return -Math.atan2(this.frame.direction[0], -this.frame.direction[2]) / RADIANS;
  }
}

/** A unit is drawn as large as this, in pixels, as long as that is not more than MOST_GROWTH times its size. */
export const GROWN_PX = 20;
export const MOST_GROWTH = 2;
