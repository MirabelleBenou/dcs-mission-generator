/**
 * What the user is doing while the page is written again. A field that is left writes the mission, and the mission writes the panel. Done
 * at once, that takes away the next field while the finger, the mouse or the Tab key is reaching it, and what is typed then goes nowhere.
 */

/** A release that the browser does not tell must not hold the page for ever. */
const LONGEST_MS = 1000;
/** Fields of several pieces, each of which is a change: they are done with when they are left. */
const IN_PIECES = ['time', 'date'];
export const isInPieces = ({ type }) => IN_PIECES.includes(type);

const isTyped = target => target.matches('textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file])');

/**
 * @returns {{ whenFree: (run: () => void, isElsewhere?: boolean) => void, isDone: () => void }}  `whenFree` runs now, or once the user has
 *   reached what he goes to, or has finished what he types; `isElsewhere`: what he types is on its way out; `isDone`: it was run by
 *   another way
 */
export function lookAfter() {
  let isDown = false, isLeaving = false, typing = null, waiting = null, limit = 0;
  const isDone = () => {
    clearTimeout(limit);
    waiting = null;
  };
  const flush = () => {
    const run = waiting;
    isDone();
    run?.();
  };
  const leave = () => {
    isLeaving = true;
    setTimeout(() => {
      isLeaving = false;
      if (!isDown && !isTyping()) flush();
    });
  };
  const isTyping = () => typing !== null && typing === document.activeElement;
  const isStill = target => document.activeElement === target && !isDown;
  document.addEventListener('pointerdown', () => { isDown = true; }, true);
  // after the click that comes with the release: it needs the button that was pressed
  for (const name of ['pointerup', 'pointercancel']) {
    document.addEventListener(name, () => setTimeout(() => {
      isDown = false;
      if (!isTyping()) flush();
    }), true);
  }
  document.addEventListener('input', ({ target }) => { typing = isTyped(target) ? target : null; }, true);
  document.addEventListener('change', ({ target }) => {
    if (!isInPieces(target)) typing = null;
    if (!isStill(target)) leave();
  }, true);
  document.addEventListener('keydown', ({ key }) => key === 'Tab' && leave(), true);
  document.addEventListener('blur', () => {
    typing = null;
    leave();
  }, true);
  return { isDone, whenFree(run, isElsewhere = false) {
    if (!isLeaving && (isElsewhere || !isTyping())) return run();
    clearTimeout(limit);
    waiting = run;
    if (isDown) limit = setTimeout(flush, LONGEST_MS);
    return undefined;
  } };
}

// ---- the field that was in hand, found again in the panel that takes the place of the old one

/** The Route Planner puts a button of its own before each list, and hides the list. */
const controlOf = element => (element.matches('.tbm-trigger') ? element.nextElementSibling ?? element : element);
/** What names a control from one drawing to the next: the head of a section says its summary too, which changes. */
const keyOf = element => element.name || element.closest('.ui-fold-head') && element.closest('[data-fold]')?.dataset.fold
  || element.getAttribute('aria-label') || (element.labels?.[0] ?? element).textContent;
const alike = (area, { tagName }, key) => [...area.querySelectorAll(tagName)].filter(element => keyOf(element) === key);
const controlsOf = area => [...area.querySelectorAll('button, input, select, textarea, a[href]')];

/** What is seen of a control: the Route Planner hides a list behind its button. */
const topOf = control => (control.closest('.mg-field') ?? control).getBoundingClientRect().top;

/**
 * @returns {{ control: HTMLElement, key: string, place: number, rank: number, top: number, caret: number[] | null } | null}  `place`: among
 *   those that are called the same; `rank`: among all; `caret`: what is selected in its text
 */
export function inHand(area) {
  const active = document.activeElement;
  if (!area.contains(active)) return null;
  const control = controlOf(active), key = keyOf(control);
  return { control, key, place: alike(area, control, key).indexOf(control), rank: controlsOf(area).indexOf(control), top: topOf(control),
    caret: Number.isInteger(control.selectionStart) ? [control.selectionStart, control.selectionEnd] : null };
}

/**
 * The texts that were refused, with the reason: the next change of anything else would wipe them out, and nobody would know that they were
 * never taken.
 * @returns {{ control: HTMLElement, key: string, place: number, text: string, why: string }[]}
 */
export const refusedIn = area => [...area.querySelectorAll('[aria-invalid=true]')].filter(isTyped).map(control => ({ control,
  key: keyOf(control), place: alike(area, control, keyOf(control)).indexOf(control), text: control.value,
  why: document.getElementById(control.getAttribute('aria-describedby'))?.textContent ?? '' }));

/** @param {ReturnType<typeof refusedIn>} refused */
export function refuseAgain(area, refused) {
  for (const { control: old, key, place, text, why } of refused) {
    const control = alike(area, old, key)[place];
    if (!control || !why) continue;
    control.value = text;
    control.closest('.mg-field')?.refuse?.(why);
  }
}

const focus = element => element?.focus({ preventScroll: true });

/** Puts it back in hand, with its caret, where it was on the screen. @param {ReturnType<typeof inHand>} held */
export function giveBack(area, held) {
  // the lists are dressed a little later, and are then taller: meanwhile, the browser does not move the area to follow them
  area.style.overflowAnchor = 'none';
  requestAnimationFrame(() => { area.style.overflowAnchor = ''; });
  if (!held) return;
  // one that is gone leaves the focus to what stands in its place: from the top of the page, nobody finds his way back
  const control = alike(area, held.control, held.key)[held.place] ?? controlsOf(area)[held.rank];
  if (!control) return;
  if (control.matches('select')) setTimeout(() => focus(control.parentElement?.querySelector('.tbm-trigger')));
  else focus(control);
  if (held.caret && Number.isInteger(control.selectionStart)) control.setSelectionRange(...held.caret);
  const stay = () => { if (control.isConnected) area.scrollTop += topOf(control) - held.top; };
  stay();
  requestAnimationFrame(stay);
}
