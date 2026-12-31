/**
 * Where the view is looked at from: around the table, or from a unit. No DOM: the clock and the size of the picture are given.
 */
import { AROUND_M, AROUND_STEP_M, TABLE_M } from './ground.js';
import { footOf } from './units.js';
import {
  RADIANS, add, between, clamp, cross, length, looking, minus, mix, multiply, perspective, times, towards, unit,
} from './vectors.js';

const HALF_M = TABLE_M / 2;
const BIG_M = 60;                                // from its middle to its end: larger than any vehicle or building
/** Half the side of the board on which the table lies, with its graduated edge. */
export const BOARD_M = HALF_M * 1.14;
export const EYE_OVER_UNIT_M = 3;
export const NARROW_PX = 620;

const CLEAR_AIR_M = 2800;                      // beyond, on the ground, what is seen melts into the haze
/** How far off the table one may slide, as long as the next one is on its way. */
export const AHEAD_M = 1000;
const CLOSE = 0.6 * TABLE_M;                   // from nearer than that, one looks at a part of the table, not at the whole of it
const STRAYED_M = { close: 700, wide: 350 };   // from the middle of the table, or from where it was last looked at whole
const LEAST_DOWN = 0.05, MOST_SHARE = 2.5;     // a finger near the horizon holds the ground no further than that many times the middle
const LEVEL_SHARE = 0.5;                       // of the distance of the eye, over which it takes the height of the ground it slides over
const LEAST_FREE = 0.25;                       // of the height of the picture, whatever the words cover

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
    this.aside = 0;
    this.orbit = { x: 0, z: 0, rise: 0, over: 0, heading: 0, tilt: 0.7, distanceM: TABLE_M, lift: 0 };
    this.slid = { x: 0, z: 0 };                // how far the hand has slid it since the table is where it is
    this.look = { heading: 0, above: 0, fovDeg: 52 };
    this.wantedStretch = this.stretch = 1;
    this.journey = null;
    this.frame = null;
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
    const { x, z, rise, heading, tilt, distanceM, lift } = this.orbit, target = [x, (this.ground.heightAt(x, z) + rise) * this.stretch, z];
    const eye = this.overGround(minus(target, times(towards(heading, -tilt), distanceM)), 2);
    return { eye, target, fovDeg: this.tableFovDeg, outdoors: 0, hazeM: CLEAR_AIR_M, lift };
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
    let pose = this.pose();
    if (this.journey) pose = this.travel(now);
    const { width, height } = this, way = minus(pose.target, pose.eye), distanceM = length(way), direction = unit(way);
    const tangent = Math.tan(pose.fovDeg * RADIANS / 2), right = unit(cross(direction, [0, 1, 0]));
    const near = pose.outdoors === 0 ? Math.max(0.5, distanceM * 0.03) : 0.4;
    const far = (pose.outdoors > 0 ? AROUND_M : 4 * TABLE_M) + distanceM;
    this.frame = { ...pose, width, height, distanceM, direction, right, up: cross(right, direction), tangent, stretch: this.stretch,
      focalPx: height / 2 / tangent, matrix: multiply(perspective(tangent, width / height, near, far, 2 * this.aside / width,
        2 * pose.lift / height), looking(pose.eye, direction)) };
    return this.frame;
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

  /** The whole table, set for the shape of the picture. */
  seeAll() {
    const { width, height } = this, narrow = width < NARROW_PX;
    const far = Math.max(2.62, (narrow ? 1.17 : 1.27) * height / width / Math.tan(this.tableFovDeg * RADIANS / 2));
    this.mode = 'table';
    this.orbit = { x: narrow ? -0.05 * BOARD_M : 0, z: BOARD_M * (narrow ? 0.31 : 1.28 / far), rise: 0, over: 0,
      distanceM: BOARD_M * far, tilt: narrow ? 1.02 : 0.76, heading: narrow ? -0.1 : -0.38, lift: 0 };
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
    this.orbit = { x, z, rise: over, over, heading: this.orbit.heading, tilt, lift: (bottom - top) / 2,
      distanceM: clamp(reach * 1.1 / Math.tan(this.tableFovDeg * RADIANS / 2) / free, 30, TABLE_M * 2.6) };
  }

  seeFromUnit() {
    const { turn, y, groundY } = this.unit;
    this.mode = 'unit';
    this.wantedStretch = 1;
    this.look = { heading: turn, above: -0.1 - Math.atan((y - groundY) / 4000), fovDeg: this.width < this.height ? 62 : 50 };
  }

  seeTable() {
    const { unit: from } = this, rise = from && from.y - from.groundY;
    if (from) Object.assign(this.orbit, { x: from.x, z: from.z, rise, over: rise });
    this.mode = 'table';
  }

  faceNorth() {
    if (this.mode === 'unit') this.look.heading = 0;
    else this.orbit.heading = 0;
  }

  // ---- by hand, in pixels

  turn(dx, dy) {
    if (this.mode === 'unit') {
      this.look.heading -= dx / this.frame.focalPx;
      this.look.above = clamp(this.look.above + dy / this.frame.focalPx, -1.3, 0.9);
    } else {
      this.orbit.heading -= dx * 0.0055;
      this.orbit.tilt = clamp(this.orbit.tilt + dy * 0.0045, 0.09, 1.55);
    }
  }

  /**
   * The ground goes along with the hand: what was under it stays there.
   * @param {number} dx @param {number} dy @param {[number, number]} [at]  the pixel where the hand is now
   */
  slide(dx, dy, at = this.middle) {
    if (this.mode !== 'table') return this.turn(dx, dy);
    const from = this.onLevel([at[0] - dx, at[1] - dy]), to = this.onLevel(at);
    return this.slideBy(from[0] - to[0], from[2] - to[2]);
  }

  /** By metres, to the east and to the south. The eye takes the height of the ground little by little: it does not jump at each bump. */
  slideBy(east, south) {
    const { orbit, ground, slid } = this, { x, z } = orbit, most = HALF_M + AHEAD_M, before = ground.heightAt(x, z);
    orbit.x = clamp(x + east, -most, most);
    orbit.z = clamp(z + south, -most, most);
    slid.x += orbit.x - x;
    slid.z += orbit.z - z;
    const kept = Math.exp(-Math.hypot(east, south) / (LEVEL_SHARE * orbit.distanceM));
    orbit.rise = orbit.over + (orbit.rise - orbit.over + before - ground.heightAt(orbit.x, orbit.z)) * kept;
  }

  /** The pixel of what one looks at. */
  get middle() {
    const { width, height, aside, orbit } = this;
    return [width / 2 + aside, height / 2 - orbit.lift];
  }

  /** The point under a pixel, at the height of what one looks at. */
  onLevel(at) {
    const { eye, target, distanceM } = this.frame, way = this.ray(at), down = Math.min(way[1], -LEAST_DOWN);
    return add(eye, times(way, Math.min((target[1] - eye[1]) / down, MOST_SHARE * distanceM)));
  }

  /**
   * Has one slid so far that the table should come along? Then how far to the east and to the south its middle goes. From close, it comes
   * under what one looks at; from afar, one goes on seeing it as before.
   * @returns {{ x: number, z: number } | null}
   */
  strayed() {
    const { orbit, slid } = this, close = orbit.distanceM < CLOSE, by = close ? orbit : slid;
    if (this.mode !== 'table' || (!slid.x && !slid.z)) return null;
    if (Math.max(Math.abs(by.x), Math.abs(by.z)) < STRAYED_M[close ? 'close' : 'wide']) return null;
    // on the same points of the grids, the ground has the same heights
    const [x, z] = [by.x, by.z].map(metres => Math.round(metres / AROUND_STEP_M) * AROUND_STEP_M);
    return { x, z };
  }

  /**
   * Another table takes the place of this one, under an eye that does not move.
   * @param {import('./ground.js').Ground} ground @param {number[]} by  where the middle of the old one is in the frame of the new one
   */
  changeTable(ground, by) {
    const { orbit, journey, stretch } = this, up = [by[0], by[1] * stretch, by[2]];
    this.ground = ground;
    orbit.x += by[0];
    orbit.z += by[2];
    this.slid = { x: this.slid.x + by[0], z: this.slid.z + by[2] };
    if (journey) journey.from = { ...journey.from, eye: add(journey.from.eye, up), target: add(journey.from.target, up) };
  }

  /** @param {number} factor  under 1, closer @param {[number, number]} [at]  the pixel that stays where it is */
  zoom(factor, at) {
    if (this.mode === 'unit') this.look.fovDeg = clamp(this.look.fovDeg * factor, 6, 75);
    else {
      const { orbit } = this, distanceM = clamp(orbit.distanceM * factor, 22, TABLE_M * 2.8), closer = 1 - distanceM / orbit.distanceM;
      orbit.distanceM = distanceM;
      const way = at && closer > 0 ? this.ray(at) : null, metres = way ? this.hitGround(way) : Infinity;
      if (metres === Infinity) return;
      orbit.x += (this.frame.eye[0] + way[0] * metres - orbit.x) * closer;
      orbit.z += (this.frame.eye[2] + way[2] * metres - orbit.z) * closer;
    }
  }

  // ---- between the picture and the ground

  /** The pixel of a point, and how far it is ahead: behind the eye, that is under 0. */
  toScreen([x, y, z]) {
    const { matrix: m, width, height } = this.frame, row = k => m[k] * x + m[k + 4] * y + m[k + 8] * z + m[k + 12], ahead = row(3);
    return [(row(0) / ahead + 1) * width / 2, (1 - row(1) / ahead) * height / 2, ahead];
  }

  /** The direction of a pixel. */
  ray([px, py]) {
    const { width, height, focalPx, direction, right, up, lift } = this.frame;
    return unit(add(direction, add(times(right, (px - width / 2 - this.aside) / focalPx), times(up, (height / 2 - lift - py) / focalPx))));
  }

  hitGround(way) {
    const { ground, stretch, frame } = this, reach = this.mode === 'table' ? ground.table : ground.around;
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
