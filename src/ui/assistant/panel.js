/**
 * The panel of the assistant: beside the map, in the place of the other panel, or as a sheet at the bottom of a narrow screen, with the map
 * above it. What the model says enters the page as text, whatever is in it.
 */
import { el, icon, rewrite } from '../dom.js';
import { language, t } from '../i18n.js';
import { button, message, note } from '../kit.js';
import { addBarButton, mode, onMode, setMode } from '../rp.js';
import { showChanges, showDraw } from '../map/map.js';
import { freshMission } from '../panels/fresh.js';
import { undoTo } from '../undo.js';
import { createChoices } from './choices.js';
import { createDesk } from './desk.js';
import { createKeyring } from './key.js';
import { setupSection } from './setup.js';
import { byTouch } from './tap.js';
import { entryView, stayOpen, workingView } from './thread.js';

const EXAMPLES = ['strike', 'convoy', 'short'], ON_A_MISSION = ['change', 'strike', 'convoy'];
const BARE = ['bareFlights', 'bareSky', 'bareShip'];
const touch = matchMedia('(pointer: coarse)'), narrow = matchMedia('(max-width: 1023.98px)');
/** What a browser keeps, or null for one that refuses even to be asked. */
function storageOf() {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/**
 * Puts the button in the bar, the panel in the page and the band on the map. To call once the map is ready.
 * @param {import('../app.js').App} app @param {import('../terrain.js').Follower} terrain
 * @returns {{ render: () => void }}  writes everything again, after a change of language
 */
export function buildAssistant(app, terrain) {
  const keyring = createKeyring(storageOf(), { hear: (listener) => addEventListener('storage', listener), onForgotten() {
    desk.stop();
    render();
  } }), choices = createChoices(storageOf());
  const desk = createDesk(app, { keyring, choices, fetch: (...what) => fetch(...what), pause, wait,
    terrainReady: terrainReady(app, terrain), freshState: freshMission,
    show(draft) {
      if (narrow.matches) app.show('map');
      (draft.steps.some((step) => step.draw) ? showDraw : showChanges)({ store: { state: draft.state }, base: draft.base });
    },
    onApplied(before) {
      const { generator } = app.store.state.meta, isDraw = generator && generator !== before?.meta.generator;
      message(t('assistant.applied'), { kind: 'done', action: before && undoTo(app.store, before) });
      if (isDraw) showDraw(app);
    } });
  let isOpen = false, isSetup = false, modeBefore = null, viewBefore = null;

  const opener = el('button', { type: 'button', class: 'mg-assistant-open', name: 'assistant', 'aria-expanded': 'false',
    onclick: () => (isOpen ? close() : open()) });
  nameOnPress(opener, () => t('assistant.title'));
  const thread = el('div', { class: 'mg-a-thread', role: 'log', 'aria-live': 'polite' });
  const typed = el('textarea', { rows: 2, name: 'assistant.ask', onkeydown: sendByKey, oninput: grow });
  // the field stays where it is, with what is being typed in it, whatever is drawn again around it
  const sends = el('p', { class: 'mg-note mg-a-sends' });
  const deed = el('div', { class: 'mg-a-deed' }), foot = el('form', { class: 'mg-a-foot', onsubmit: (event) => {
    event.preventDefault();
    send(typed.value);
  } }, sends, typed, deed);
  const head = el('header', { class: 'mg-a-head' });
  const scroller = el('div', { class: 'mg-a-body' }, thread);
  const sheet = el('aside', { class: 'mg-assistant mg-helper', hidden: true, onkeydown: ({ key }) => key === 'Escape' && close() },
    head, scroller, foot);
  byTouch(sheet);
  const band = el('div', { class: 'mg-draft-band mg-helper', role: 'status', hidden: true });
  document.body.append(sheet);
  document.querySelector('.mapwrap').append(band);
  addBarButton(opener);

  const isReady = () => choices.get().way === 'paste' || keyring.has();

  function open() {
    [isOpen, isSetup, viewBefore] = [true, false, null];
    render();
    // the sheet covers the bottom of the map: what is proposed goes to what is left of it
    if (narrow.matches) desk.showAgain();
    if (isReady() && !touch.matches) typed.focus({ preventScroll: true });
    else sheet.querySelector('h2').focus({ preventScroll: true });
  }
  function close() {
    isOpen = false;
    render();
    desk.showAgain();
    opener.focus({ preventScroll: true });
  }

  function send(text) {
    const request = text.trim();
    if (!request || desk.working || !isReady()) return;
    [isSetup, viewBefore] = [false, null];
    typed.value = '';
    grow();
    if (!touch.matches) typed.focus({ preventScroll: true });
    if (choices.get().way === 'paste') desk.prepare(request);
    else desk.ask(request);
  }
  /** Enter sends where there is a keyboard; under a finger it goes to the next line, and the button sends. */
  function sendByKey(event) {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || touch.matches) return;
    event.preventDefault();
    send(typed.value);
  }
  function grow() {
    typed.style.height = 'auto';
    typed.style.height = `${Math.min(typed.scrollHeight + 2, 180)}px`;
  }

  /** The settings come into sight; what was in sight is remembered, for when they are closed. */
  function showSetup() {
    if (!isSetup) viewBefore = scroller.scrollTop;
    isSetup = true;
    render();
    thread.querySelector('.mg-a-setup').scrollIntoView({ block: 'start' });
  }
  function hideSetup() {
    isSetup = false;
    render();
    // null: they were there without being asked for, and there is no view to go back to
    if (viewBefore !== null) scroller.scrollTop = viewBefore;
    viewBefore = null;
  }

  // ---- the parts

  const drawHead = () => rewrite(head, [
    el('h2', { tabindex: -1 }, t('assistant.title')),
    desk.thread.length > 0 && button({ label: t('assistant.forget'), icon: 'trash', iconOnly: true, quiet: true, name: 'assistant.forget',
      disabled: Boolean(desk.working), onClick: desk.forget }),
    // as long as the settings are there of their own, there is nothing for their button to do
    isReady() && button({ label: t('assistant.settings'), icon: 'settings', iconOnly: true, quiet: true, name: 'assistant.settings',
      pressed: isSetup, onClick: () => (isSetup ? hideSetup() : showSetup()) }),
    button({ label: t('kit.close'), icon: 'close', iconOnly: true, quiet: true, name: 'assistant.close', onClick: close }),
  ]);

  function examples() {
    const isBare = terrain.status().phase === 'bare', some = isBare ? BARE : app.store ? ON_A_MISSION : EXAMPLES;
    return el('div', { class: 'mg-a-examples' }, el('h3', {}, t('assistant.examples')), ...some.map((id) => button({
      label: t(`assistant.example.${id}`), name: `assistant.example.${id}`, disabled: !isReady(), onClick() {
        typed.value = t(`assistant.example.${id}`);
        grow();
        typed.focus();
      } })));
  }

  const { apply, drop, retry, again, takeAgain, canTake, paste } = desk;
  const actions = { get isHeld() { return Boolean(desk.working); }, get isWaiting() { return desk.isWaiting; }, apply, drop, retry, again,
    takeAgain, canTake, paste, setup: showSetup };
  /** A text that is being pasted stays as it is, whatever is written around it. */
  const pastes = new WeakMap();
  function viewOf(entry) {
    if (entry.kind !== 'paste') return entryView(entry, actions);
    if (pastes.get(entry)?.lang !== language()) pastes.set(entry, { lang: language(), view: entryView(entry, actions) });
    return pastes.get(entry).view;
  }

  function drawThread() {
    const wasAtEnd = thread.childElementCount, setup = (isSetup || !isReady())
      && setupSection({ keyring, choices, spentInAll: desk.spentInAll, letters: desk.letters, onChange: render, onWay() {
        // what was just chosen is explained there: it stays open
        isSetup = true;
        render();
      } });
    thread.replaceChildren(...[
      !desk.thread.length && note(t('assistant.intro')), setup, ...desk.thread.map(viewOf), desk.working && workingView(desk.working),
      !desk.thread.length && !desk.working && examples()].filter(Boolean));
    // what waits for an answer is what there is to see, even when something more comes under it
    const last = thread.querySelector('[data-status="waiting"]') ?? thread.lastElementChild;
    const isLong = last.offsetHeight > sheet.offsetHeight / 2;
    if (wasAtEnd && desk.thread.length && !setup) last.scrollIntoView({ block: isLong ? 'start' : 'end' });
  }

  function drawFoot() {
    const isPaste = choices.get().way === 'paste', label = t(desk.isWaiting ? 'assistant.ask.reply' : 'assistant.ask.hint');
    Object.assign(typed, { placeholder: label, disabled: !isReady() });
    typed.setAttribute('aria-label', t('assistant.ask'));
    // said where one sends, until the first request
    sends.hidden = isReady() && (isPaste || desk.thread.length > 0);
    // without a key nothing can be sent: it says what to do instead
    sends.textContent = t(isReady() ? 'assistant.sends.short' : 'assistant.send.why');
    rewrite(deed, [desk.working
      ? button({ label: t('assistant.stop'), icon: 'close', name: 'assistant.stop', onClick: desk.stop })
      : button({ label: t(isPaste ? 'assistant.paste.make' : 'assistant.send'), name: 'assistant.send', primary: !desk.isWaiting,
        disabled: !isReady(), onClick: () => send(typed.value) })]);
  }

  /** On the map, as long as a proposal waits: what is there is not the mission. */
  function drawBand() {
    band.hidden = !desk.isWaiting;
    document.body.classList.toggle('mg-drafting', desk.isWaiting);
    if (!desk.isWaiting) return band.replaceChildren();
    return rewrite(band, [icon('assistant'), el('p', {}, el('b', {}, t('assistant.banner')), ' ', t('assistant.banner.text')),
      !isOpen && button({ label: t('assistant.banner.open'), name: 'draft.open', onClick: open }),
      !isOpen && button({ label: t('assistant.drop'), name: 'draft.drop', disabled: Boolean(desk.working), onClick: desk.drop }),
      !isOpen && button({ label: t('assistant.apply'), name: 'draft.apply', primary: true, disabled: Boolean(desk.working),
        onClick: desk.apply })]);
  }

  /** The hands have nothing to take in a proposal: the map is only read, and goes back to its mode afterwards. */
  function holdMode() {
    if (desk.isWaiting && modeBefore === null) {
      modeBefore = mode();
      setMode('read');
    } else if (!desk.isWaiting && modeBefore !== null) {
      const before = modeBefore;
      modeBefore = null;
      if (app.store || before === 'read') setMode(before);
    }
  }
  onMode((name) => {
    if (modeBefore === null || name === 'read') return;
    setMode('read');
    message(t('assistant.held'), { kind: 'error' });
  });

  let written = language();
  function render() {
    if (written !== language()) {
      written = language();
      // the cards come back in the language of the page, and that draws all of this again
      return desk.rewrite(stayOpen);
    }
    sheet.hidden = !isOpen;
    sheet.setAttribute('aria-label', t('assistant.title'));
    opener.setAttribute('aria-expanded', String(isOpen));
    opener.title = t('assistant.title');
    opener.replaceChildren(icon('assistant'), el('span', { class: 'tb-btn-label solo' }, t('assistant.title')));
    document.body.classList.toggle('mg-assisted', isOpen);
    holdMode();
    drawBand();
    if (!isOpen) return;
    drawHead();
    drawThread();
    drawFoot();
  }

  desk.onChange(render);
  app.onChange((what) => ['mission', 'terrain'].includes(what) && render());
  render();
  return { render };
}

const PRESS_MS = 500;

/** A finger has no hover: a button without a word says its name when it is held, and does nothing else then. */
function nameOnPress(button, name) {
  let timer = 0, isHeld = false;
  const stop = () => clearTimeout(timer);
  button.addEventListener('pointerdown', ({ pointerType }) => {
    isHeld = false;
    if (pointerType === 'mouse') return;
    timer = setTimeout(() => {
      isHeld = true;
      message(name());
    }, PRESS_MS);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) => button.addEventListener(type, stop));
  button.addEventListener('contextmenu', (event) => event.preventDefault());
  button.addEventListener('click', (event) => {
    if (!isHeld) return;
    isHeld = false;
    event.stopImmediatePropagation();
  }, true);
}

/** The page is drawn, then the work goes on: a draw holds it for a moment. */
const pause = () => new Promise((resolve) => { requestAnimationFrame(() => setTimeout(resolve)); });

const wait = (ms, signal) => new Promise((resolve) => {
  const end = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => {
    clearTimeout(end);
    resolve();
  }, { once: true });
});

/** The generator needs the ground: who asks while it comes waits for it, and for nothing when it will not come. */
const terrainReady = (app, terrain) => (signal) => new Promise((resolve) => {
  const isSettled = () => app.terrain || ['missing', 'bare', 'ready'].includes(terrain.status().phase);
  if (isSettled()) return resolve();
  terrain.onStatus(() => isSettled() && resolve());
  return signal?.addEventListener('abort', resolve, { once: true });
});
