/**
 * The finger and the mouse on the marks of the map: the same gestures for both, and the arrows of the keyboard for the mark that has the
 * focus. What a mark holds is its `data-grip`; what happens then is said by gestures.js.
 *
 * @typedef {{ move: (point: { x: number, y: number }, spot: { x: number, y: number }) => void, end: () => void, cancel: () => void }} Drag
 *   `point` in DCS metres, `spot` in pixels of the map, with `finger` when it is one: it hides what is under it
 * @typedef {{ shift: (pixels: { right: number, down: number }) => void, end: () => void }} Nudge  `pixels`: since the first press
 * @typedef {Object} Hands
 * @property {(grip: string, from: { x: number, y: number }) => Drag | null} hold  what moving this grip does; null leaves the map its pan
 * @property {(spot: { x: number, y: number }, shift: boolean) => Drag | null} frame  what a drag does where nothing is taken hold of, or
 *   with the Shift key; null leaves the map its pan
 * @property {(grip: string, shift: boolean, point?: { x: number, y: number } | null) => void} tap  `shift`: with the Shift key; `point`:
 *   where the hand is, in DCS metres, none for a key
 * @property {(grip: string) => Nudge | null} nudge  what the arrows do to this grip
 */
import { map } from '../rp.js';
import { pointUnder } from './where.js';

const SLOP_PX = { mouse: 4, touch: 9, pen: 6 };
const LATE_CLICK_MS = { mouse: 50, touch: 400, pen: 400 };
const ARROWS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

/** What is under the hand. The marks of the units are wider than their arrows: where some overlap, it is the closest, not the top one. */
function gripOf(event) {
  const top = event.target.closest?.('[data-grip]')?.dataset.grip, { clientX: x, clientY: y } = event;
  if (!top?.startsWith('unit ') || x === undefined) return top;
  const far = mark => {
    const { left, right, top: above, bottom } = mark.getBoundingClientRect();
    return Math.hypot((left + right) / 2 - x, (above + bottom) / 2 - y);
  };
  return document.elementsFromPoint(x, y).map(element => element.closest('[data-grip^="unit "]')).filter(Boolean)
    .sort((a, b) => far(a) - far(b))[0]?.dataset.grip ?? top;
}

/** What a tap is for: the disc of several groups is there to be dragged, a tap goes through it to the group that it covers. */
export function tapped(event) {
  const grip = gripOf(event), { clientX: x, clientY: y } = event;
  if (!grip?.startsWith('several') || x === undefined) return grip;
  const under = document.elementsFromPoint(x, y).map(element => element.closest('.mg-mark[data-grip]')?.dataset.grip);
  return under.find(other => other?.startsWith('group ') || other?.startsWith('unit ')) ?? grip;
}

/** @param {Hands} hands */
export function listenToHands({ hold, frame, tap, nudge }) {
  const container = map().getContainer();
  let held = null, deafUntil = 0;

  const release = () => {
    if (!held) return;
    cancelAnimationFrame(held.frame);
    if (held.panned) map().dragging.enable();
    held = null;
  };
  const cancel = () => {
    if (held?.moving) held.drag.cancel();
    release();
  };
  const spotOf = event => {
    const { left, top } = container.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top, finger: event.pointerType === 'touch' };
  };
  const onMap = event => !event.target.closest('.leaflet-control, button, a, input');
  const follow = () => {
    const { drag, last } = held;
    held.frame = 0;
    drag.move(pointUnder(last), spotOf(last));
  };

  container.addEventListener('pointerdown', event => {
    if (held) return cancel();                 // a second finger: the two of them zoom
    if (!event.isPrimary || event.button !== 0) return undefined;
    const grip = gripOf(event), taken = grip && !event.shiftKey ? hold(grip, pointUnder(event)) : null;
    const drag = taken ?? (onMap(event) ? frame(spotOf(event), event.shiftKey) : null);
    if (!drag) return undefined;
    held = { drag, start: event, last: event, moving: false, frame: 0, panned: map().dragging.enabled() };
    map().dragging.disable();
    return undefined;
  }, true);

  container.addEventListener('pointermove', event => {
    if (!held || event.pointerId !== held.start.pointerId) return;
    const { start } = held;
    held.last = event;
    if (!held.moving) {
      if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < SLOP_PX[start.pointerType]) return;
      held.moving = true;
      container.setPointerCapture(start.pointerId);
    }
    held.frame ||= requestAnimationFrame(follow);
  });

  container.addEventListener('pointerup', event => {
    if (!held || event.pointerId !== held.start.pointerId) return;
    if (held.moving) {
      held.last = event;
      follow();
      held.drag.end();
      deafUntil = event.timeStamp + LATE_CLICK_MS[event.pointerType];       // the hour of the hand: a busy page hears it later
    }
    release();
  });
  container.addEventListener('pointercancel', cancel);
  // a long press on the ground gives its coordinates; on something that is held, it is only a slow hand
  container.addEventListener('contextmenu', event => {
    if (!held) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !held?.moving) return;
    event.stopPropagation();
    cancel();
  }, true);

  // the map must not hear of a tap on a mark, which would be a tap on the ground, nor of the click that a browser makes up after a drag
  container.addEventListener('click', event => {
    const grip = tapped(event), afterDrag = event.timeStamp < deafUntil;
    if (!grip && !afterDrag) return;
    event.stopPropagation();
    if (!afterDrag) tap(grip, event.shiftKey, event.detail ? pointUnder(event) : null);
  }, true);

  listenToKeys(container, tap, nudge);
}

/**
 * Enter taps the mark that has the focus; the arrows move it, and the whole press is one gesture.
 * @param {HTMLElement} container  of the marks @param {Hands['tap']} tap @param {Hands['nudge']} nudge
 */
export function listenToKeys(container, tap, nudge) {
  let press = null;
  const end = () => {
    press?.nudge?.end();
    press = null;
  };
  container.addEventListener('keydown', event => {
    const grip = gripOf(event), arrow = ARROWS[event.key];
    if (!grip || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      tap(grip, event.shiftKey);
    }
    if (!arrow) return;
    event.preventDefault();
    event.stopPropagation();
    if (press?.grip !== grip) {
      end();
      press = { grip, right: 0, down: 0, nudge: nudge(grip) };
    }
    const size = event.shiftKey ? 1 : 10;
    press.right += arrow[0] * size;
    press.down += arrow[1] * size;
    press.nudge?.shift(press);
  }, true);
  container.addEventListener('keyup', event => event.key in ARROWS && end());
  container.addEventListener('focusout', end);
}
