/** What shows a scene in 3D: a canvas, what draws on it, the eye and the hands. No picture is drawn unless something asks for it. */
import { el } from '../dom.js';
import { listenToHands } from './hands.js';
import { createRenderer } from './renderer.js';

const COARSE = 0.55, SLOW_MS = 42, QUICK_MS = 24;       // on a slow device, fewer pixels as long as something moves
const calmly = matchMedia('(prefers-reduced-motion: reduce)');

/** No circle around a unit, none for a range, no unit chosen. */
export const NO_MARKS = Object.freeze({ ring: [0, 0, 0, 0], range: [0, 0, 0, 0], rangeColour: [0, 0, 0], chosen: -1 });

/** Does the user want no movement? For the camera. */
export const calm = () => calmly.matches;

export class Stage {
  /**
   * @param {{ marks: () => Object, onDrawn?: () => void, tap?: (at: [number, number]) => void }} parts  `marks`: what the renderer adds to
   *   the scene, without `pixel`; `onDrawn`: a picture is there, `camera.frame` says from where
   */
  constructor({ marks, onDrawn = () => {}, tap = () => {} }) {
    Object.assign(this, { marks, onDrawn, tap, camera: null, renderer: null, planned: 0, share: 1, pace: 0, last: 0, gone: false });
    this.canvas = el('canvas', { tabindex: 0, role: 'application' });
  }

  /** To call once the canvas is in the page. @returns {boolean}  false when the device cannot draw it */
  start() {
    try {
      this.renderer = createRenderer(this.canvas, () => this.redraw());
    } catch (error) {
      console.error(error);
    }
    if (!this.renderer) return false;
    this.hands = listenToHands(this.canvas, { camera: () => this.camera, redraw: () => this.redraw(), tap: this.tap });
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

  draw(now) {
    this.planned = 0;
    const { camera, canvas, hands } = this, { width, height } = camera, moving = hands.busy || camera.journey !== null;
    const pixel = Math.min(2, devicePixelRatio || 1) * this.shareOfPixels(moving, now);
    const [across, down] = [width, height].map(size => Math.max(1, Math.round(size * pixel)));
    if (canvas.width !== across || canvas.height !== down) Object.assign(canvas, { width: across, height: down });
    this.renderer.draw(camera.compute(now), { ...this.marks(), pixel });
    this.onDrawn();
    if (camera.journey || (this.share < 1 && !hands.busy)) this.redraw();
  }

  shareOfPixels(moving, now) {
    const took = now - this.last;
    this.last = now;
    if (!moving) this.share = 1;
    else if (took < 400) {
      this.pace += (took - this.pace) * 0.2;
      this.share = this.pace > SLOW_MS ? COARSE : this.pace < QUICK_MS ? 1 : this.share;
    }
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
