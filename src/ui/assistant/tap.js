/**
 * One touch is enough on the panel while the keyboard of the screen is open. Without this, the focus goes to the button before the click:
 * the keyboard leaves, the sheet moves, the button is no longer under the finger and the click is lost. A touch is taken as the finger
 * lifts, where the button was when it came down, and the browser then makes no click of its own. The mouse and the keys are left to the
 * browser, and so is all that is no button, the lists included, though a button opens them.
 */

/** @param {HTMLElement} panel  all its buttons, those that are written later too */
export function byTouch(panel) {
  let press = null;
  const forget = () => { press = null; };
  const isOn = ({ clientX: x, clientY: y }) => {
    const { left, right, top, bottom } = press.box;
    return x >= left && x <= right && y >= top && y <= bottom;
  };
  panel.addEventListener('touchstart', ({ target, touches }) => {
    const button = touches.length === 1 && target.closest('button:not(.tbm-trigger)');
    press = button ? { button, id: touches[0].identifier, box: button.getBoundingClientRect() } : null;
  }, { passive: true });
  panel.addEventListener('touchmove', ({ touches }) => {
    if (press && !isOn(touches[0])) forget();
  }, { passive: true });
  // the browser takes the finger to scroll what is around
  ['touchcancel', 'pointercancel'].forEach((type) => panel.addEventListener(type, forget));
  panel.addEventListener('touchend', (event) => {
    const finger = press && [...event.changedTouches].find(({ identifier }) => identifier === press.id);
    const button = finger && isOn(finger) && event.cancelable && press.button;
    forget();
    if (!button) return;
    event.preventDefault();
    if (button.disabled) return;
    // the keyboard leaves, as it does when a button takes the focus; what is then run may give the field the focus back
    if (document.activeElement?.matches('textarea, input')) document.activeElement.blur();
    button.click();
  });
}
