/** The editing bar under the map: six tools, and what the chosen one needs to know. */
import { el, icon } from './dom.js';
import { t } from './i18n.js';
import { button, moveByKey, planned } from './kit.js';
import { isOpen, keepOpen, mode, onMode, onTap } from './rp.js';

/**
 * @typedef {Object} Tool
 * @property {string} id     names its texts: `tool.<id>` on the button, `tool.<id>.text` for what a tap on the map does
 * @property {string} icon
 * @property {(app: import('./app.js').App, point: { x: number, y: number }, place: string) => void} [tap]  a tap on the map with this
 *   tool (`place`: see onTap in rp.js); without it, the bar says which version brings the tool
 * @property {(app: import('./app.js').App) => Node} [options]  what to choose before the tap; instead of the sentence
 * @property {string} [version]
 */

const FOLD = 'tools';

/**
 * @param {import('./app.js').App} app
 * @param {Tool[]} tools
 * @returns {{ element: HTMLElement, render: () => void }}
 */
export function editingBar(app, tools) {
  let chosen = tools[0];
  const element = el('div', { class: 'mg-tools', hidden: true });

  const choose = tool => {
    chosen = tool;
    render();
    element.querySelector('[aria-checked=true]').focus();
  };
  const toolButton = tool => el('button', { type: 'button', role: 'radio', 'aria-checked': String(tool === chosen),
    tabindex: tool === chosen ? 0 : -1, onclick: () => choose(tool) }, icon(tool.icon), t(`tool.${tool.id}`));
  const fold = open => {
    keepOpen(FOLD, open);
    render();
    element.querySelector('.mg-icon-only').focus();
  };

  const render = () => {
    element.hidden = mode() !== 'edit';
    if (element.hidden) return;
    const open = isOpen(FOLD, true);
    const row = el('div', { class: 'mg-tool-row', role: 'radiogroup', 'aria-label': t('tools.label'), onkeydown: event => {
      const next = moveByKey(event, [...row.children]);
      if (next >= 0) choose(tools[next]);
    } }, ...tools.map(toolButton));
    const foldButton = button({ label: t(open ? 'tools.fold' : 'tools.unfold'), icon: open ? 'down' : 'up', iconOnly: true, quiet: true,
      onClick: () => fold(!open) });
    const about = chosen.options?.(app) ?? el('p', {}, t(`tool.${chosen.id}.text`), ' ', !chosen.tap && planned(chosen.version));
    element.replaceChildren(el('div', { class: 'mg-tool-head' }, row, foldButton),
      el('div', { class: 'mg-tool-options', hidden: !open }, about));
  };

  // what the map keeps at its bottom goes above the bar, whose height follows its text
  new ResizeObserver(() => {
    const height = element.hidden ? 0 : element.offsetHeight + 14;
    element.parentElement.style.setProperty('--mg-tools-height', `${height}px`);
  }).observe(element);
  onMode(render);
  onTap((point, place) => chosen.tap?.(app, point, place));
  return { element, render };
}
