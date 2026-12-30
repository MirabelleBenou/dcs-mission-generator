/** Four arrows that move the view, around the compass: a touch goes a step further, and as long as one holds, it goes on. */
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { ARROWS } from './hands.js';

const HOLD_MS = 260, STEP_PX = 110, STEP_MS = 220;
const PLACES = { up: 'ArrowUp', left: 'ArrowLeft', right: 'ArrowRight', down: 'ArrowDown' };

/**
 * @param {import('./stage.js').Stage} stage @param {HTMLElement} middle  what stands between the arrows @param {boolean} disabled
 * @returns {HTMLElement}
 */
export function padOf(stage, middle, disabled) {
  const arrow = place => {
    const way = ARROWS[PLACES[place]], name = `view3d.${place}`;
    let hold = 0;
    const step = () => {
      const { camera } = stage, [dx, dy] = way;
      camera.settle();
      stage.go(() => camera.slide(dx * STEP_PX, dy * STEP_PX), STEP_MS);
    };
    const release = () => {
      clearTimeout(hold);
      stage.glide(null);
    };
    // the finger does the step as it comes down; a click without one is a key
    const element = button({ label: t(name), icon: 'pan', iconOnly: true, name, disabled, onClick: event => event?.detail || step() });
    element.addEventListener('pointerdown', event => {
      if (event.button) return;
      element.setPointerCapture(event.pointerId);
      step();
      hold = setTimeout(() => stage.glide(way), HOLD_MS);
    });
    for (const ending of ['pointerup', 'pointercancel', 'lostpointercapture']) element.addEventListener(ending, release);
    element.addEventListener('contextmenu', event => event.preventDefault());
    return element;
  };
  return el('div', { class: 'mg-3d-pad', role: 'group', 'aria-label': t('view3d.pad') }, arrow('up'), arrow('left'), middle, arrow('right'),
    arrow('down'));
}
