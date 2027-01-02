/**
 * One touch is enough while the keyboard of the screen is open. Without this, the focus goes to the button before the click: the keyboard
 * leaves, the sheet moves, the button is no longer under the finger and the click is lost. A touch is taken as the finger lifts, where the
 * button was when it came down, and the browser then makes no click of its own. The mouse and the keys are left to the browser.
 */

/** @param {HTMLButtonElement} button  @returns {HTMLButtonElement}  the same one */
export function byTouch(button) {
  let press = null;
  const forget = () => { press = null; };
  const isOn = ({ clientX: x, clientY: y }) => {
    const { left, right, top, bottom } = press.box;
    return x >= left && x <= right && y >= top && y <= bottom;
  };
  button.addEventListener('touchstart', ({ touches }) => {
    press = touches.length === 1 ? { id: touches[0].identifier, box: button.getBoundingClientRect() } : null;
  }, { passive: true });
  button.addEventListener('touchmove', ({ touches }) => {
    if (press && !isOn(touches[0])) forget();
  }, { passive: true });
  // the browser takes the finger to scroll what is around
  ['touchcancel', 'pointercancel'].forEach((type) => button.addEventListener(type, forget));
  button.addEventListener('touchend', (event) => {
    const finger = press && [...event.changedTouches].find(({ identifier }) => identifier === press.id);
    const isTouch = Boolean(finger) && isOn(finger) && event.cancelable;
    forget();
    if (!isTouch) return;
    event.preventDefault();
    if (button.disabled) return;
    // the keyboard leaves, as it does when a button takes the focus; what is then run may give the field the focus back
    if (document.activeElement?.matches('textarea, input')) document.activeElement.blur();
    button.click();
  });
  return button;
}
