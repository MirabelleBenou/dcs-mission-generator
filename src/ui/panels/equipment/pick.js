/**
 * Something of the mission, or a place, shown with a finger on the map: the target of a task, where a flight starts. While it lasts the map
 * chooses nothing and moves nothing; a bar at its top says what is waited for. Escape, or the bar, gives it up.
 *
 * @typedef {{ point: { x: number, y: number }, things: { kind: 'group' | 'unit' | 'target', id: number }[],
 *   isFinger: boolean }} Touch
 *   `things`: those under the finger, from the top one down: the route of a flight often ends on its target, and hides it
 */
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button } from '../../kit.js';
import { pointUnder } from '../../map/where.js';
import { map } from '../../rp.js';

const SLOP_PX = 9;
/** The marks of the map that are a thing of the mission: see touch.js. */
const KINDS = { group: 'group', site: 'group', unit: 'unit', target: 'target' };

let stop = null, look = () => {};
const watched = new WeakSet();

/** Another tab, or another mission, gives it up: the bar is about what was on the screen. */
function watchTabs(app) {
  if (watched.has(app)) return;
  watched.add(app);
  app.onChange(() => look());
}

/**
 * @param {import('../../app.js').App} app
 * @param {{ text: string, onTouch: (touch: Touch) => string | { text: string, action?: { label: string, run: () => string } },
 *   extra?: HTMLElement | null, onEnd?: () => void }} options  `onTouch` returns why this is not it, or '' when it is; `action`: what is
 *   rather proposed, which returns the same; `extra`: a choice to show in the bar
 * @returns {{ say: (text: string) => void }}  to ask for something else meanwhile
 */
export function pickOnMap(app, { text, onTouch, extra = null, onEnd = () => {} }) {
  stop?.();
  const { session, panel, onMap } = app, container = map().getContainer(), words = el('p', { role: 'status' }, text);
  const end = () => {
    for (const [type, listener] of Object.entries(listeners)) document.removeEventListener(type, listener, true);
    document.body.classList.remove('mg-picking');
    bar.remove();
    stop = null;
    look = () => {};
    onEnd();
  };
  const back = () => {
    end();
    if (app.session === session) app.show(onMap ? 'map' : panel);
  };
  const rather = el('span', { class: 'mg-pick-rather' });
  const bar = el('div', { class: 'mg-pick' }, words, extra, rather, button({ label: t('pick.cancel'), onClick: back }));
  const say = (now, isRefusal = false) => {
    words.textContent = now;
    words.classList.toggle('mg-refusal', isRefusal);
    rather.replaceChildren();
  };
  const answer = why => {
    if (!why) return back();
    const { text: said, action } = typeof why === 'string' ? { text: why } : why;
    say(said, true);
    if (action) rather.append(button({ label: action.label, name: 'pick.rather', onClick: () => answer(action.run()) }));
    return undefined;
  };
  let down = null;
  const isOnMap = ({ target }) => container.contains(target) && !bar.contains(target) && !target.closest('.mg-commands, .leaflet-control');
  const listeners = {
    // a mark that is pressed would be held, and moved
    pointerdown(event) {
      if (!isOnMap(event)) return;
      down = event;
      if (event.target.closest('[data-grip]')) event.stopPropagation();
    },
    click(event) {
      if (app.session !== session) return end();
      if (!isOnMap(event)) return undefined;
      event.stopPropagation();
      event.preventDefault();
      if (down && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > SLOP_PX) return undefined;
      return answer(onTouch(touchOf(event)));
    },
    keydown(event) {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      back();
    },
  };
  for (const [type, listener] of Object.entries(listeners)) document.addEventListener(type, listener, true);
  document.body.classList.add('mg-picking');
  container.append(bar);
  stop = end;
  if (!app.onMap) app.show(matchMedia('(max-width: 1023.98px)').matches ? 'map' : panel);
  const tab = () => (app.onMap ? 'map' : app.panel), shown = tab();
  watchTabs(app);
  look = () => (app.session !== session || tab() !== shown) && end();
  return { say };
}

/** @returns {Touch} */
function touchOf(event) {
  const grips = document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest('[data-grip]')?.dataset.grip);
  const things = [...new Set(grips)].filter(Boolean).map(grip => grip.split(' '))
    .map(([kind, id]) => ({ kind: KINDS[kind], id: Number(id) })).filter(({ kind }) => kind);
  return { point: pointUnder(event), things, isFinger: event.pointerType === 'touch' };
}
