/**
 * The hands on the view: one finger or the left button turns; two fingers, the right button or the Shift key slide the ground; a pinch or
 * the wheel comes closer. What a finger holds goes along with it instead. The arrows slide the ground too, and turn with the Shift key;
 * + and − come closer.
 */
import { clamp } from './vectors.js';

const STILL_PX = 7;                            // a finger that moved less than that is a tap
const WHEEL_REST_MS = 160;
const TURN_PX = 24;
/** Where the ground goes when one goes there. */
export const ARROWS = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
const KEY_ZOOMS = { '+': 0.86, '=': 0.86, '-': 1.16 };
/** What lies over the canvas and is part of the view for a hand: a short tap on it still presses it. The commands are not. */
const OVER = '.mg-3d-label, .mg-3d-ruler, .mg-3d-sight, .mg-3d-line, .mg-3d-turn, .mg-3d-offer, .mg-3d-refused';

/** Where a finger is, in pixels of the canvas; the corner that stays when a coarser picture is shown larger is the lower left one. */
export function placeOn(canvas, { clientX, clientY }) {
  const { left, bottom } = canvas.getBoundingClientRect();
  return [clientX - left, clientY - bottom + canvas.clientHeight];
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ camera: () => import('./camera.js').Camera | null, redraw: () => void, glide: (way: number[] | null) => void,
 *   step: (way: number[]) => void,
 *   tap: (at: [number, number]) => void, hold: (at: [number, number]) => Drag | null, hover: (at: [number, number]) => void,
 *   keys?: HTMLElement }} parts  `keys`: what holds the canvas and what lies over it; it hears the keyboard and the hands
 *   `glide`: goes on that way, until it is told null; `step`: goes a step further;
 *   `hold`: what a finger that comes down there takes along, null when it turns the view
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
export function listenToHands(canvas, { camera, redraw, glide, step, tap, hold, hover, keys = canvas }) {
  const fingers = new Map(), hands = { busy: false, stop: () => clearTimeout(rest) };
  let moved = 0, pinch = null, rest = 0, held = null, sliding = null;

  const placeOf = event => placeOn(canvas, event);
  const start = () => {
    hands.busy = true;
    camera().settle();
  };
  const pinchNow = () => {
    const [a, b] = [...fingers.values()].map(({ at }) => at);
    return { middle: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], apart: Math.max(8, Math.hypot(a[0] - b[0], a[1] - b[1])) };
  };
  const isView = ({ target }) => target === canvas || Boolean(target.closest(OVER));
  const listen = (name, fn, element = keys) => element.addEventListener(name, event => camera()?.frame && fn(event), { passive: false });

  /** The two fingers are told one after the other: between them, they seem to come closer. */
  const followPinch = () => {
    const before = pinch;
    pinch = pinchNow();
    camera().pinch(before.apart / pinch.apart, pinch.middle);
    if (camera().mode === 'unit') camera().turn(pinch.middle[0] - before.middle[0], pinch.middle[1] - before.middle[1]);
  };
  /** From here on, what is under the hand goes with it. Asked of the eye as it is now: it may have moved since the last picture. */
  const grab = at => {
    camera().compute(performance.now());
    camera().grab(at);
  };
  hands.follow = () => {
    if (pinch?.late && fingers.size > 1) followPinch();
    if (sliding) camera().carry(sliding);
    sliding = null;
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
    if (fingers.size > 1 || fingers.has(event.pointerId) || !isView(event)) return;     // the handle has taken its finger already
    const over = event.target !== canvas;
    const drag = !over && !fingers.size && !event.button && !event.shiftKey && hold(placeOf(event));
    if (drag) return hands.take(event, drag);
    hands.drop();                                      // a second finger: the two of them come closer
    if (!over) canvas.setPointerCapture(event.pointerId);             // over it, the canvas only takes the finger once it moves
    if (!fingers.size) moved = 0;
    fingers.set(event.pointerId, { at: placeOf(event), slides: event.button > 0 || event.shiftKey, over });
    start();
    sliding = null;
    if (fingers.size < 2) {
      if (fingers.get(event.pointerId).slides) grab(placeOf(event));
      return;
    }
    moved = Infinity;
    for (const id of fingers.keys()) canvas.setPointerCapture(id);
    pinch = pinchNow();
    grab(pinch.middle);
  });

  listen('pointermove', event => {
    const finger = fingers.get(event.pointerId);
    if (!finger) return event.pointerType === 'mouse' && event.target === canvas && hover(placeOf(event));
    const at = placeOf(event), dx = at[0] - finger.at[0], dy = at[1] - finger.at[1];
    finger.at = at;
    moved += Math.hypot(dx, dy);
    if (finger.over && moved > STILL_PX) canvas.setPointerCapture(event.pointerId);   // no tap any more
    if (held) {
      if (!held.moving && moved <= STILL_PX) return;
      Object.assign(held, { at, moving: true, late: true });
    } else if (fingers.size > 1) pinch.late = true;
    else if (finger.slides && camera().mode === 'table') sliding = at;
    else if ((finger.slides || moved > STILL_PX) && !finger.holds) camera().turn(dx, dy);
    redraw();
  });

  for (const name of ['pointerup', 'pointercancel']) {
    listen(name, event => {
      const finger = fingers.get(event.pointerId);
      hands.follow();
      if (!fingers.delete(event.pointerId)) return;
      for (const other of fingers.values()) other.holds = true;         // two fingers never leave at once: the last one turns nothing
      if (fingers.size) return;
      hands.busy = false;
      if (name === 'pointercancel') hands.drop();
      if (held?.moving) held.drag.end();
      held = null;
      if (name === 'pointerup' && moved <= STILL_PX && !finger.slides && !finger.over) tap(finger.at);
      redraw();
    });
  }

  listen('wheel', event => {
    if (!isView(event)) return;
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
    if (key in ARROWS && !shiftKey) return repeat ? glide(ARROWS[key]) : step(ARROWS[key]);
    camera().settle();
    if (key in ARROWS) camera().turn(...ARROWS[key].map(way => way * TURN_PX));
    else camera().zoom(KEY_ZOOMS[key]);
    redraw();
  }, keys);

  for (const name of ['keyup', 'focusout']) listen(name, () => glide(null), keys);

  listen('contextmenu', event => isView(event) && event.preventDefault());
  return hands;
}
