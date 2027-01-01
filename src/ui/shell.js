/** The frame of the page: the tabs, the panel, its foot, the commands on the map. */
import { openAbout } from './about.js';
import { el, icon } from './dom.js';
import { openFinish } from './finish.js';
import { giveBack, inHand, lookAfter, refuseAgain, refusedIn } from './hand.js';
import { t } from './i18n.js';
import { button, drawFoldAll, moveByKey } from './kit.js';
import { showMission } from './map/map.js';
import { mode, onCredits, onMode, onSave, setMode, setOpenButton, setBarUndo, showOnMap, yieldMap } from './rp.js';
import { editingBar } from './tools.js';
import { redo, stepName, undo } from './undo.js';

/**
 * @typedef {Object} Page   the parts that src/main.js puts together
 * @property {{ version: string, devMark: string, inDcs: 'no'|'opened'|'flown', pictogram: string, insignia: string }} build
 * @property {Panel[]} panels
 * @property {import('./tools.js').Tool[]} tools
 * @property {import('./home.js').Start[]} starts
 * @property {import('./finish.js').Output[]} outputs
 * @property {{ element: HTMLElement, render: () => void }[]} status  lines above the panel, empty when all is well: each redraws itself
 * @property {Command[]} commands
 * @property {(app: import('./app.js').App) => HTMLElement} [handIn]  what « Save… » offers to give to the Ready Room
 */

/**
 * A command on the map, under the usual ones. Its text is `command.<id>`.
 * @typedef {{ id: string, icon: string, run: () => void, shows: () => boolean }} Command
 */

/**
 * A tab of the panel. It is drawn again after each operation; the frame keeps the scroll and the focus as long as `shows` says the same.
 * @typedef {Object} Panel
 * @property {string} id         names its texts: `tab.<id>` and `tab.<id>.short`
 * @property {string} icon
 * @property {(app: import('./app.js').App, page: Page) => HTMLElement} render
 * @property {(app: import('./app.js').App) => string} [shows]  what is on the screen, when one tab shows several things
 * @property {(app: import('./app.js').App) => HTMLElement[] | null} [foot]  its own buttons, in the place of the usual ones
 */

/** The modes of the map that need a mission: what they make belongs to it. */
const CHANGES = ['edit', 'draw'];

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
  const tools = editingBar(app, page.tools), hand = lookAfter();
  document.getElementById('panel').append(el('div', { id: 'mg' }, sideTabs, ...page.status.map(({ element }) => element), content, foot));
  document.querySelector('.mapwrap').append(commands, tools.element);
  document.body.append(bottomTabs);
  // the messages go above it
  new ResizeObserver(() => document.documentElement.style.setProperty('--mg-foot-height', `${foot.offsetHeight}px`)).observe(foot);
  const panel = document.getElementById('panel');       // beside the map, they stay over it
  new ResizeObserver(() => document.documentElement.style.setProperty('--mg-panel-width', `${panel.offsetWidth}px`)).observe(panel);

  const start = id => page.starts.find(item => item.id === id);
  const render = () => {
    hand.isDone();
    document.body.dataset.mgView = app.onMap ? 'map' : 'panel';
    yieldMap(!app.onMap);
    drawTabs(app, sideTabs, page.panels, app.panel, id => t(`tab.${id}`));
    drawTabs(app, bottomTabs, [first, mapTab, ...others], app.onMap ? 'map' : app.panel, id => t(`tab.${id}.short`), true);
    drawPanel(app, page, content);
    drawFoot(app, page, foot, start('generate'));
    drawCommands(app, commands, page.commands);
    tools.render();
  };

  setBarUndo(() => app.store && { label: t('undo'), disabled: !app.store.canUndo, run: () => undo(app) });
  setOpenButton(start('open').run ? () => start('open').run(app) : null);
  onMode(name => {
    if (CHANGES.includes(name) && !app.store) {
      start('blank').run(app);
      setMode(name);
    } else render();
  });
  onCredits(() => openAbout(app, page.build));
  onSave(() => app.store && openFinish(app, page));
  document.addEventListener('keydown', event => undoByKey(app, event));
  app.onChange(what => {
    // the ground comes when it is ready, maybe while an arrow is being turned
    const isElsewhere = content.dataset.shown !== shownNow(app, page) || app.onMap, isByItself = what === 'terrain';
    if (what !== 'mission') return hand.whenFree(render, { isElsewhere, isByItself });
    render();
    if (!app.store && CHANGES.includes(mode())) setMode('read');
    if (document.activeElement === document.body) content.querySelector('h2').focus({ preventScroll: true });
  });
  render();
  return { render: () => { page.status.forEach(line => line.render()); render(); }, tapGround: tools.tap };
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

/** What the panel shows, in a word: the place of its scroll and the field in hand are kept as long as it says the same. */
function shownNow(app, { panels }) {
  const panel = panels.find(({ id }) => id === app.panel);
  return `${panel.id} ${panel.shows?.(app) ?? ''}`;
}

/** Writes the panel again. What it shows (`panel.shows`) keeps the place of its scroll and the field being typed in. */
function drawPanel(app, page, content) {
  const panel = page.panels.find(item => item.id === app.panel), shown = shownNow(app, page), before = content.dataset.shown;
  const [held, refused] = before === shown ? [inHand(content), refusedIn(content)] : [null, []];
  if (before !== undefined) scrolls.set(before, content.scrollTop);
  content.replaceChildren(panel.render(app, page), signature(app, page.build));
  content.dataset.shown = shown;
  content.setAttribute('aria-label', t(`tab.${panel.id}`));
  content.querySelectorAll('.mg-section:first-of-type').forEach(section => drawFoldAll(section.parentElement));
  content.scrollTop = scrolls.get(shown) ?? 0;
  refuseAgain(content, refused);
  giveBack(content, held);
}

const scrolls = new Map();

function signature(app, build) {
  const version = el('span', {}, build.version);
  if (build.devMark) version.setAttribute(build.devMark, '');
  const pictogram = el('img', { src: build.pictogram, alt: '', width: 24, height: 24 });
  return el('p', { class: 'mg-signature' }, pictogram, el('span', {}, t('family'), ' · ', version),
    button({ label: t('about.title'), name: 'about', quiet: true, onClick: () => openAbout(app, build) }));
}

/** One full button per screen: that of the panel if it has its own foot; else generating before there is a mission, saving after. The home
 * page has its own way to generate. */
function drawFoot(app, page, foot, generate) {
  const panel = page.panels.find(item => item.id === app.panel), isHome = !app.store && app.panel === 'mission';
  const buttons = panel.foot?.(app) ?? [
    generate.run && !isHome && button({ label: t('foot.generate'), icon: generate.icon, primary: !app.store, name: 'generate',
      onClick: () => generate.run(app),
      ...generate.inFoot?.(app) }),
    app.store && button({ label: t('foot.finish'), icon: 'finish', primary: true, onClick: () => openFinish(app, page) }),
  ].filter(Boolean);
  foot.hidden = !buttons.length;
  foot.replaceChildren(...buttons);
}

function drawCommands(app, commands, others) {
  const { store } = app;
  const named = (key, action) => (action ? t(`${key}.named`, { action: stepName(action) }) : t(key));
  const command = options => button({ ...options, iconOnly: true });
  commands.replaceChildren(
    command({ label: t(store ? 'map.overview.mission' : 'map.overview'), icon: 'overview',
      onClick: () => (store || app.draft ? showMission(app) : showOnMap()) }),
    command({ label: named('undo', store?.undoLabel), icon: 'undo', name: 'undo', disabled: !store?.canUndo, onClick: () => undo(app) }),
    command({ label: named('redo', store?.redoLabel), icon: 'redo', name: 'redo', disabled: !store?.canRedo,
      onClick: () => redo(app) }),
    ...others.filter(({ shows }) => shows())
      .map(({ id, icon, run }) => command({ label: t(`command.${id}`), icon, name: id, onClick: run })));
}

/** Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z, except where the browser has its own undo, in drawing mode and under a window. */
function undoByKey(app, event) {
  const key = event.key.toLowerCase();
  if (!app.store || !(event.ctrlKey || event.metaKey) || event.altKey || !'zy'.includes(key)) return;
  if (event.target.closest('input, textarea, [contenteditable], [role=dialog]')) return;
  event.preventDefault();
  if (key === 'y' || event.shiftKey) redo(app);
  else undo(app);
}
