/** The editing bar under the map, and under the view in 3D: the tools, and what the one in hand needs to know. */
import { el, icon } from './dom.js';
import { language, t } from './i18n.js';
import { button, moveByKey } from './kit.js';
import { fitOnOneLine } from './one_line.js';
import { isOpen, keepOpen, mode, onMode, onTap } from './rp.js';

/**
 * @typedef {Object} Tool
 * @property {import('./session.js').ToolName} id  names its texts: `tool.<id>` on the button, `tool.<id>.text` for what it does
 * @property {string} icon
 * @property {(app: import('./app.js').App, point: { x: number, y: number }, place: string) => void} tap  a tap on the map with this tool
 *   (`place`: see onTap in rp.js)
 * @property {(app: import('./app.js').App) => (Node|false|null)[]|null} options  what to choose before the tap; without any, the sentence.
 * @property {(app: import('./app.js').App) => void} [take]  when the tool is picked in the bar
 * @property {boolean} [in3d]  the view in 3D has it too
 * @property {string} [under]  the tool of the bar that leads to it: it has no button of its own, and that one is marked while it is in hand
 * @property {(options: Object, app: import('./app.js').App) => *} [wording]  what changes these words among its own options: the fields
 *   show their value by themselves, and are not written again while the user goes through them
 */

const FOLD = 'tools';

/**
 * @param {import('./app.js').App} app
 * @param {Tool[]} tools
 * @returns {{ element: HTMLElement, render: () => void, tap: (point: { x: number, y: number }, place?: string) => void }}  `tap`: what a
 *   finger on the ground does with the tool in hand
 */
export function editingBar(app, tools) {
  const element = el('div', { class: 'mg-tools', hidden: true });
  const inHand = () => tools.find(({ id }) => id === app.session.tool.get().name);

  const isMarked = tool => tool === inHand() || tool.id === inHand().under;

  const choose = tool => {
    if (tool !== inHand() && tool.id !== 'choose') {
      app.session.selection.set(null);
      app.session.many.set([]);
    }
    app.session.tool.set(tool.id);
    element.querySelector('[aria-checked=true]').focus();
    tool.take?.(app);
  };
  const toolButton = tool => el('button', { type: 'button', role: 'radio', 'aria-checked': String(isMarked(tool)),
    tabindex: isMarked(tool) ? 0 : -1, onclick: () => choose(tool) }, icon(tool.icon), t(`tool.${tool.id}`));
  const fold = open => {
    keepOpen(FOLD, open);
    render();
  };

  const atHand = () => tools.filter(({ in3d, under }) => !under && (in3d || !app.view3d));

  let last = [];
  const render = () => {
    element.hidden = mode() !== 'edit' || !app.session;
    if (element.hidden) {
      last = [];                                             // what the view in 3D lends it is elsewhere meanwhile
      return;
    }
    const open = isOpen(FOLD, true), tool = inHand(), { selection, many, store } = app.session, { options } = app.session.tool.get();
    const shown = [app.session, tool, open, language(), selection.get(), many.get(), store.state, app.view3d,
      tool.wording?.(options, app)];
    if (shown.every((part, i) => part === last[i])) return;
    last = shown;
    const focus = keepFocus(element);
    const row = el('div', { class: 'mg-tool-row', role: 'radiogroup', 'aria-label': t('tools.label'), onkeydown: event => {
      const next = moveByKey(event, [...row.children]);
      if (next >= 0) choose(atHand()[next]);
    } }, ...atHand().map(toolButton));
    const foldButton = button({ label: t(open ? 'tools.fold' : 'tools.unfold'), icon: open ? 'down' : 'up', name: 'fold', iconOnly: true,
      quiet: true, onClick: () => fold(!open) });
    const line = el('div', { class: 'mg-tool-options', hidden: !open }, ...(tool.options(app) ?? [el('p', {}, t(`tool.${tool.id}.text`))]));
    element.replaceChildren(el('div', { class: 'mg-tool-head' }, row, foldButton), line);
    fitOnOneLine(line);
    focus();
  };

  // a finger that came down on the map takes nothing in the bar that grew under it before it was lifted
  let cameDownHere = false;
  document.addEventListener('pointerdown', event => { cameDownHere = element.contains(event.target); }, true);
  element.addEventListener('click', event => {
    if (cameDownHere || !event.detail) return;               // a key is no finger
    event.preventDefault();
    event.stopPropagation();
  }, true);

  // what the map keeps at its bottom goes above the bar, whose height follows its text; so do the messages
  let width = 0;
  new ResizeObserver(() => {
    if (element.offsetWidth !== width) fitOnOneLine(element.querySelector('.mg-tool-options'));
    width = element.offsetWidth;
    const height = element.hidden ? 0 : element.offsetHeight + 14;
    document.documentElement.style.setProperty('--mg-tools-height', `${height}px`);
  }).observe(element);
  onMode(render);
  const tap = (point, place = '') => {
    app.session?.offer.set(null);
    if (app.session) inHand().tap(app, point, place);
  };
  onTap(tap);
  return { element, render, tap };
}

/** After an element is written again, the focus goes back to the control of the same name, or in the same place. */
function keepFocus(element) {
  const controls = () => [...element.querySelectorAll('button, input')], { activeElement } = document;
  const { name } = activeElement, place = controls().indexOf(activeElement);
  return () => {
    if (place < 0) return;
    const same = name ? element.querySelector(`[name="${name}"]`) : controls()[place];
    same?.focus({ preventScroll: true });
  };
}
