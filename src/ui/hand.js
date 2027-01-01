/**
 * What the user is doing while the page is written again. A field that is left writes the mission, and the mission writes the panel. Done
 * at once, that takes away the next field while the finger, the mouse or the Tab key is reaching it, and what is typed then goes nowhere.
 */

/** A release that the browser does not tell must not hold the page for ever. */
const LONGEST_MS = 1000;
/** Fields of several pieces, each of which is a change: they are done with when they are left. */
const IN_PIECES = ['time', 'date'];
export const isInPieces = ({ type }) => IN_PIECES.includes(type);

/** Did the hand that left a field touch something, or did a key do it? */
let isTouch = false;

const isTyped = target => target.matches('textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file])');

/** A box says that it changed after its click, if it is still in the page; and a click on its words is followed by another one, on it. */
const isHalfDone = target => target.matches('[type=checkbox], [type=radio]') || (Boolean(target.closest('label'))
  && !target.matches('input, button'));

/**
 * @returns {{ whenFree: (run: () => void, how?: { isElsewhere?: boolean, isByItself?: boolean }) => void, isDone: () => void }}
 *   `whenFree` runs now, or once the user has reached what he goes to, or has finished what he types; `isElsewhere`: what he types is on
 *   its way out; `isByItself`: nothing that he did asks for it, so it also waits for him to let go of what he holds, an arrow that he
 *   turns; `isDone`: it was run by another way
 */
export function lookAfter() {
  let isDown = false, isLeaving = false, typing = null, waiting = null, limit = 0;
  const isDone = () => {
    clearTimeout(limit);
    waiting = null;
  };
  const flush = () => {
    const run = waiting;
    if (isDown || isTyping()) return;
    isDone();
    run?.();
  };
  const isTyping = () => typing !== null && typing === document.activeElement;
  /** Between two fields: the focus is on neither. */
  const leave = () => {
    isLeaving = true;
    setTimeout(() => {
      isLeaving = false;
      flush();
    });
  };
  document.addEventListener('pointerdown', () => { [isDown, isTouch] = [true, true]; }, true);
  for (const name of ['pointerup', 'pointercancel']) {
    document.addEventListener(name, () => {
      isLeaving = false;
      // the click comes just after, and needs what was pressed; a hand that slid away gives none
      setTimeout(() => {
        isDown = false;
        flush();
      });
    }, true);
  }
  // the click comes last: the focus is where it goes, and what was pressed does its work on the page that it was pressed on
  document.addEventListener('click', () => { [isDown, isLeaving] = [false, false]; }, true);
  document.addEventListener('click', ({ target }) => isHalfDone(target) || flush());
  document.addEventListener('input', ({ target }) => { typing = isTyped(target) ? target : null; }, true);
  document.addEventListener('change', ({ target }) => {
    if (!isInPieces(target)) typing = null;
    if (isTyped(target) && document.activeElement !== target) leave();
  }, true);
  document.addEventListener('keydown', ({ key }) => {
    isTouch = false;
    if (key === 'Tab') leave();
    if (key === 'Enter') typing = null;                        // an hour is whole, and is heard just after this
  }, true);
  document.addEventListener('blur', ({ target }) => {
    typing = null;
    if (target !== window && isTyped(target)) leave();
  }, true);
  return { isDone, whenFree(run, { isElsewhere = false, isByItself = false } = {}) {
    if (!isLeaving && !(isByItself && isDown) && (isElsewhere || !isTyping())) return run();
    clearTimeout(limit);
    waiting = run;
    if (isDown) limit = setTimeout(() => {
      isDown = false;
      flush();
    }, LONGEST_MS);
    return undefined;
  } };
}

/**
 * The caret goes back in a field whose text was just refused: the Tab key, or a touch beside, took it away. A hand that touched another
 * control knows where it goes: the field stays marked, and waits.
 */
export function keepInHand(control) {
  if (!isTyped(control)) return;
  setTimeout(() => {
    const { activeElement } = document, isWaiting = control.isConnected && control.getAttribute('aria-invalid') === 'true';
    if (!isWaiting || activeElement === control || (isTouch && activeElement?.matches('button, input, select, textarea, a[href]'))) return;
    control.focus({ preventScroll: true });
  });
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
    control.refuse?.(why, true);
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
  focus(control);
  if (control.matches('select')) {
    // its button comes a little later, and hides it: unless the hand has gone on meanwhile, that is where it goes
    setTimeout(() => [control, document.body].includes(document.activeElement)
      && focus(control.parentElement?.querySelector('.tbm-trigger')));
  }
  if (held.caret && Number.isInteger(control.selectionStart)) control.setSelectionRange(...held.caret);
  const stay = () => { if (control.isConnected) area.scrollTop += topOf(control) - held.top; };
  stay();
  requestAnimationFrame(stay);
}
