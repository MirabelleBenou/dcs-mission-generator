/** The frame of the page: the tabs, the panel, its foot, the commands on the map. */
import { el, icon } from './dom.js';
import { openFinish } from './finish.js';
import { homePage } from './home.js';
import { hasText, t } from './i18n.js';
import { button, drawFoldAll, moveByKey } from './kit.js';
import { showMission } from './map/map.js';
import { mode, onMode, setMode, setOpenButton, showOnMap } from './rp.js';
import { editingBar } from './tools.js';

/**
 * @typedef {Object} Page   the parts that src/main.js puts together
 * @property {{ version: string, devMark: string, triedInDcs: boolean, pictogram: string, insignia: string }} build
 * @property {import('./panels.js').Panel[]} panels
 * @property {import('./tools.js').Tool[]} tools
 * @property {import('./home.js').Start[]} starts
 * @property {import('./finish.js').Output[]} outputs
 */

/**
 * Builds the frame in the page of the Route Planner. To call once the map is ready.
 * @param {import('./app.js').App} app
 * @param {Page} page
 * @returns {{ render: () => void }}  `render` writes everything again, after a change of language for example
 */
export function buildShell(app, page) {
  const mapTab = { id: 'map', icon: 'map' };
  const [first, ...others] = page.panels;
  const sideTabs = el('div', { class: 'mg-tabs', role: 'tablist' });
  const bottomTabs = el('div', { class: 'mg-bottom', role: 'tablist' });
  const content = el('div', { class: 'mg-panel', role: 'tabpanel', id: 'mg-panel' });
  const foot = el('div', { class: 'mg-foot' });
  const commands = el('div', { class: 'mg-commands' });
  const tools = editingBar(app, page.tools);
  document.getElementById('panel').append(el('div', { id: 'mg' }, sideTabs, content, foot));
  document.querySelector('.mapwrap').append(commands, tools.element);
  document.body.append(bottomTabs);

  const start = id => page.starts.find(item => item.id === id);
  const render = () => {
    document.body.dataset.mgView = app.onMap ? 'map' : 'panel';
    drawTabs(app, sideTabs, page.panels, app.panel, id => t(`tab.${id}`));
    drawTabs(app, bottomTabs, [first, mapTab, ...others], app.onMap ? 'map' : app.panel, id => t(`tab.${id}.short`), true);
    drawPanel(app, page, content);
    drawFoot(app, page, foot, start('generate'));
    drawCommands(app, commands);
    tools.render();
  };

  setOpenButton(start('open').run ? () => start('open').run(app) : null);
  onMode(name => name === 'edit' && !app.store && start('blank').run(app));
  document.addEventListener('keydown', event => undoByKey(app, event));
  app.onChange(what => {
    render();
    if (what === 'mission' && !app.store && mode() === 'edit') setMode('read');
    if (what === 'mission' && document.activeElement === document.body) content.querySelector('h2').focus({ preventScroll: true });
  });
  render();
  return { render };
}

function drawTabs(app, row, tabs, current, label, withIcons) {
  const focused = row.contains(document.activeElement);
  const buttons = tabs.map(tab => el('button', { type: 'button', role: 'tab', 'data-tab': tab.id, 'aria-controls': 'mg-panel',
    'aria-selected': String(tab.id === current), tabindex: tab.id === current ? 0 : -1, onclick: () => app.show(tab.id) },
  withIcons && icon(tab.icon), label(tab.id)));
  row.setAttribute('aria-label', t('tabs.label'));
  row.onkeydown = event => {
    const next = moveByKey(event, [...row.children]);
    if (next >= 0) app.show(tabs[next].id);
  };
  row.replaceChildren(...buttons);
  if (focused) row.querySelector('[aria-selected=true]').focus();
}

/** Writes the panel again. The place of the scroll and the field being typed in survive, unless it is another panel. */
function drawPanel(app, page, content) {
  const shown = app.store ? app.panel : `${app.panel} without a mission`;
  const same = content.dataset.shown === shown;
  const { scrollTop } = content;
  const name = content.contains(document.activeElement) ? document.activeElement.name : '';
  const panel = page.panels.find(item => item.id === app.panel);
  const isHome = panel === page.panels[0] && !app.store;
  content.replaceChildren(isHome ? homePage(app, page) : panel.render(app), signature(page.build));
  content.dataset.shown = shown;
  content.setAttribute('aria-label', t(`tab.${panel.id}`));
  content.querySelectorAll('.mg-section:first-of-type').forEach(section => drawFoldAll(section.parentElement));
  content.scrollTop = same ? scrollTop : 0;
  if (same && name) content.querySelector(`[name="${CSS.escape(name)}"]`)?.focus({ preventScroll: true });
}

function signature(build) {
  const version = el('span', {}, build.version);
  if (build.devMark) version.setAttribute(build.devMark, '');
  const pictogram = el('img', { src: build.pictogram, alt: '', width: 24, height: 24 });
  return el('p', { class: 'mg-signature' }, pictogram, t('family'), ' · ', version);
}

/** One full button per screen: generating before there is a mission, finishing after. */
function drawFoot(app, page, foot, generate) {
  const buttons = [
    generate.run && button({ label: t('foot.generate'), icon: generate.icon, primary: !app.store, onClick: () => generate.run(app) }),
    app.store && button({ label: t('foot.finish'), icon: 'finish', primary: true, onClick: () => openFinish(app, page) }),
  ].filter(Boolean);
  foot.hidden = !buttons.length;
  foot.replaceChildren(...buttons);
}

function drawCommands(app, commands) {
  const { store } = app;
  const named = (key, action) => (action ? t(`${key}.named`, { action: hasText(action) ? t(action) : action }) : t(key));
  const command = options => button({ ...options, iconOnly: true });
  commands.replaceChildren(
    command({ label: t(store ? 'map.overview.mission' : 'map.overview'), icon: 'overview',
      onClick: () => (store ? showMission(app) : showOnMap()) }),
    command({ label: named('undo', store?.undoLabel), icon: 'undo', disabled: !store?.canUndo, onClick: () => store.undo() }),
    command({ label: named('redo', store?.redoLabel), icon: 'redo', disabled: !store?.canRedo, onClick: () => store.redo() }));
}

/** Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z, except where the browser has its own undo, in drawing mode and under a window. */
function undoByKey({ store }, event) {
  const key = event.key.toLowerCase();
  if (!store || !(event.ctrlKey || event.metaKey) || event.altKey || !'zy'.includes(key) || mode() === 'draw') return;
  if (event.target.closest('input, textarea, [contenteditable], [role=dialog]')) return;
  event.preventDefault();
  const redo = key === 'y' || event.shiftKey;
  if (redo && store.canRedo) store.redo();
  if (!redo && store.canUndo) store.undo();
}
