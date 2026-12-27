/** The hands on the plan of a template of the user: a unit is touched, dragged, or pushed with the arrows, a metre at a time. */
import { moveUnit } from '../../../core/templates-own.js';
import { t } from '../../i18n.js';
import { refusalText } from '../../refusals.js';
import { heightText } from '../../units.js';
import { placeOf } from './plan.js';

const FINGER_PX = 24, STILL_PX = 4;
const ARROWS = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] };
const FAST = 10;                               // with Shift

/** « 90 m devant, 12 m à gauche ». */
export function placeText({ ahead, right }) {
  const said = [[ahead, 'ahead', 'behind'], [right, 'right', 'left']].filter(([metres]) => Math.round(metres) !== 0)
    .map(([metres, more, less]) => t(`templates.place.${metres > 0 ? more : less}`, { distance: heightText(Math.abs(metres)) }));
  return said.join(', ') || t('templates.place.middle');
}

/**
 * @param {SVGElement} plan  of `own`, from plan.js
 * @param {{ own: import('../../../core/templates-own.js').OwnTemplate, chosen: number, tables: Object, onPick: (index: number) => void,
 *   onMoved: (next: Object, index: number) => void, onRemove: () => void, say: (text: string) => void }} parts
 *   `onMoved`: once, at the end; a place that is refused leaves the unit at the last one that was not
 */
export function listenToPlan(plan, { own, chosen, tables, onPick, onMoved, onRemove, say }) {
  const elements = [...plan.querySelectorAll('[data-unit]')];
  let drag = null;

  /** The unit under a finger: the closest one, if it is close enough. */
  const unitAt = ({ clientX, clientY }) => {
    const away = elements.map(element => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return Math.max(0, Math.hypot(clientX - (left + right) / 2, clientY - (top + bottom) / 2) - (right - left) / 2);
    });
    const least = Math.min(...away);
    return least <= FINGER_PX ? away.indexOf(least) : -1;
  };

  /** Tries a place; gives the template with the unit there, or null once the refusal is said. */
  const tried = (index, place) => {
    try {
      const next = moveUnit(own, index, place, tables);
      say(placeText(next.units[index]));
      return next;
    } catch (error) {
      if (!error.code) throw error;
      say(refusalText(error));
      return null;
    }
  };

  plan.addEventListener('pointerdown', event => {
    const index = drag || event.button ? -1 : unitAt(event);
    if (index < 0) return;
    plan.focus({ preventScroll: true });
    plan.setPointerCapture(event.pointerId);
    drag = { index, from: event, next: null, moved: false, metresPerPx: 1 / plan.getScreenCTM().a };
    elements.forEach((element, i) => element.classList.toggle('mg-on', i === index));
  });

  plan.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.from.pointerId) return;
    const { index, from, metresPerPx } = drag, dx = event.clientX - from.clientX, dy = event.clientY - from.clientY;
    drag.moved ||= Math.hypot(dx, dy) > STILL_PX;
    if (!drag.moved) return;
    const { ahead, right, headingDeg } = own.units[index];
    const next = tried(index, { ahead: Math.round(ahead - dy * metresPerPx), right: Math.round(right + dx * metresPerPx) });
    if (!next) return;
    drag.next = next;
    elements[index].setAttribute('transform', placeOf({ x: next.units[index].ahead, y: next.units[index].right, headingDeg }));
  });

  const drop = event => {
    if (!drag || event.pointerId !== drag.from.pointerId) return;
    const { index, next } = drag;
    drag = null;
    if (next && event.type === 'pointerup') onMoved(next, index);
    else onPick(index);
  };
  plan.addEventListener('pointerup', drop);
  plan.addEventListener('pointercancel', drop);
  // the window scrolls under a finger, except when it starts on a unit
  plan.addEventListener('touchstart', event => unitAt(event.touches[0]) >= 0 && event.preventDefault(), { passive: false });

  plan.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || !own.units.length) return;
    if (event.key === 'Delete' || event.key === 'Backspace') onRemove();
    else if (event.key in ARROWS) {
      const step = event.shiftKey ? FAST : 1, [ahead, right] = ARROWS[event.key], unit = own.units[chosen];
      const next = tried(chosen, { ahead: unit.ahead + ahead * step, right: unit.right + right * step });
      if (next) onMoved(next, chosen);
    } else return;
    event.preventDefault();
  });
}
