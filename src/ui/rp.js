/**
 * The map. This is the only file that touches the Route Planner of DCS Mission Plan, which the page is built on: its names are listed
 * below, the build stops if one of them is gone, and no other file uses them. What is exported speaks our own words and units
 * (ARCHITECTURE.md, section 3).
 *
 * The Route Planner runs before this script and starts when the document is ready. Its functions call each other by their global names,
 * so giving one of these names a new function is how the page hears of a change.
 */

/* global RPMM, L, I18N, TM_PARAMS, tapMode, llToDcs, setTapMode, addPoint, addRef, setLang, uiThemeWatch, askConfirm, symRender,
   layersChanged, renderTheatreOptions, uiFoldAll, uiFoldAllLabel, uiFoldOpen, uiFoldSave, DISP, saveDisplay, revealPanelField,
   syncControls, DR, cfFmtNm, cfFiche, decimal, drAfterLayers, drApply, drRenderSheet, drSel, drSheetHtml, drUpdateDesc, drawLayers,
   readNum, cfLayer, persistLayers, TOWNS, DSP, dspBuild,
   RE, RELIEF_BASE, reliefTheatre, reliefDesc, reliefTile, reliefM, fillTile, baseLayers, displayLayer, isPaper, PP, paperLibs, paperStyle,
   paperStyleUrl, paperPrepare, paperIdle */

import { familiar } from './familiar.js';

const THEATRE_KEY = 'mp_theatre_v1';
const FOLDS_KEY = 'folds_v1';
const MODES = { read: 'read', edit: 'wp', draw: 'draw', ruler: 'ruler' };
// our texts (src/i18n) that take the place of its own in the bar and on the map
const OUR_TEXTS = {
  'app.title': 'page.name', 'app.short': 'page.short', 'tb.subtitle': 'page.subtitle', 'tap.wp': 'mode.edit',
  'tb.open.mm': 'bar.open', 'tb.open.mm.tip': 'bar.open.tip', 'info.credits': 'about.title', 'dsp.symset': 'display.symbols',
  // here a drawing that goes away can come back
  'dr.confirmDel.text': 'drawing.delete', 'confirm.layer.text': 'drawing.deleteLayer', 'confirm.layers.text': 'drawing.deleteLayers',
};
const SIDE_LETTERS = { blue: 'F', red: 'H', neutrals: 'N' };
const SYMBOLS = {
  infantry: 'GPUCI---', mechanized: 'GPUCIZ--', armour: 'GPUCA---', recon: 'GPUCR---', artillery: 'GPUCF---', airDefence: 'GPUCD---',
  helicopterUnit: 'GPUCVR--', engineers: 'GPUCE---', logistics: 'GPUSS---', tank: 'GPEVATH-', ifv: 'GPEVAI--', sam: 'GPEWMS--',
  aaa: 'GPEWAH--', radar: 'GPESR---', plane: 'APMF----', fighter: 'APMFF---', attack: 'APMFA---', bomber: 'APMFB---',
  transport: 'APMFC---', helicopter: 'APMH----', attackHelicopter: 'APMHA---', farp: 'CPSPR---',
};

const listeners = { tap: [], mode: [], language: [], display: [], credits: [], units: [], layers: [], symbols: [] };
const tell = (kind, ...args) => listeners[kind].forEach(fn => fn(...args));
let runOpen = null;

// ---- before the Route Planner starts

/**
 * Prepares the Route Planner. To call while the page is being read, before it starts.
 * @param {{ theatres: string[], texts: { fr: Object, en: Object }, pictogram: string }} options
 *   theatres: the only maps offered, the first one being the default; texts: our dictionaries; pictogram: the image at the left of the name
 */
export function prepareMap({ theatres, texts, pictogram }) {
  keepTheatres(theatres);
  for (const [key, text] of Object.entries(I18N.fr)) if (typeof text === 'string') I18N.fr[key] = familiar(text);
  for (const code of ['fr', 'en']) {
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
}

let allTheatres = [];

function keepTheatres(ids) {
  allTheatres = [...RPMM.theatres()];
  offerTheatres(ids);
  if (!ids.includes(storedTheatre())) localStorage.setItem(THEATRE_KEY, JSON.stringify({ theatre: ids[0] }));
  RPMM.state().theatre = ids[0];
}

/** The list of the Route Planner is its own array: what is in it is what the bar offers. */
function offerTheatres(ids) {
  RPMM.theatres().splice(0, Infinity, ...allTheatres.filter(theatre => ids.includes(theatre.id)));
}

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
  mapReady().then(() => { drawnAs = display().symbols; });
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
/** The map goes to the theatre of a mission, the only one that the bar then offers. */
export function showTheatre(id) {
  if (id === theatre()) return;
  offerTheatres([id]);
  renderTheatreOptions();
  setTheatre(id);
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

/** Shows all these points, or the whole theatre without any. @param {{ x: number, y: number }[]} [points] @param {number} [maxZoom] */
export function showOnMap(points = [], maxZoom = 13) {
  if (points.length) {
    map().fitBounds(L.latLngBounds(points.map(toLatLng)).pad(0.2), { animate: false, maxZoom, paddingBottomRight: [0, underBarPx()] });
    return;
  }
  const { c: centre, z: zoom } = RPMM.theatres().find(item => item.id === theatre());
  map().setView(centre, zoom, { animate: false });
}

/** How much of the map our editing bar hides, from the bottom. */
export function underBarPx() {
  const bar = document.querySelector('.mg-tools:not([hidden])');
  return bar ? Math.max(0, map().getContainer().getBoundingClientRect().bottom - bar.getBoundingClientRect().top) : 0;
}

/** The bars that it puts at the bottom of the map: that of the ruler and that of the pencil. */
export const mapBars = () => document.querySelectorAll('.rl-bar, #dr-bar');

/** Are all these points in sight, with some room around them? @param {{ x: number, y: number }[]} points */
export const isInSight = points => {
  const { x: width, y: height } = map().getSize(), inX = width * 0.08, top = height * 0.08, bottom = height - underBarPx() - top;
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
/** @param {(mode: string) => void} fn */
export const onMode = fn => listeners.mode.push(fn);
/**
 * A tap on the map in edit mode. On the mark of an airfield, or of an object of a layer, the point is that of the mark and `place` its
 * name.
 * @param {(point: { x: number, y: number }, place: string) => void} fn
 */
export const onTap = fn => listeners.tap.push(fn);
/** The small « i » of the map was touched. @param {() => void} fn */
export const onCredits = fn => listeners.credits.push(fn);
/** The credits of the background that is on the map, as text. */
export const mapCredits = () => map().attributionControl.getContainer().textContent.trim();

// ---- the Display menu, symbols and layers

/** What the Display menu says. @returns {{ routes: 'all'|'active'|'none', threats: boolean, symbols: 'nato'|'sil' }} */
export const display = () => ({ routes: DISP.routes, threats: DISP.threats, symbols: DISP.symSet });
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
/** After each change of a layer by hand. @param {() => void} fn */
export const onLayers = fn => listeners.layers.push(fn);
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

// ---- the ground around a place, for the view in 3D

const TILE_PX = 256;
const PAPER_WAIT_MS = 8000;

/**
 * Where the metres around a point fall among the pixels of the tiles of a zoom. Over a few kilometres the grid of DCS and that of the tiles
 * are a turn and a scale apart: `north` and `east` are what one metre does.
 */
function pixelsAround(centre, zoom, reachM) {
  const at = (north, east) => map().project(toLatLng({ x: centre.x + north, y: centre.y + east }), zoom);
  const step = (ahead, behind) => ahead.subtract(behind).divideBy(2 * reachM);
  return { middle: at(0, 0), north: step(at(reachM, 0), at(-reachM, 0)), east: step(at(0, reachM), at(0, -reachM)) };
}

/** The tiles under a square that is turned among them, and the pixel where the first one starts. */
function tilesUnder({ middle, north, east }, halfM, zoom, areas) {
  const reach = axis => (Math.abs(north[axis]) + Math.abs(east[axis])) * halfM + 2;
  const first = axis => Math.floor((middle[axis] - reach(axis)) / TILE_PX);
  const last = axis => Math.floor((middle[axis] + reach(axis)) / TILE_PX);
  const tiles = [], corner = (x, y) => map().unproject([x * TILE_PX, y * TILE_PX], zoom);
  for (let x = first('x'); x <= last('x'); x++) {
    for (let y = first('y'); y <= last('y'); y++) {
      const ground = L.latLngBounds(corner(x, y + 1), corner(x + 1, y));
      if (!areas.length || areas.some(area => L.latLngBounds(area).intersects(ground))) tiles.push({ x, y });
    }
  }
  const size = axis => (last(axis) - first(axis) + 1) * TILE_PX;
  return { tiles, left: first('x') * TILE_PX, top: first('y') * TILE_PX, width: size('x'), height: size('y') };
}

/**
 * The altitudes of DCS around a point, from the tiles that the Route Planner reads for its relief: about 60 m from one to the next.
 * @param {{ x: number, y: number }} centre
 * @param {number} sideM
 * @returns {Promise<{ columns: number, rows: number, metres: Float32Array, place: (point: { x: number, y: number }) => [number, number] }
 *   | null>}  row by row; NaN where nothing came; `place` gives the column and the row of a point, between two of them. Null without a
 *   network, or on a map without a relief
 */
export async function reliefAround(centre, sideM) {
  const id = theatre();
  if (!navigator.onLine || !reliefTheatre(id)) return null;
  let about;
  try {
    about = await reliefDesc(id);
  } catch {
    RE.descs.delete(id);                       // the Route Planner would keep the failure: the next view asks again
    return null;
  }
  const zoom = about.maxNativeZoom, frame = pixelsAround(centre, zoom, sideM / 2);
  const { tiles, left, top, width, height } = tilesUnder(frame, sideM / 2, zoom, [about.bounds]);
  const metres = new Float32Array(width * height).fill(NaN);
  await Promise.all(tiles.map(async ({ x, y }) => {
    const address = `${RELIEF_BASE}${id}/${fillTile(about.elev, zoom, x, y)}`, bytes = await reliefTile(address);
    if (!bytes) return RE.tiles.delete(address);
    const start = (y * TILE_PX - top) * width + x * TILE_PX - left;
    for (let row = 0, i = 0; row < TILE_PX; row++) {
      for (let column = 0; column < TILE_PX; column++, i += 4) metres[start + row * width + column] = reliefM(bytes, i, about);
    }
  }));
  const { middle, north, east } = frame;
  const along = (axis, { x, y }) => middle[axis] + north[axis] * (x - centre.x) + east[axis] * (y - centre.y) - 0.5;
  return { columns: width, rows: height, metres, place: point => [along('x', point) - left, along('y', point) - top] };
}

/**
 * The map that is shown now, as a picture of a square of ground, the north of DCS up.
 * @param {{ x: number, y: number }} centre
 * @param {number} sideM
 * @param {number} sizePx
 * @returns {Promise<{ canvas: HTMLCanvasElement, layer: string } | null>}  `layer`: 'dcs' for the map of the game; null when only the grid
 *   is shown, without a network, or when nothing came
 */
export async function pictureOfGround(centre, sideM, sizePx) {
  const layer = displayLayer();
  if (layer === 'grid' || !navigator.onLine) return null;
  const canvas = Object.assign(document.createElement('canvas'), { width: sizePx, height: sizePx });
  try {
    const drawn = await (isPaper(layer) ? drawPaper : drawTiles)(canvas, centre, sideM, layer);
    return drawn ? { canvas, layer } : null;
  } catch {
    return null;                               // the view says that it has no map, whatever the reason
  }
}

/** The layers of the map, from the coarsest to the finest, each put together before it is turned: no seam shows. */
async function drawTiles(canvas, centre, sideM) {
  const pxPerM = canvas.width / sideM, atZero = pixelsAround(centre, 0, sideM / 2).north, context = canvas.getContext('2d');
  const wanted = Math.round(Math.log2(pxPerM / Math.hypot(atZero.x, atZero.y)));
  const sheets = await Promise.all(baseLayers.filter(({ options }) => (options.minZoom ?? 0) <= wanted).map(async layer => {
    const { minNativeZoom = 0, maxNativeZoom = 18, zones, bounds, subdomains } = layer.options;
    const zoom = Math.max(minNativeZoom, Math.min(maxNativeZoom, wanted)), frame = pixelsAround(centre, zoom, sideM / 2);
    const { tiles, left, top, width, height } = tilesUnder(frame, sideM / 2, zoom, zones ?? (bounds ? [bounds] : []));
    const sheet = Object.assign(document.createElement('canvas'), { width, height }), pen = sheet.getContext('2d');
    const came = await Promise.all(tiles.map(async ({ x, y }) => {
      const image = await tileImage(L.Util.template(layer._url, { ...layer.options, x, y, z: zoom, s: subdomains[0] }));
      if (image) pen.drawImage(image, x * TILE_PX - left, y * TILE_PX - top, TILE_PX, TILE_PX);
      return image !== null;
    }));
    return { sheet, frame, left, top, came: came.includes(true) };
  }));
  context.imageSmoothingQuality = 'high';
  for (const { sheet, frame: { middle, north, east }, left, top, came } of sheets) {
    if (!came) continue;
    // metres of a pixel, right (east) and down (south), from what a metre does to the pixels
    const area = east.x * -north.y + north.x * east.y, half = canvas.width / 2;
    context.setTransform(-north.y * pxPerM / area, -east.y * pxPerM / area, north.x * pxPerM / area, east.x * pxPerM / area, half, half);
    context.drawImage(sheet, left - middle.x, top - middle.y);
  }
  context.resetTransform();
  return sheets.some(({ came }) => came);
}

/** A tile that a page may read again once it is drawn; null when it does not come. */
async function tileImage(address) {
  const image = Object.assign(new Image(), { crossOrigin: 'anonymous', src: address });
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
}

/** The paper map is drawn by MapLibre: a second one, out of sight, turned like the grid of DCS, for the time of a picture. */
async function drawPaper(canvas, centre, sideM, layer) {
  await paperLibs();
  const address = paperStyleUrl(layer, theatre()), style = paperPrepare(await paperStyle(address), address);
  const { x, y } = pixelsAround(centre, 0, sideM / 2).north, { lat, lng } = toLatLng(centre), side = `${canvas.width}px`;
  const box = document.createElement('div');
  Object.assign(box.style, { position: 'fixed', left: `-${side}`, width: side, height: side });
  document.body.append(box);
  // the zooms of MapLibre are those of tiles of 512 pixels
  const paper = new PP.mod.Map({ container: box, style, interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: 1,
    canvasContextAttributes: { preserveDrawingBuffer: true }, center: [lng, lat], bearing: Math.atan2(x, -y) * 180 / Math.PI,
    zoom: Math.log2(canvas.width / sideM / Math.hypot(x, y)) - 1 });
  try {
    await paperIdle(paper, PAPER_WAIT_MS);
    canvas.getContext('2d').drawImage(paper.getCanvas(), 0, 0, canvas.width, canvas.height);
    return paper.loaded();
  } finally {
    paper.remove();
    box.remove();
  }
}

// ---- the bar, the language, the theme, messages

/** Shows the "Open" button of the bar, or hides it with null. @param {(() => void)|null} run */
export function setOpenButton(run) {
  runOpen = run;
  document.getElementById('btn-open').hidden = !run;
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
 * @param {{ kind?: 'info'|'done'|'error', action?: { label: string, run: () => void } }} [options]
 */
export function showMessage(text, { kind = 'info', action } = {}) {
  const type = { info: '', done: 'ok', error: 'err' }[kind];
  RPMM.showToast(kind === 'error' ? `⚠ ${text}` : text, { type, action: action && { label: action.label, fn: action.run } });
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
