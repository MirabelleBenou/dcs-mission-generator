/**
 * The bricks of every screen: one function each, which returns an element. A brick keeps what the user types; the caller hears of it by
 * `onChange` and keeps the state. Texts are given already translated (`t(key)`); all of them enter the page as text.
 */
import { el, icon } from './dom.js';
import { isInPieces, keepInHand } from './hand.js';
import { t } from './i18n.js';
import { askBeforeLoss, foldAllIcons, hideMessage, isOpen, keepOpen, showMessage } from './rp.js';

let lastId = 0;
const newId = () => `mg-${++lastId}`;

/**
 * @param {{ label: string, onClick: () => void, icon?: string, primary?: boolean, quiet?: boolean, iconOnly?: boolean, disabled?: boolean,
 *   pressed?: boolean, name?: string }} options  `iconOnly`: the label becomes the tooltip and the accessible name; one `primary` button
 *   per screen; `name`: it keeps the focus when the panel is written again
 */
export function button({ label, onClick, icon: picture, primary, quiet, iconOnly, disabled, pressed, name }) {
  const look = ['mg-button', primary && 'mg-primary', quiet && 'mg-quiet', iconOnly && 'mg-icon-only'].filter(Boolean).join(' ');
  return el('button', { type: 'button', class: look, name, onclick: onClick, disabled, title: iconOnly && label,
    'aria-label': iconOnly && label, 'aria-pressed': pressed === undefined ? null : String(pressed) },
  picture && icon(picture), !iconOnly && label);
}

/** The button says something else, without being drawn again. @param {HTMLElement} element @param {string} label */
export const relabel = (element, label) => { element.lastChild.data = label; };

/** A line of help or of state. @param {string} text */
export const note = text => el('p', { class: 'mg-note' }, text);

/** Something to know before going on. @param {{ title: string, text: string }} options */
export const notice = ({ title, text }) => el('div', { class: 'mg-notice', role: 'note' }, el('b', {}, title), ' ', text);

/** Says that a function is not there yet, and which version brings it. @param {string} version */
export const planned = version => el('small', { class: 'mg-planned' }, t('planned', { version }));

/**
 * A choice with its explanation. Without `onClick` it is not a button: it says which version brings it.
 * @param {{ icon: string, title: string, text: string | Node, onClick?: (event: Event) => void, version?: string, name?: string,
 *   pressed?: boolean, disabled?: boolean }} options  `name`: it keeps the focus when the panel is written again; `pressed`: is it the one
 *   of its group that holds now?
 */
export function card({ icon: picture, title, text, onClick, version, name, pressed, disabled }) {
  const content = [icon(picture), el('span', {}, el('b', {}, title), el('small', {}, text), !onClick && version && planned(version))];
  if (!onClick) return el('div', { class: 'mg-card' }, ...content);
  return el('button', { type: 'button', class: 'mg-card', name, disabled, 'aria-pressed': pressed === undefined ? null : String(pressed),
    onclick: onClick }, ...content);
}

// ---- folding sections

/**
 * A section that folds: the whole header is the button, and shows one line of summary when folded. Its state is kept on the device.
 * @param {{ id: string, title: string, body: (Node|string)[] | (() => (Node|string|null|false)[]), summary?: string,
 *   open?: boolean }} options  `open`: the first time (true); `body` as a function is called when the section first opens
 */
export function section({ id, title, body, summary = '', open = true }) {
  const now = isOpen(id, open);
  const content = el('div', { class: 'mg-section-body', id: newId(), hidden: !now });
  const head = el('button', { type: 'button', class: 'ui-fold-head', 'aria-expanded': String(now), 'aria-controls': content.id,
    onclick: () => fold(element, head.getAttribute('aria-expanded') === 'false') },
  el('span', { class: 'mg-section-title' }, title), summary && el('span', { class: 'ui-sum' }, summary));
  const element = el('section', { class: 'mg-section', 'data-fold': id }, el('div', { class: 'ui-fa-box' }, head), content);
  element.fill = () => {
    if (!content.hasChildNodes()) content.append(...el('div', {}, ...(typeof body === 'function' ? body() : body)).childNodes);
  };
  if (now || typeof body !== 'function') element.fill();
  return element;
}

/** Brings a field of the panel into view, and in hand. @param {string} name */
export function showField(name) {
  const field = document.querySelector(`.mg-panel [name="${name}"]`);
  // a list that has a search: its button stands for the field, which is hidden
  const box = field?.closest('.mg-field'), shown = box?.querySelector('button') ?? field;
  box?.scrollIntoView({ block: 'center' });
  shown?.focus({ preventScroll: true });
}

function fold(element, open) {
  if (open) element.fill();
  element.querySelector('.ui-fold-head').setAttribute('aria-expanded', String(open));
  element.querySelector('.mg-section-body').hidden = !open;
  keepOpen(element.dataset.fold, open);
  drawFoldAll(element.parentElement);
}

/**
 * Puts "Fold all" at the right of the headers of the sections of an element, from two of them on. To call once they are in the page.
 * @param {Element} parent
 */
export function drawFoldAll(parent) {
  const all = [...parent.querySelectorAll(':scope > .mg-section')];
  const anyOpen = all.some(element => !element.querySelector('.mg-section-body').hidden);
  foldAllIcons(all.map(element => element.querySelector('.ui-fold-head')), anyOpen, () => all.forEach(element => fold(element, !anyOpen)));
}

// ---- fields

/** What a field was told by its `onChange`: the reason of a refusal, or ''. */
const reasonOf = reply => (typeof reply === 'string' ? reply : '');

/**
 * A control with its label, and the reason of a refusal right under it. `refuse(reason)` marks it, `refuse('')` clears the mark.
 * @param {{ label: string, control: HTMLElement, around?: HTMLElement, help?: string, hideLabel?: boolean }} options  `around`: what to
 *   show, when it holds the control; `hideLabel`: the control says its label itself
 * @returns {HTMLElement & { refuse: (reason: string) => void }}
 */
export function field({ label, control, around = control, help, hideLabel }) {
  control.id ||= newId();
  const reason = refusable(control);
  const element = el('div', { class: 'mg-field' }, !hideLabel && el('label', { for: control.id }, label), around,
    help && note(help), reason);
  element.refuse = control.refuse;
  return element;
}

/**
 * Gives a control its `refuse(reason, isAgain)`: what was typed stays, marked, with the reason, and the caret goes back in it. The mark
 * goes away with the next letter. `isAgain`: it is only shown again, and the hand may be elsewhere.
 * @param {HTMLElement} control
 * @param {HTMLElement} [reason]  that of the control beside, when both share a line
 * @returns {HTMLElement}  the line of the reason, to put right under the control
 */
export function refusable(control, reason = el('p', { class: 'mg-refusal', role: 'alert', hidden: true })) {
  control.id ||= newId();
  reason.id ||= `${control.id}-why`;
  let refused = null;
  const show = why => {
    if (why || control.getAttribute('aria-invalid') === 'true') {
      reason.textContent = why;
      reason.hidden = !why;
    }
    control.setAttribute('aria-invalid', String(Boolean(why)));
    if (why) control.setAttribute('aria-describedby', reason.id);
    else control.removeAttribute('aria-describedby');
  };
  control.refuse = (why, isAgain = false) => {
    refused = why && { text: control.value, why };
    show(why);
    if (why && !isAgain) keepInHand(control);
  };
  // the same text typed once more is no change for the browser, which tells nobody
  const isSame = () => refused && control.value === refused.text && control.getAttribute('aria-invalid') !== 'true';
  const leave = () => { if (isSame()) control.refuse(refused.why); };
  control.addEventListener('input', () => show(''));
  control.addEventListener('blur', leave);
  control.addEventListener('keydown', ({ key }) => key === 'Enter' && leave());
  return reason;
}

/**
 * Hears of what is typed once it is whole. An hour and a day are typed in pieces, and the browser tells each of them as a change: « 07:15 »
 * is 07:00 for a while. They are heard when the field is left, or at the Enter key; `run` is told when a piece is still missing.
 * @param {HTMLInputElement | HTMLTextAreaElement} control  with its first value
 * @param {(isWhole: boolean) => void} run
 */
export function whenTyped(control, run) {
  if (!isInPieces(control)) return control.addEventListener('change', () => run(true));
  let heard = control.value, wasWhole = true;
  const hear = () => {
    const isWhole = !control.validity.badInput;
    if (control.value === heard && isWhole === wasWhole) return;
    [heard, wasWhole] = [control.value, isWhole];
    run(isWhole);
  };
  control.addEventListener('blur', hear);
  control.addEventListener('keydown', ({ key }) => key === 'Enter' && hear());
  return undefined;
}

/**
 * A line, or several, of text. A refused text stays in the field.
 * @param {{ label: string, value?: string, onChange: (value: string) => void, check?: (value: string) => string, type?: string,
 *   placeholder?: string, lines?: number, name?: string, help?: string }} options  `check` returns the reason of a refusal, or ''
 */
export function textField({ label, value = '', onChange, check = () => '', type = 'text', placeholder, lines = 1, name, help }) {
  const control = lines > 1 ? el('textarea', { rows: lines, placeholder, name })
    : el('input', { type, placeholder, name, autocomplete: 'off' });
  control.value = value;
  const element = field({ label, control, help });
  whenTyped(control, isWhole => {
    const why = isWhole ? check(control.value) : t('settings.incomplete');
    element.refuse(why);
    if (!why) onChange(control.value);
  });
  return element;
}

/**
 * A number between − and +. A comma is read as a point; what is not a number between min and max is refused, with the reason.
 * @param {{ label: string, value: number|null, onChange: (value: number|null) => string|void, min?: number, max?: number, step?: number,
 *   unit?: string, name?: string, bare?: boolean, hideLabel?: boolean, optional?: boolean, says?: (value: number) => string }} options
 *   `bare`: without − and +, for a number that nobody counts one by one; `optional`: it may be empty, which is null; `says`: how it is
 *   written, « 070 »; `onChange` may return the reason of a refusal
 */
export function numberField({ label, value, onChange, min = 0, max = Infinity, step = 1, unit, name, bare, hideLabel, optional,
  says = String }) {
  const control = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', name, class: 'mg-number' });
  const move = way => button({ label: t(way > 0 ? 'kit.more' : 'kit.less', { label }), icon: way > 0 ? 'plus' : 'minus', iconOnly: true,
    name: name && `${name}${way > 0 ? '+' : '-'}`, onClick: () => take(Math.min(max, Math.max(min, value + way * step))) });
  const [less, more] = [move(-1), move(1)];
  const show = () => {
    control.value = value === null ? '' : says(value);
    less.disabled = value === null || value <= min;
    more.disabled = value >= max;
  };
  const take = next => {
    const before = value;
    element.refuse('');
    value = next;
    show();
    const why = next === before ? '' : reasonOf(onChange(next));
    if (!why) return;
    value = before;                                            // the text stays; typed once more, it is refused once more
    element.refuse(why);
  };
  const around = el('div', { class: 'mg-stepper' }, !bare && less, control, unit && el('span', { class: 'mg-unit' }, unit), !bare && more);
  const element = field({ label, control, around, hideLabel });
  if (hideLabel) control.setAttribute('aria-label', label);
  control.addEventListener('change', () => {
    const isEmpty = control.value.trim() === '', typed = isEmpty ? NaN : Number(control.value.trim().replace(',', '.'));
    if (isEmpty && optional) take(null);
    else if (typed >= min && typed <= max && Number.isFinite(typed)) take(typed);
    else element.refuse(max === Infinity ? t('kit.atLeast', { min }) : t('kit.between', { min, max }));
  });
  show();
  return element;
}

/**
 * A choice between a few values, all of them in sight.
 * @param {{ label: string, value: string, options: { value: string, label: string|Node }[], onChange: (value: string) => string|void,
 *   name?: string, hideLabel?: boolean }} options  `hideLabel`: the label is only said, where the title above says it already;
 *   `onChange` may return the reason of a refusal: the choice then goes back to what it was
 */
export function segmented({ label, value, options, onChange, name, hideLabel }) {
  const buttons = options.map(option => el('button', { type: 'button', role: 'radio', name: name && `${name}=${option.value}`,
    onclick: () => choose(option.value) }, option.label));
  const mark = () => {
    const reached = Math.max(0, options.findIndex(option => option.value === value));     // the first one when nothing is chosen yet
    options.forEach((option, i) => {
      buttons[i].setAttribute('aria-checked', String(option.value === value));
      buttons[i].tabIndex = i === reached ? 0 : -1;
    });
  };
  const reason = el('p', { class: 'mg-refusal', role: 'alert', hidden: true });
  const choose = next => {
    const before = value;
    value = next;
    mark();
    const why = next === before ? '' : reasonOf(onChange(next));
    reason.textContent = why;
    reason.hidden = !why;
    if (why) value = before;
    mark();
  };
  const group = el('div', { class: 'mg-segmented', role: 'radiogroup', 'aria-label': label, onkeydown: event => {
    const next = moveByKey(event, buttons);
    if (next >= 0) choose(options[next].value);
  } }, ...buttons);
  mark();
  return el('div', { class: 'mg-field' }, !hideLabel && el('span', { class: 'mg-label', 'aria-hidden': 'true' }, label), group, reason);
}

/**
 * A box to tick: the whole line ticks it.
 * @param {{ label: string, value: boolean, onChange: (value: boolean) => void, name?: string }} options
 */
export function tick({ label, value, onChange, name, disabled }) {
  const control = el('input', { type: 'checkbox', name, checked: value, disabled, onchange: () => onChange(control.checked) });
  return el('label', { class: 'mg-tick' }, control, el('span', {}, label));
}

/**
 * A number between two others that slides. `onSlide` hears of each move, `onChange` of the last.
 * @param {{ label: string, value: number, min: number, max: number, step?: number, says: (value: number) => string, name?: string,
 *   onSlide?: (value: number) => void, onChange: (value: number) => string|void }} options  `says`: the value as it is read
 */
export function slider({ label, value, min, max, step = 1, says, name, onSlide = () => {}, onChange }) {
  const said = el('output', { class: 'mg-slider-value' });
  const control = el('input', { type: 'range', class: 'mg-slider', name, min, max, step });
  const show = () => {
    said.textContent = says(Number(control.value));
    control.setAttribute('aria-valuetext', said.textContent);
  };
  control.value = value;
  show();
  const element = field({ label, control, around: el('div', { class: 'mg-slider-line' }, control, said) });
  control.addEventListener('input', () => {
    show();
    onSlide(Number(control.value));
  });
  control.addEventListener('change', () => element.refuse(reasonOf(onChange(Number(control.value)))));
  return element;
}

const QUARTER_KEYS = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 45, PageDown: -45 };

/**
 * An arrow that turns: with a finger, the mouse or the arrows of the keyboard. `onTurn` hears of each move, `onChange` of the last.
 * @param {{ label: string, value: number, onTurn?: (deg: number) => void, onChange: (deg: number) => void, name?: string }} options
 */
export function dial({ label, value, onTurn = () => {}, onChange, name }) {
  const arrow = icon('heading');
  const element = el('button', { type: 'button', class: 'mg-dial', role: 'slider', name, title: label, 'aria-label': label,
    'aria-valuemin': 0, 'aria-valuemax': 359 }, arrow);
  let turned = false;
  const show = deg => {
    value = (Math.round(deg) + 360) % 360;
    arrow.style.transform = `rotate(${value}deg)`;
    element.setAttribute('aria-valuenow', value);
  };
  const follow = ({ clientX, clientY }) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    show(Math.atan2(clientX - left - width / 2, top + height / 2 - clientY) * 180 / Math.PI);
    turned = true;
    onTurn(value);
  };
  element.addEventListener('pointerdown', event => {
    turned = false;
    element.setPointerCapture(event.pointerId);
  });
  element.addEventListener('pointermove', event => element.hasPointerCapture(event.pointerId) && follow(event));
  element.addEventListener('lostpointercapture', () => turned && onChange(value));
  element.addEventListener('keydown', event => {
    const by = QUARTER_KEYS[event.key];
    if (!by) return;
    event.preventDefault();
    show(value + by);
    onChange(value);
  });
  show(value);
  return element;
}

/** Moves the focus in a row of buttons with the arrows, Home and End. Returns the place of the button that takes it, or -1. */
export function moveByKey(event, buttons) {
  const at = buttons.indexOf(event.target.closest('button')), last = buttons.length - 1;
  const to = { ArrowLeft: at - 1, ArrowUp: at - 1, ArrowRight: at + 1, ArrowDown: at + 1, Home: 0, End: last }[event.key];
  if (at < 0 || to === undefined || event.altKey || event.ctrlKey || event.metaKey) return -1;
  event.preventDefault();
  const next = (to + buttons.length) % buttons.length;
  buttons[next].focus();
  return next;
}

/**
 * @typedef {{ value: string, label: string, disabled?: boolean }} Option
 *
 * A list to choose from. The Route Planner dresses it like every list of the family.
 * @param {{ label: string, value: string, options: (Option | { group: string, options: Option[] })[],
 *   onChange: (value: string) => string|void, search?: boolean, name?: string, hideLabel?: boolean, categories?: { key: string,
 *   list: { id: string, label: string }[], of: (value: string) => string },
 *   elsewhere?: (query: string, found: number) => { label: string, run: () => void }[] }} options
 *   `elsewhere`: where to go for what is typed and that this list does not hold, a button each; `found`: how many lines answer
 *   `categories`: buttons above the open list, which opens on that of its value (categories.js); `of` says that of an option
 *   `onChange` may return the reason of a refusal: the list then goes back to its value
 */
export function select({ label, value, options, onChange, search, name, hideLabel, categories, elsewhere }) {
  const line = option => el('option', { value: option.value, disabled: option.disabled, 'data-right': option.note,
    'data-category': categories && option.value !== '' ? categories.of(option.value) : null }, option.label);
  const control = el('select', { 'data-search': search, name, 'aria-label': label, onchange: () => {
    if (control.value === value) return;
    const why = reasonOf(onChange(control.value));
    if (!why) {
      value = control.value;                                   // so that the first one can be chosen again
      return;
    }
    control.value = value;
    control.dispatchEvent(new Event('change', { bubbles: true }));
    element.refuse(why);
  } }, ...options.map(item => (item.group === undefined ? line(item) : el('optgroup', { label: item.group }, ...item.options.map(line)))));
  control.value = value;
  if (categories) control.categories = { ...categories, start: () => (value ? categories.of(value) : '') };
  if (elsewhere) control.elsewhere = elsewhere;
  const element = field({ label, control, hideLabel });
  return element;
}

// ---- windows and messages

/**
 * A window above the page. Escape, the cross and the backdrop close it; the Route Planner keeps the focus inside, and it goes back where
 * it was.
 * @param {{ title: string, body: (Node|string)[], actions?: HTMLElement[], wide?: boolean, onClose?: () => void }} options
 * @returns {{ element: HTMLElement, close: () => void }}
 */
export function openWindow({ title, body, actions = [], wide, onClose }) {
  const before = document.activeElement;
  const heading = el('h2', { class: 'ui-title', id: newId() }, title);
  const close = () => {
    if (!element.isConnected) return;
    element.remove();
    if (before?.isConnected) before.focus({ preventScroll: true });
    onClose?.();
  };
  const cross = el('button', { type: 'button', class: 'ui-close', 'aria-label': t('kit.close'), onclick: close }, '×');
  const element = el('div', { class: 'ui-modal mg-window', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': heading.id },
    el('div', { class: 'ui-backdrop', onclick: close }),
    el('div', { class: wide ? 'ui-panel ui-wide' : 'ui-panel' }, cross, heading, el('div', { class: 'mg-window-body' }, ...body),
      actions.length > 0 && el('div', { class: 'mg-window-actions' }, ...actions)));
  hideMessage();
  document.body.append(element);
  (element.querySelector('.mg-primary') || cross).focus({ preventScroll: true });
  return { element, close };
}

/**
 * Asks before something is lost. The title is the question, the text says what will be lost, the verb is on the button.
 * @param {{ title: string, text: string, verb: string, cancel?: string }} options
 * @returns {Promise<boolean>}
 */
export const confirmLoss = options => askBeforeLoss(options);

/** A short message at the bottom of the page: showMessage() of rp.js. @param {string} text @param {Object} [options]
 * @returns {() => void}  takes it away */
export const message = (text, options) => showMessage(text, options);
