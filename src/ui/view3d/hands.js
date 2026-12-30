/**
 * The hands on the view: one finger or the left button turns; two fingers, the right button or the Shift key slide the ground; a pinch or
 * the wheel comes closer. What a finger holds goes along with it instead. The arrows slide the ground too, and turn with the Shift key;
 * + and − come closer.
 */
import { clamp } from './vectors.js';

const STILL_PX = 7;                            // a finger that moved less than that is a tap
const WHEEL_REST_MS = 160;
const TURN_PX = 24, SLIDE_PX = 48;
/** Where the ground goes when one goes there. */
export const ARROWS = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
const KEY_ZOOMS = { '+': 0.86, '=': 0.86, '-': 1.16 };

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ camera: () => import('./camera.js').Camera | null, redraw: () => void, glide: (way: number[] | null) => void,
 *   tap: (at: [number, number]) => void, hold: (at: [number, number]) => Drag | null, hover: (at: [number, number]) => void,
 *   keys?: HTMLElement }} parts  `keys`: what hears the keyboard, when it is not the canvas alone
 *   `glide`: goes on that way, until it is told null; `hold`: what a finger that comes down there takes along, null when it turns the view
 * @returns {Hands}
 *
 * @typedef {{ move: (at: [number, number], finger: boolean) => void, end: () => void, cancel: () => void }} Drag  `finger`: not a mouse
 *
 * @typedef {Object} Hands
 * @property {boolean} busy            something is moving, a picture may be coarser
 * @property {() => void} follow       moves what is held, or what two fingers slide, once a picture: the hand is quicker
 * @property {(event: PointerEvent, drag: Drag) => void} take  a finger came down on something over the canvas
 * @property {() => boolean} drop      what is held goes back to where it was; false when nothing had moved
 * @property {() => void} stop
 */
export function listenToHands(canvas, { camera, redraw, glide, tap, hold, hover, keys = canvas }) {
  const fingers = new Map(), hands = { busy: false, stop: () => clearTimeout(rest) };
  let moved = 0, pinch = null, rest = 0, held = null;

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
  const listen = (name, fn, element = canvas) => element.addEventListener(name, event => camera()?.frame && fn(event), { passive: false });

  /** The two fingers are told one after the other: between them, they seem to come closer. */
  const followPinch = () => {
    const before = pinch;
    pinch = pinchNow();
    camera().zoom(before.apart / pinch.apart, pinch.middle);
    camera().slide(pinch.middle[0] - before.middle[0], pinch.middle[1] - before.middle[1], pinch.middle);
  };
  hands.follow = () => {
    if (pinch?.late && fingers.size > 1) followPinch();
    if (!held?.late) return;
    held.late = false;
    held.drag.move(held.at, held.finger);
  };
  hands.drop = () => {
    const was = held;
    held = null;
    if (!was?.moving) return false;
    was.drag.cancel();
    return true;
  };
  hands.take = (event, drag) => {
    if (fingers.size) return;
    canvas.setPointerCapture(event.pointerId);
    moved = 0;
    fingers.set(event.pointerId, { at: placeOf(event), slides: false, holds: true });
    held = { drag, at: placeOf(event), finger: event.pointerType === 'touch', moving: false, late: false };
    start();
  };

  listen('pointerdown', event => {
    if (fingers.size > 1) return;
    const drag = !fingers.size && !event.button && !event.shiftKey && hold(placeOf(event));
    if (drag) return hands.take(event, drag);
    hands.drop();                                      // a second finger: the two of them come closer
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
    if (!finger) return event.pointerType === 'mouse' && hover(placeOf(event));
    const at = placeOf(event), dx = at[0] - finger.at[0], dy = at[1] - finger.at[1];
    finger.at = at;
    moved += Math.hypot(dx, dy);
    if (held) {
      if (!held.moving && moved <= STILL_PX) return;
      Object.assign(held, { at, moving: true, late: true });
    } else if (fingers.size > 1) pinch.late = true;
    else if ((finger.slides || moved > STILL_PX) && !finger.holds) camera()[finger.slides ? 'slide' : 'turn'](dx, dy, at);
    redraw();
  });

  for (const name of ['pointerup', 'pointercancel']) {
    listen(name, event => {
      const finger = fingers.get(event.pointerId);
      hands.follow();
      if (!fingers.delete(event.pointerId) || fingers.size) return;
      hands.busy = false;
      if (name === 'pointercancel') hands.drop();
      if (held?.moving) held.drag.end();
      held = null;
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
    const { key, shiftKey, ctrlKey, metaKey, altKey, repeat } = event;
    if (ctrlKey || metaKey || altKey || !(key in ARROWS || key in KEY_ZOOMS)) return;
    event.preventDefault();
    camera().settle();
    if (key in ARROWS && !shiftKey && repeat) return glide(ARROWS[key]);
    if (key in ARROWS) camera()[shiftKey ? 'turn' : 'slide'](...ARROWS[key].map(way => way * (shiftKey ? TURN_PX : SLIDE_PX)));
    else camera().zoom(KEY_ZOOMS[key]);
    redraw();
  }, keys);

  for (const name of ['keyup', 'focusout']) listen(name, () => glide(null), keys);

  listen('contextmenu', event => event.preventDefault());
  return hands;
}
