/** What shows a scene in 3D: a canvas, what draws on it, the eye and the hands. No picture is drawn unless something asks for it. */
import { el } from '../dom.js';
import { listenToHands, placeOn } from './hands.js';
import { createRenderer } from './renderer.js';

const STEP_PX = 110, STEP_MS = 220;
const GLIDE_PX = 620, LONGEST_MS = 100;                  // in a second; after a longer pause, it does not jump
const SHARES = [1, 0.55, 0.4], SLOW_MS = 38, QUICK_MS = 24; // on a slow device, fewer pixels as long as something moves
const calmly = matchMedia('(prefers-reduced-motion: reduce)');

/** No circle around a unit, none for a range, no unit chosen. */
export const NO_MARKS = Object.freeze({ ring: [0, 0, 0, 0], range: [0, 0, 0, 0], rangeColour: [0, 0, 0], chosen: -1 });

/** Does the user want no movement? For the camera. */
export const calm = () => calmly.matches;

const nothing = () => null;

export class Stage {
  /**
   * @param {{ marks: () => Object, onDrawn?: () => void, tap?: Function, hold?: Function, hover?: Function, keys?: HTMLElement }} parts
   *   `marks`: what the renderer adds to the scene, without `pixel`; `onDrawn`: a picture is there, `camera.frame` says from where; the
   *   others: see hands.js
   */
  constructor({ marks, onDrawn = nothing, tap = nothing, hold = nothing, hover = nothing, keys }) {
    Object.assign(this, { marks, onDrawn, tap, hold, hover, keys, camera: null, renderer: null, planned: 0, share: 1, coarse: 0,
      pace: 0, last: 0, gone: false, gliding: null });
    this.canvas = el('canvas', { tabindex: 0, role: 'application', style: 'transform-origin: 0 100%' });
  }

  /** To call once the canvas is in the page. @returns {boolean}  false when the device cannot draw it */
  start() {
    try {
      this.renderer = createRenderer(this.canvas, () => this.redraw());
    } catch (error) {
      console.error(error);
    }
    if (!this.renderer) return false;
    this.hands = listenToHands(this.canvas, { camera: () => this.camera, redraw: () => this.redraw(),
      glide: way => this.glide(way), step: way => this.step(way), tap: this.tap, hold: this.hold, hover: this.hover, keys: this.keys });
    return true;
  }

  redraw() {
    if (!this.planned && !this.gone && this.camera) this.planned = requestAnimationFrame(now => this.draw(now));
  }

  /** Moves the eye in a moment. @param {() => void} change @param {number} [ms] */
  go(change, ms) {
    this.camera.go(change, performance.now(), ms);
    this.redraw();
  }

  /** Slides the ground a step that way. @param {number[]} way  as in ARROWS of hands.js */
  step([across, down]) {
    const { camera } = this;
    camera.settle();
    if (camera.mode === 'table') this.go(() => camera.slide(across * STEP_PX, down * STEP_PX), STEP_MS);
    else camera.turn(across * STEP_PX, down * STEP_PX);
    this.redraw();
  }

  /** Slides the ground that way, until it is told to stop. @param {number[] | null} way  as in ARROWS of hands.js */
  glide(way) {
    if (way && this.gliding) Object.assign(this.gliding, { way });
    else this.gliding = way && { way, since: performance.now() };
    if (!way) return;
    this.camera.settle();
    this.redraw();
  }

  goOn(now) {
    const { way, since } = this.gliding, far = GLIDE_PX * Math.min(LONGEST_MS, Math.max(0, now - since)) / 1000;
    this.gliding.since = now;
    this.camera.slide(way[0] * far, way[1] * far);
  }

  /** Where a finger is, in pixels of the canvas. @param {PointerEvent} event @returns {[number, number]} */
  placeOf(event) {
    return placeOn(this.canvas, event);
  }

  draw(now) {
    this.hands.follow();                       // what it changes is in this picture, and asks for no other
    this.planned = 0;
    if (this.gliding) this.goOn(now);
    const { camera, canvas, hands } = this, { width, height } = camera;
    const moving = hands.busy || this.gliding !== null || camera.journey !== null;
    const pixel = Math.min(2, devicePixelRatio || 1), share = this.shareOfPixels(moving, now);
    const [across, down] = [width, height].map(size => Math.max(1, Math.round(size * pixel)));
    if (canvas.width !== across || canvas.height !== down) Object.assign(canvas, { width: across, height: down });
    // fewer pixels are drawn in a corner that is then shown larger: another size of canvas would make one wait in the middle of a gesture
    const size = [across, down].map(whole => Math.max(1, Math.round(whole * share)));
    canvas.style.transform = share < 1 ? `scale(${across / size[0]}, ${down / size[1]})` : '';
    this.renderer.draw(camera.compute(now), { ...this.marks(), size, pixel: pixel * share, quick: share < 1 });
    this.onDrawn();
    if (this.gliding || camera.journey || (this.share < 1 && !hands.busy)) this.redraw();
  }

  /** Fewer pixels while something moves slowly; more of them again only the next time. */
  shareOfPixels(moving, now) {
    const took = now - this.last, isStart = moving && !this.wasMoving;
    Object.assign(this, { last: now, wasMoving: moving });
    if (isStart && this.pace < QUICK_MS) this.coarse = Math.max(0, this.coarse - 1);
    else if (moving && !isStart && took < 400) {
      this.pace += (took - this.pace) * 0.2;
      if (this.pace > SLOW_MS && this.coarse < SHARES.length - 1) {
        Object.assign(this, { coarse: this.coarse + 1, pace: (SLOW_MS + QUICK_MS) / 2 });
      }
    }
    this.share = moving ? SHARES[this.coarse] : 1;
    return this.share;
  }

  /** Gives the device its context back. */
  close() {
    this.gone = true;
    cancelAnimationFrame(this.planned);
    this.hands?.stop();
    this.renderer?.dispose();
  }
}
