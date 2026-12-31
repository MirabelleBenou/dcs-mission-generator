/**
 * The ground around a place, for the view in 3D: its altitudes, and the map that is shown, as the Route Planner reads them. With rp.js, the
 * only file that touches the Route Planner: the same rules hold here.
 */

/* global L, RE, RELIEF_BASE, reliefTheatre, reliefDesc, reliefTile, reliefM, fillTile, baseLayers, displayLayer, isPaper, PP, paperLibs,
   paperStyle, paperStyleUrl, paperPrepare, paperIdle */

import { map, theatre, toLatLng } from './rp.js';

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

/** Is the map that is shown drawn anew for each picture? Then one large picture costs less than many small ones. */
export const isDrawnWhole = () => isPaper(displayLayer());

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

const tiles = new Map(), MOST_TILES = 96;

/** The last tiles are kept: pictures of ground that are side by side share most of theirs. */
function tileImage(address) {
  const image = tiles.get(address) ?? readTile(address);
  tiles.delete(address);
  tiles.set(address, image);
  image.then(came => came ?? tiles.delete(address));
  if (tiles.size > MOST_TILES) tiles.delete(tiles.keys().next().value);
  return image;
}

/** A tile that a page may read again once it is drawn; null when it does not come. */
async function readTile(address) {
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
