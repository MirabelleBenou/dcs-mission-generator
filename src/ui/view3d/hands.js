/**
 * The hands on the view: one finger or the left button turns, two fingers or the right button slide, a pinch or the wheel comes closer;
 * the arrows, + and − do the same.
 */
import { clamp } from './vectors.js';

const STILL_PX = 7;                            // a finger that moved less than that is a tap
const WHEEL_REST_MS = 160;
const KEY_PX = 24;
const ARROWS = { ArrowLeft: [KEY_PX, 0], ArrowRight: [-KEY_PX, 0], ArrowUp: [0, KEY_PX], ArrowDown: [0, -KEY_PX] };
const KEY_ZOOMS = { '+': 0.86, '=': 0.86, '-': 1.16 };

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ camera: () => import('./camera.js').Camera | null, redraw: () => void, tap: (at: [number, number]) => void }} parts
 * @returns {{ busy: boolean, stop: () => void }}  `busy`: something is moving, a picture may be coarser
 */
export function listenToHands(canvas, { camera, redraw, tap }) {
  const fingers = new Map(), hands = { busy: false, stop: () => clearTimeout(rest) };
  let moved = 0, pinch = null, rest = 0;

  const placeOf = ({ clientX, clientY }) => {
    const { left, top } = canvas.getBoundingClientRect();
    return [clientX - left, clientY - top];
  };
  const start = () => {
    hands.busy = true;
    camera().settle();
  };
  const pinchNow = () => {
    const [a, b] = [...fingers.values()].map(({ at }) => at);
    return { middle: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], apart: Math.max(8, Math.hypot(a[0] - b[0], a[1] - b[1])) };
  };
  const listen = (name, fn) => canvas.addEventListener(name, event => camera()?.frame && fn(event), { passive: false });

  listen('pointerdown', event => {
    if (fingers.size > 1) return;
    canvas.setPointerCapture(event.pointerId);
    if (!fingers.size) moved = 0;
    fingers.set(event.pointerId, { at: placeOf(event), slides: event.button > 0 || event.shiftKey });
    start();
    if (fingers.size < 2) return;
    moved = Infinity;
    pinch = pinchNow();
  });

  listen('pointermove', event => {
    const finger = fingers.get(event.pointerId);
    if (!finger) return;
    const at = placeOf(event), dx = at[0] - finger.at[0], dy = at[1] - finger.at[1];
    finger.at = at;
    moved += Math.hypot(dx, dy);
    if (fingers.size > 1) {
      const before = pinch;
      pinch = pinchNow();
      camera().zoom(before.apart / pinch.apart, pinch.middle);
      camera().slide(pinch.middle[0] - before.middle[0], pinch.middle[1] - before.middle[1]);
    } else if (moved > STILL_PX) camera()[finger.slides ? 'slide' : 'turn'](dx, dy);
    redraw();
  });

  for (const name of ['pointerup', 'pointercancel']) {
    listen(name, event => {
      const finger = fingers.get(event.pointerId);
      if (!fingers.delete(event.pointerId) || fingers.size) return;
      hands.busy = false;
      if (name === 'pointerup' && moved <= STILL_PX && !finger.slides) tap(finger.at);
      redraw();
    });
  }

  listen('wheel', event => {
    event.preventDefault();
    start();
    const pixels = event.deltaMode ? event.deltaY * 18 : event.deltaY;
    camera().zoom(Math.exp(clamp(pixels, -160, 160) * 0.0016), placeOf(event));
    clearTimeout(rest);
    rest = setTimeout(() => {
      hands.busy = false;
      redraw();
    }, WHEEL_REST_MS);
    redraw();
  });

  listen('keydown', event => {
    const { key, shiftKey, ctrlKey, metaKey, altKey } = event;
    if (ctrlKey || metaKey || altKey || !(key in ARROWS || key in KEY_ZOOMS)) return;
    event.preventDefault();
    camera().settle();
    if (key in ARROWS) camera()[shiftKey ? 'slide' : 'turn'](...ARROWS[key]);
    else camera().zoom(KEY_ZOOMS[key]);
    redraw();
  });

  listen('contextmenu', event => event.preventDefault());
  return hands;
}
