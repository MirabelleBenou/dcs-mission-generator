/**
 * The map. This file, rp_ground.js and rp_lists.js are the only ones that touch the Route Planner of DCS Mission Plan, which the page is
 * built on: its names are listed below, the build stops if one of them is gone, and no other file uses them. What is exported speaks our
 * own words and units (ARCHITECTURE.md, section 3).  The Route Planner runs before this script and starts when the document is ready. Its
 * functions call each other by their global names, so giving one of these names a new function is how the page hears of a change.
 */

/* global RPMM, L, I18N, TM_PARAMS, tapMode, llToDcs, setTapMode, addPoint, addRef, setLang, uiThemeWatch, askConfirm, symRender,
   layersChanged, renderTheatreOptions, uiFoldAll, uiFoldAllLabel, uiFoldOpen, uiFoldSave, DISP, saveDisplay, revealPanelField,
   syncControls, DR, cfFmtNm, cfFiche, decimal, drAfterLayers, drApply, drCopyLayer, drRenderSheet, drSel, drSheetHtml, drUpdateDesc,
   drawLayers, readNum, cfLayer, cfItemShown, persistLayers, TOWNS, DSP, dspBuild, DSP_ROWS, dspState, dspToggle, dspSync, loadDisplay, workSave, PROF, THR, THR_BY_ID,
   thrBuildGrid, thrTile, profAfterData, profCell, profCompute, profCorridor, profCursorAt, profFailed, profGrids, profGuard, profLegRead,
   profMeta, profNavSig, profRender, profSetH, profSync, profTile, SP, spFull,
   UIMORE, uiBarMoreClose, uiBarMoreFill, uiBarMoreRow, PUBLIC_TILES */

import { PROJECTIONS } from '../export/projection.js';
import { lendRoute } from './map/profile_lent.js';
import { sortTheatres } from './map/theatre_list.js';

/** Where the host of the suite serves the plans of the airfields. */
export const plansAddress = () => `${PUBLIC_TILES}plans/`;

const THEATRE_KEY = 'mp_theatre_v1';
const FOLDS_KEY = 'folds_v1';
const MODES = { read: 'read', edit: 'wp', draw: 'draw', ruler: 'ruler' };
// our texts (src/i18n) that take the place of its own in the bar and on the map
const OUR_TEXTS = {
  'app.title': 'page.name', 'app.short': 'page.short', 'tb.subtitle': 'page.subtitle', 'tap.wp': 'mode.edit',
  'tb.open.mm': 'bar.open', 'tb.open.mm.tip': 'bar.open.tip', 'info.credits': 'about.title', 'dsp.symset': 'display.symbols',
  // here a drawing that goes away can come back
  'dsp.sym': 'display.drawnSymbols', 'dsp.threats.tip': 'display.threats.tip', 'dsp.profile.tip': 'profile.tip',
  'prof.empty': 'profile.empty',
  // the whole name takes the list of the theatres out of the bar of a phone
  'th.GermanyCW': 'theatre.GermanyCW',
  'dr.confirmDel.text': 'drawing.delete', 'confirm.layer.text': 'drawing.deleteLayer', 'confirm.layers.text': 'drawing.deleteLayers',
};
// a line that its menu did not have
const LINES_TEXTS = { 'mg.lines': 'display.powerLines', 'mg.lines.tip': 'display.powerLines.tip', 'mg.lines.off': 'check.notLooked.noLines' };
const THEATRE_TEXTS = ['theatre.locked', 'theatre.withGround', 'theatre.withoutGround'];
const SIDE_LETTERS = { blue: 'F', red: 'H', neutrals: 'N' };
const SYMBOLS = {
  infantry: 'GPUCI---', mechanized: 'GPUCIZ--', armour: 'GPUCA---', recon: 'GPUCR---', artillery: 'GPUCF---', airDefence: 'GPUCD---',
  helicopterUnit: 'GPUCVR--', engineers: 'GPUCE---', logistics: 'GPUSS---', tank: 'GPEVATH-', ifv: 'GPEVAI--', sam: 'GPEWMS--',
  aaa: 'GPEWAH--', radar: 'GPESR---', plane: 'APMF----', fighter: 'APMFF---', attack: 'APMFA---', bomber: 'APMFB---',
  transport: 'APMFC---', helicopter: 'APMH----', attackHelicopter: 'APMHA---', farp: 'CPSPR---',
};

const listeners = { tap: [], mode: [], language: [], display: [], credits: [], units: [], layers: [], symbols: [],
  save: [], theatre: [] };
const tell = (kind, ...args) => listeners[kind].forEach(fn => fn(...args));
let runOpen = null;

// ---- before the Route Planner starts

/**
 * Prepares the Route Planner. To call while the page is being read, before it starts.
 * @param {{ theatres: string[], bare: string[], texts: { fr: Object, en: Object }, pictogram: string }} options
 *   theatres, bare: the maps offered while no mission is open, the first one by default, and those without their ground; texts: our
 *   dictionaries; pictogram: the image at the left of the name
 */
export function prepareMap({ theatres, bare, texts, pictogram }) {
  keepTheatres([...theatres, ...bare]);
  sortList(bare);
  for (const code of ['fr', 'en']) {
    for (const key of THEATRE_TEXTS) I18N[code][`mg.${key}`] = texts[code][key];
    for (const [key, ours] of Object.entries(LINES_TEXTS)) I18N[code][key] = texts[code][ours];
    for (const [theirs, ours] of Object.entries(OUR_TEXTS)) {
      if (!(theirs in I18N[code])) throw new Error(`the Route Planner no longer has a text ${theirs}`);
      I18N[code][theirs] = texts[code][ours];
    }
  }
  for (const town of Object.values(TOWNS).flat()) town[0] = town[0].replace(/%$/, '');       // a few names of DCS end like that
  const name = document.querySelector('.tb-brand');
  name.querySelector('.tb-brand-main').textContent = texts.fr['page.name'].toUpperCase();
  const image = document.createElement('img');
  Object.assign(image, { className: 'mg-pictogram', alt: '', src: pictogram });
  name.before(image);
  setOpenButton(null);
  listen();
  keepWhatWorks();
  lendToProfile(texts);
}

/** The lines of its menu that say nothing of a mission of ours go: we have neither reference points nor layers of a file. */
function keepWhatWorks() {
  for (const useless of ['refs', 'cf']) DSP_ROWS.splice(DSP_ROWS.findIndex(({ k }) => k === useless), 1);
  DSP_ROWS.find(({ k }) => k === 'routes').n = () => String(countRoutes());
  DSP_ROWS.splice(DSP_ROWS.findIndex(({ k }) => k === 'threats') + 1, 0, { g: '', k: POWER_LINES, l: 'mg.lines' });
  const [innerState, innerToggle] = [dspState, dspToggle];
  dspState = k => {
    if (k !== POWER_LINES) return innerState(k);
    const isKnown = knowsLines();
    return { on: isKnown && linesShown(), off: !isKnown, tip: I18N[language()][isKnown ? 'mg.lines.tip' : 'mg.lines.off'] };
  };
  dspToggle = k => {
    if (k !== POWER_LINES) return innerToggle(k);
    if (!knowsLines()) return;
    localStorage.setItem(LINES_KEY, linesShown() ? 'hidden' : 'shown');
    dspSync();
    tell('display');
  };
  const innerLoad = loadDisplay;
  loadDisplay = () => {
    innerLoad();
    Object.assign(DISP, { refs: true, cf: true });          // or the menu would say for ever that something is not as usual
  };
}

const POWER_LINES = 'powerLines', LINES_KEY = 'power_lines_v1';
const linesShown = () => localStorage.getItem(LINES_KEY) !== 'hidden';
let knowsLines = () => false;
/** Whether the lines of this map are known, for the menu. @param {() => boolean} fn */
export const setKnowsLines = fn => { knowsLines = fn; };

let countRoutes = () => 0;
/** How many routes the menu says there are. @param {() => number} count */
export const setRouteCount = count => { countRoutes = count; };

let allTheatres = [];
let isLocked = false;                                     // a mission is open, and another map could be taken without it
function keepTheatres(ids) {
  allTheatres = [...RPMM.theatres()];
  for (const id in PROJECTIONS) TM_PARAMS[id] ??= PROJECTIONS[id];     // Mission Plan has none for Iraq and the Marianas of 1944
  offerTheatres(ids);
  if (!ids.includes(storedTheatre())) localStorage.setItem(THEATRE_KEY, JSON.stringify({ theatre: ids[0] }));
  RPMM.state().theatre = storedTheatre();
}

function sortList(bare) {
  const inner = renderTheatreOptions, textOf = key => I18N[language()][`mg.theatre.${key}`];
  renderTheatreOptions = () => {
    inner();
    sortTheatres(document.getElementById('theatre'), { locked: isLocked, bare, textOf });
  };
}

/**
 * On a phone, the map only has « Undo » while one edits or draws: the menu « … » of the bar has it from every tab. The same query as in
 * page.css.
 * @param {() => { label: string, disabled: boolean, run: () => void } | null} undo  null when there is nothing it could be about
 */
export function setBarUndo(undo) {
  const inner = uiBarMoreFill;
  uiBarMoreFill = list => {
    inner(list);
    const wanted = matchMedia('(max-width: 719.98px), (max-height: 480px)').matches && undo();
    if (!wanted) return;
    const drawing = document.querySelector('.mg-commands [name="undo"] svg')?.cloneNode(true) ?? null;
    const row = uiBarMoreRow(drawing, wanted.label, false, wanted.disabled, () => {
      uiBarMoreClose();
      wanted.run();
    }, '');
    row.dataset.mgUndo = '';
    list.prepend(row);
    UIMORE.rows.unshift(row);
  };
}

/** The list of the Route Planner is its own array: what is in it is what the bar offers. */
const offerTheatres = ids => void RPMM.theatres().splice(0, Infinity, ...allTheatres.filter(theatre => ids.includes(theatre.id)));

function storedTheatre() {
  try {
    return JSON.parse(localStorage.getItem(THEATRE_KEY)).theatre;
  } catch {
    return null;
  }
}

function listen() {
  // the Route Planner opens its own files with this button: ours goes first, and alone
  document.getElementById('btn-open').addEventListener('click', event => {
    event.stopImmediatePropagation();
    runOpen();
  }, true);
  // in edit mode it adds a point to its route at each tap: here the tap goes to our tools
  addPoint = (lat, lon, name) => {
    tell('tap', toDcs({ lat, lng: lon }), name || '');
    return null;
  };
  addRef = () => null;
  // Ctrl+S, unless a window or a menu is open
  workSave = () => tell('save');
  const innerMode = setTapMode;
  setTapMode = (wanted, keep) => {
    const before = mode();
    innerMode(wanted, keep);
    if (mode() !== before) tell('mode', mode());
  };
  const innerDisplay = saveDisplay;
  let drawnAs = null;
  saveDisplay = () => {
    innerDisplay();
    tell('display');
    // its menu also writes at each step of a slider: what draws a symbol only hears of a change of drawing
    const { symbols } = display();
    if (symbols === drawnAs) return;
    drawnAs = symbols;
    tell('symbols');
  };
  mapReady().then(() => {
    drawnAs = display().symbols;
    document.getElementById('theatre').addEventListener('change', () => tell('theatre'));       // after its own
  });
  // in its menu, longer than the page, the drawing of the symbols was under the bottom: it comes first
  const innerMenu = dspBuild;
  dspBuild = () => {
    innerMenu();
    DSP.panel.prepend(DSP.panel.querySelector('[data-ss]').closest('.dsp-urow'));
  };
  const innerPersist = persistLayers;
  persistLayers = () => {
    const kept = innerPersist();
    if (!replacing) tell('layers');
    return kept;
  };
  const innerCopy = drCopyLayer;
  drCopyLayer = layer => {
    copied = layer?.id ?? null;
    innerCopy(layer);
    copied = null;
  };
  // it calls this one after any change of its settings, those that come from another tab too
  const innerSync = syncControls;
  let told = JSON.stringify(units());
  measureDrawings();
  syncControls = () => {
    innerSync();
    const now = JSON.stringify(units());
    if (now === told) return;
    told = now;
    writeDrawingsAgain();
    tell('units');
  };
  // on a phone it brings a field that takes the focus to the middle of the panel, above the keyboard; a box to tick has no keyboard, and
  // it would go away between the press and the release: the click would be lost
  const innerReveal = revealPanelField;
  revealPanelField = field => {
    if (!field.matches('[type=checkbox], [type=radio], [type=range]')) innerReveal(field);
  };
  // the small « i » unfolds the credits of the background on the map, or folds them again; ours open each time
  document.addEventListener('click', event => event.target.closest('.rp-info') && tell('credits'), true);
  const innerLanguage = setLang;
  setLang = code => {
    const before = language();
    innerLanguage(code);
    if (language() !== before) tell('language', language());
  };
}

/** A drawing keeps nautical miles, in the page and in its files: these are what is read and typed, and the texts that name them. */
const DRAWN_NM = { radius: 'radiusNm', width: 'widthNm', length: 'lengthNm' };
const DRAWN_TEXTS = ['cf.nm', 'dr.lab.box', 'dr.d.corr', 'dr.f.radius', 'dr.f.width', 'dr.f.length'];
const KM_PER_NM = 1.852;
const drawnUnit = () => (units().distance === 'nm' ? 1 : KM_PER_NM);
const asRead = nm => (nm === undefined ? nm : Math.round(nm * drawnUnit() * 10) / 10);

/** Its drawings only know miles: here they follow the units of the Display menu, like its route. */
function measureDrawings() {
  const written = cfFmtNm, card = cfFiche, sheet = drSheetHtml, apply = drApply, update = drUpdateDesc;
  const converted = item => ({ ...item, ...Object.fromEntries(Object.values(DRAWN_NM).filter(key => key in item)
    .map(key => [key, asRead(item[key])])) });
  cfFmtNm = nm => written(asRead(nm));
  cfFiche = (item, ofServer) => card(item.type === 'circle' ? converted(item) : item, ofServer);
  drSheetHtml = (item, draft) => sheet(converted(item), draft);
  drApply = (target, field, value) => {
    const typed = field in DRAWN_NM ? readNum(value) : null;
    apply(target, field, typed === null ? value : String(typed / drawnUnit()));
  };
  drUpdateDesc = () => {
    update();
    const chosen = drSel()?.it ?? {};
    for (const [name, key] of Object.entries(DRAWN_NM)) {
      const field = document.getElementById(`dr-f-${name}`);
      if (field && key in chosen && field !== document.activeElement) field.value = decimal(String(asRead(chosen[key])));
    }
  };
  nameDrawnUnit();
}

const nameDrawnUnit = () => DRAWN_TEXTS.forEach(key => ['fr', 'en'].forEach(code => {
  I18N[code][key] = I18N[code][key].replace(/\b(NM|km)\b/, units().distance === 'nm' ? 'NM' : 'km');
}));

function writeDrawingsAgain() {
  nameDrawnUnit();
  drawLayers();
  drAfterLayers();
  if (DR.sheet) drRenderSheet(true);
}

/** Resolves when the map is there. */
export function mapReady() {
  return RPMM.ready;
}

// ---- the map and the theatre

/** The Leaflet map. */
export const map = () => RPMM.map();
/** The Leaflet library. */
export const leaflet = () => L;
/** The current theatre, as the .miz names it. */
export const theatre = () => RPMM.state().theatre;
/** The theatres of the bar. */
export const theatres = () => RPMM.theatres().map(item => item.id);
export const setTheatre = id => RPMM.setTheatre(id);
/** Can the map show this theatre? It needs the projection of DCS. */
export const knowsTheatre = id => allTheatres.some(item => item.id === id) && id in TM_PARAMS;
/** The name of a theatre in the language of the page. */
export const theatreName = id => I18N[language()][`th.${id}`] ?? id;
/** Called when the user takes another theatre in the bar. @param {() => void} fn */
export const onTheatre = fn => listeners.theatre.push(fn);
/** The map goes to a theatre, and the bar offers these: that of the mission alone, which `locked` says, or all of ours. */
export function showTheatre(id, offered, locked = false) {
  isLocked = locked;
  if (offered.toSorted().join() !== theatres().toSorted().join()) {
    offerTheatres(offered);
    renderTheatreOptions();
    syncControls();
  }
  if (id !== theatre()) setTheatre(id);
}

/**
 * A layer group, and a pane of its own that keeps its drawings above or below the rest: give each of them `{ pane: group.options.pane }`.
 * The Route Planner draws its layers at 390, airfields at 395, routes at 400 and labels up to 640.
 * @param {string} name
 * @param {number} zIndex
 */
export function overlay(name, zIndex) {
  const pane = `mg-${name}`;
  if (!map().getPane(pane)) map().createPane(pane).style.zIndex = zIndex;
  return L.layerGroup([], { pane }).addTo(map());
}

/** On a small screen something must still be seen: what stands at the bottom counts for no more than this part of the height. */
const MOST_COVERED = 0.6;
/** Under the sheet of the assistant nothing at all is seen: more of the height counts, and the symbols keep their own size clear. */
const MOST_UNDER_SHEET = 0.8, SYMBOL_PX = 28;

/**
 * Shows all these points, or the whole theatre without any.
 * @param {{ x: number, y: number }[]} [points] @param {number} [maxZoom] @param {number} [morePx]  covered as well, above what stands there
 */
export function showOnMap(points = [], maxZoom = 13, morePx = 0) {
  if (points.length) {
    const isSqueezed = document.body.matches('.mg-assisted.mg-drafting') && matchMedia('(max-width: 1023.98px)').matches;
    const covered = Math.min(coveredPx() + morePx, map().getSize().y * (isSqueezed ? MOST_UNDER_SHEET : MOST_COVERED));
    const clear = isSqueezed ? SYMBOL_PX : 0;
    map().fitBounds(L.latLngBounds(points.map(toLatLng)).pad(isSqueezed ? 0 : 0.2), { animate: false, maxZoom,
      paddingBottomRight: [clear, covered + clear], paddingTopLeft: [clear, bandPx() + clear] });
    return;
  }
  const { c: centre, z: zoom } = RPMM.theatres().find(item => item.id === theatre());
  map().setView(centre, zoom, { animate: false });
}

/** The bars that it puts at the bottom of the map: that of the ruler and that of the pencil. */
export const mapBars = () => document.querySelectorAll('.rl-bar, #dr-bar');

/** How much of it is hidden from the top, by the band of a proposal. */
function bandPx() {
  const band = document.querySelector('.mg-draft-band');
  return band?.offsetHeight ? band.offsetTop + band.offsetHeight : 0;
}

/** How much of the map is hidden, from the bottom, by what stands there: our editing bar, the card, its own bars. */
export function coveredPx() {
  const standing = [...document.querySelectorAll('.mg-tools, .mg-card-map, .mg-assistant'), ...mapBars()]
    .filter(({ offsetHeight }) => offsetHeight);
  const { bottom, left } = map().getContainer().getBoundingClientRect();
  // the assistant stands beside the map, or over its bottom on a narrow screen
  return Math.max(0, ...standing.map(element => element.getBoundingClientRect()).filter(box => box.right > left + 1)
    .map(({ top }) => bottom - top));
}

/**
 * Are all these points in sight, with some room around them?
 * @param {{ x: number, y: number }[]} points @param {number} [morePx]  as for `showOnMap`
 */
export const isInSight = (points, morePx = 0) => {
  const { x: width, y: height } = map().getSize(), inX = width * 0.08, edge = height * 0.08;
  const top = edge + bandPx(), bottom = height - coveredPx() - morePx - edge;
  return points.map(point => map().latLngToContainerPoint(toLatLng(point)))
    .every(({ x, y }) => x > inX && x < width - inX && y > top && y < bottom);
};

// ---- positions

/** DCS metres, x north and y east, to a Leaflet position. */
export function toLatLng({ x, y }) {
  const { lat, lon } = RPMM.dcsToLl(theatre(), x, y);
  return L.latLng(lat, lon);
}

/** A Leaflet position to DCS metres. */
export const toDcs = ({ lat, lng }) => llToDcs(theatre(), lat, lng);

/** The MGRS coordinates of a point in DCS metres, as text. */
export function toMgrs(point) {
  const { lat, lng } = toLatLng(point);
  return RPMM.toMGRS(lat, lng);
}

// ---- what a tap on the map does

/** 'read', 'edit', 'draw' or 'ruler'. */
export const mode = () => Object.keys(MODES).find(name => MODES[name] === tapMode) || 'read';
export const setMode = name => setTapMode(MODES[name]);
// On a narrow screen, the drawing and the button under the magnifier give the whole window to the map, and the panel has no height left.
let putAside = [];

/**
 * Another tab than the map takes the panel back, whatever the mode; back to the map, it is in full again.
 * @param {boolean} isPanel  the panel is what is asked for
 */
export function yieldMap(isPanel) {
  if (isPanel && SP.mq.matches) {
    const held = ['dr', 'user', 'exp'].filter(why => SP.full[why]);
    putAside.push(...held);
    held.forEach(why => spFull(why, false));
    return;
  }
  const back = putAside.filter(why => why !== 'dr' || mode() === 'draw');
  putAside = [];
  back.forEach(why => spFull(why, true));
}
/** @param {(mode: string) => void} fn */
export const onMode = fn => listeners.mode.push(fn);
/**
 * A tap on the map in edit mode. On the mark of an airfield, or of an object of a layer, the point is that of the mark and `place` its
 * name.
 * @param {(point: { x: number, y: number }, place: string) => void} fn
 */
export const onTap = fn => listeners.tap.push(fn);
/** Ctrl+S, which the browser does not hear of. @param {() => void} fn */
export const onSave = fn => listeners.save.push(fn);
/** The small « i » of the map was touched. @param {() => void} fn */
export const onCredits = fn => listeners.credits.push(fn);
/** The credits of the background that is on the map, as text. */
export const mapCredits = () => map().attributionControl.getContainer().textContent.trim();

// ---- the Display menu, symbols and layers

/**
 * What the Display menu says.
 * @returns {{ routes: 'all'|'active'|'none', threats: boolean, lines: boolean, symbols: 'nato'|'sil', profile: boolean }}
 */
export const display = () => ({ routes: DISP.routes, threats: DISP.threats, lines: linesShown(), symbols: DISP.symSet,
  profile: DISP.profile });
/** @param {() => void} fn */
export const onDisplay = fn => listeners.display.push(fn);
/** Another drawing of the symbols, NATO or silhouettes: all that shows one is to be drawn again. @param {() => void} fn */
export const onSymbols = fn => listeners.symbols.push(fn);
/** The units of the Display menu. @returns {import('./units.js').Units} */
export const units = () => ({ ...RPMM.state().units });
/** @param {() => void} fn */
export const onUnits = fn => listeners.units.push(fn);

/**
 * The drawing of a symbol, NATO or silhouette as the Display menu says.
 * @param {{ kind: string, side: 'blue'|'red'|'neutrals', sizePx?: number }} options
 * @returns {{ svg: string, width: number, height: number, anchorX: number, anchorY: number }}
 */
export function symbol({ kind, side, sizePx = 30 }) {
  const code = SYMBOLS[kind];
  if (!code || !SIDE_LETTERS[side]) throw new Error(`no symbol for ${kind}, ${side}`);
  const sidc = ((code[0] === 'C' ? 'G' : 'S') + SIDE_LETTERS[side] + code).padEnd(15, '-');
  // a control measure has no frame to fill: only its line can take the colour of its side
  const style = code[0] === 'C' ? 'line' : 'fill';
  const drawing = symRender({ sidc, style, name: '', formation: '' }, sizePx);
  return { svg: drawing.svg, width: drawing.w, height: drawing.h, anchorX: drawing.ax, anchorY: drawing.ay };
}

/** The kinds of symbol(). */
export const symbolKinds = () => Object.keys(SYMBOLS);

/** The layers of the map, drawn by hand or read from a file: { id, name, visible, items } each. */
export const layers = () => RPMM.layers();
const isDrawn = ({ source }) => source?.kind !== 'battleground';
/** A copy of the layers that the user drew or read from a file; not the one that a server shows. */
export const drawnLayers = () => structuredClone(layers().filter(isDrawn));
/** The same, with only what is seen: the eye of a layer hides all of it, and the Display menu a kind of items. */
export const shownLayers = () => drawnLayers().filter(({ visible }) => visible)
  .map(layer => ({ ...layer, items: layer.items.filter(item => cfItemShown(layer, item)) }));
const MOST_DRAWN_NAMES = 80;
/** Where the names and the texts of the drawings are on the map, in its pixels: `[left, top, right, bottom]` each. */
export function drawnNames() {
  const frame = map().getContainer(), names = [...frame.querySelectorAll('.cf-name, .cf-pt-nm, .cf-tx')].slice(0, MOST_DRAWN_NAMES);
  if (!names.length) return [];                              // nothing to measure: the browser has no page to lay out
  const { left: x, top: y } = frame.getBoundingClientRect();
  return names.map(name => name.getBoundingClientRect()).map(({ left, top, right, bottom }) => [left - x, top - y, right - x, bottom - y]);
}
/** After each change of a layer by hand. @param {() => void} fn */
export const onLayers = fn => listeners.layers.push(fn);
let copied = null;
/** The layer that « Copy to draw » is making a copy of, while the change is told; null for any other change. @returns {string | null} */
export const copiedLayer = () => copied;
let replacing = false;
/**
 * Puts these layers in the place of those that are there, without telling. They may come from a file: what cannot be read is left out.
 * @param {Object[]} wanted
 */
export function showLayers(wanted) {
  replacing = true;
  layers().splice(0, Infinity, ...wanted.map(cfLayer).filter(Boolean), ...layers().filter(layer => !isDrawn(layer)));
  layersChanged();
  replacing = false;
}

/**
 * Adds the layers of a CombatFlite file to those of the map.
 * @param {Uint8Array} bytes
 * @param {string} fileName
 * @returns {Promise<number>} how many were added
 */
export async function addLayerFile(bytes, fileName) {
  const { layers: read } = await RPMM.cfRead(bytes, fileName);
  RPMM.cfMerge(read);
  layersChanged();
  return read.length;
}

// ---- the ground profile: its functions read a route of ours in the place of its own

let profile = null;

function lendToProfile(ourTexts) {
  profile = lendRoute({ state: RPMM.state, kept: PROF, threats: THR, systems: THR_BY_ID, texts: I18N, ourTexts,
    sync: profSync, draw: profRender, read: profCompute, wasRead: profAfterData, failed: profFailed, pointAt: profCursorAt,
    setHeight: profSetH, readLeg: profLegRead, corridor: profCorridor, describe: profMeta, tile: profTile, threatTile: thrTile,
    threatsReady: profGrids, threatAt: profCell, buildGrid: thrBuildGrid, isOffline: () => !navigator.onLine });
  ({ sync: profSync, draw: profRender, read: profCompute, wasRead: profAfterData, failed: profFailed, pointAt: profCursorAt,
    setHeight: profSetH, readLeg: profLegRead, corridor: profCorridor, describe: profMeta, tile: profTile, threatTile: thrTile,
    guard: profGuard, sheet: profNavSig } = profile.instead);
  addEventListener('online', profile.readAgain);
}

/** Shows this route, as soon as what it is reading is read. @param {import('./map/profile_lent.js').Profile} route */
export const showProfile = route => profile.show(route);
/**
 * From where a threat sees what flies around it, hidden by the relief, as its own layer of threats works it out.
 * @param {{ system: string, x: number, y: number }} threat  `system`: an id of src/export/systems.js
 */
export const threatGrid = ({ system, x, y }) => profile.gridOf(theatre(), system, toLatLng({ x, y }));

// ---- the bar, the language, the theme, messages

/** Shows the "Open" button of the bar, or hides it with null. @param {(() => void)|null} run */
export function setOpenButton(run) {
  runOpen = run;
  document.getElementById('btn-open').hidden = !run;
}

/** One more button in the bar, after « Display »: it is there at every width. @param {HTMLElement} button */
export function addBarButton(button) {
  button.classList.add('tb-btn');
  document.getElementById('btn-display').after(button);
}

/** 'fr' or 'en'. */
export const language = () => RPMM.lang();
/** @param {(code: string) => void} fn */
export const onLanguage = fn => listeners.language.push(fn);
export const theme = () => document.body.dataset.theme;
/** @param {() => void} fn */
export const onTheme = fn => uiThemeWatch(fn);

/**
 * A short message at the bottom of the page.
 * @param {string} text
 * @param {{ kind?: 'info'|'done'|'error', action?: { label: string, run: () => void }, other?: { label: string, run: () => void } }}
 *   [options]  `other`: a second thing to do, beside `action`
 * @returns {() => void}  takes this message away, if it is still the one that is there
 */
export function showMessage(text, { kind = 'info', action, other } = {}) {
  const type = { info: '', done: 'ok', error: 'err' }[kind];
  RPMM.showToast(kind === 'error' ? `⚠ ${text}` : text, { type, action: action && { label: action.label, fn: action.run } });
  if (other) secondButton(other);
  const mine = ++messages;
  return () => mine === messages && hideMessage();
}
let messages = 0;

/** A window that opens is not under the message of what came before it. */
export const hideMessage = () => document.getElementById('toast')?.classList.remove('show', 'act');

/** The message of the Route Planner has room for one button only. */
function secondButton({ label, run }) {
  const toast = document.getElementById('toast'), button = document.createElement('button');
  Object.assign(button, { type: 'button', className: 'toast-action', textContent: label });
  button.addEventListener('click', () => {
    hideMessage();
    run();
  });
  toast.append(' ', button);
}

/**
 * Asks before a loss. Resolves to true for the verb, false for everything else.
 * @param {{ title: string, text: string, verb: string, cancel?: string }} options
 */
export const askBeforeLoss = options => askConfirm({ ...options, danger: true });

// ---- folding (the component of Mission Plan)

export const isOpen = (id, byDefault) => uiFoldOpen(FOLDS_KEY, id, byDefault);
export const keepOpen = (id, open) => uiFoldSave(FOLDS_KEY, id, open);
/**
 * The "fold all" icon at the right of each header, which must be in the page.
 * @param {HTMLElement[]} heads
 * @param {boolean} anyOpen
 * @param {() => void} run
 */
export const foldAllIcons = (heads, anyOpen, run) => uiFoldAll(heads, { any: anyOpen, label: uiFoldAllLabel, go: run });
