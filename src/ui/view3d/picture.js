/**
 * The picture that lies on the table: the map that is shown, or what the terrain file says of the ground. The map of DCS is cleaned of what
 * the view draws itself: its roads, its buildings, the numbers of its stands.
 */
import { PIECE_M, toDcs, toView } from './ground.js';
import { RADIANS, clamp, mix } from './vectors.js';

const PX_PER_M = 256 / PIECE_M;                // about the finest tiles of the map of DCS: 3 m
const FINER = 2;                               // what the view draws itself is twice as sharp
/** The sheet of a piece goes a little beyond it: no seam shows between two of them, from close or from afar. */
export const MAP_PX = 256 + 2 * 16;
export const SHEET_M = MAP_PX / PX_PER_M;
export const COUNTRY_PX = 1024;
/** The side in pixels of the map of a square of ground, as sharp as that of a piece. */
export const pxOf = sideM => Math.round(sideM * PX_PER_M);
const CELL_M = 100;                            // of the ground in the terrain file
const GROUND_COLOURS = { free: '#d2bd93', water: '#86a9ad', forest: '#a3a468', town: '#cdbca3', airfield: '#c3b99f', outside: '#c9b48c' };
const RUNWAY = '#a9a396', ROAD = '#f1e8d6', ROAD_EDGE = 'rgba(98, 76, 52, .62)';
const ROAD_M = 7.6, ROAD_WITH_EDGE_M = 11;
const DRAWN_ROAD_M = 25, DRAWN_WALL_M = 7;     // how much of the map a road and a wall cover, with their outlines
const TRACK = [205, 178, 138];                 // a road that the terrain file does not know is only made quieter
const BAND = 32768;
const LIGHTER = Uint8ClampedArray.from({ length: 256 }, (_, value) => 25 + 230 * (value / 255) ** 0.82);
const QUIET = 0.62;                            // what is left of the colours: the sides must stand out

/**
 * The picture of a piece of the ground.
 * @param {{ base: { canvas: HTMLCanvasElement, layer: string } | null, terrain: Object|null, centre: { x: number, y: number },
 *   x: number, z: number, buildings: import('./buildings.js').Building[], roads: { points: { x: number, y: number }[] }[] }} place
 *   `base`: what pictureOfGround of rp_ground.js gives; `x`, `z`: the middle of the piece in the view, whose `centre` DCS knows
 * @param {import('./breath.js').Breathe} breathe
 * @returns {Promise<{ picture: HTMLCanvasElement, country: number[], isWood: (x: number, z: number) => boolean }>}  `country`: its mean
 *   colour, from 0 to 1; `isWood`: from the middle of the piece
 */
export async function paintGround({ base, terrain, centre, x, z, buildings, roads }, breathe) {
  const work = sheet(MAP_PX), gameMap = base?.layer === 'dcs', middle = toDcs(centre, { x, z });
  const lines = roads.map(({ points }) => points.map(point => toView(middle, point)));
  const footprints = buildings.map(one => ({ ...one, x: one.x - x, z: one.z - z }));
  let isWood = (east, south) => terrain?.ground(toDcs(middle, { x: east, z: south })) === 'forest';
  paintCells(work, terrain, centre, { x, z });
  if (base) work.pen.drawImage(base.canvas, 0, 0, MAP_PX, MAP_PX);
  await breathe();
  if (gameMap) isWood = await cleanGameMap(work, lines, footprints, breathe);
  const fine = sheet(FINER * MAP_PX), { canvas, pen } = fine;
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(work.canvas, 0, 0, canvas.width, canvas.width);
  if (gameMap || !base) {
    strokeLines(fine, lines, ROAD_WITH_EDGE_M, ROAD_EDGE);
    strokeLines(fine, lines, ROAD_M, ROAD);
  }
  for (const [aroundM, shade] of [[7, '#281e120f'], [4.5, '#281e1214'], [2.4, '#281e121f']]) {
    fillFootprints(fine, footprints, aroundM, shade);
  }
  return { picture: canvas, country: meanColour(work.canvas), isWood };
}

/** A ground without anything on it. @returns {{ picture: HTMLCanvasElement, country: number[] }} */
export function plainGround() {
  const work = sheet(8);
  paintCells(work, null);
  return { picture: work.canvas, country: meanColour(work.canvas) };
}

/** The map around the table, in the same tones. @param {{ canvas: HTMLCanvasElement, layer: string }} base @returns {HTMLCanvasElement} */
export function paintCountry({ canvas, layer }) {
  if (layer !== 'dcs') return canvas;
  const pen = canvas.getContext('2d'), image = pen.getImageData(0, 0, canvas.width, canvas.height);
  quieten(image.data);
  pen.putImageData(image, 0, 0);
  return canvas;
}

/** A square of paper, a piece with what goes beyond it: a metre is `pxPerM` pixels, the middle is in its middle. */
function sheet(sizePx) {
  const canvas = Object.assign(document.createElement('canvas'), { width: sizePx, height: sizePx });
  return { canvas, pen: canvas.getContext('2d', { willReadFrequently: sizePx === MAP_PX }), pxPerM: sizePx / SHEET_M };
}

const onSheet = (metres, pxPerM) => (metres + SHEET_M / 2) * pxPerM;

function strokeLines({ pen, pxPerM }, lines, widthM, colour) {
  Object.assign(pen, { lineCap: 'round', lineJoin: 'round', lineWidth: widthM * pxPerM, strokeStyle: colour });
  pen.beginPath();
  for (const line of lines) line.forEach(({ x, z }, i) => pen[i ? 'lineTo' : 'moveTo'](onSheet(x, pxPerM), onSheet(z, pxPerM)));
  pen.stroke();
}

/** @param {{ x: number, z: number, turn: number, lengthM: number, widthM: number }[]} things */
function fillFootprints({ pen, pxPerM }, things, aroundM, colour) {
  pen.fillStyle = colour;
  for (const { x, z, turn, lengthM, widthM } of things) {
    pen.save();
    pen.translate(onSheet(x, pxPerM), onSheet(z, pxPerM));
    pen.rotate(turn);
    pen.scale(pxPerM, pxPerM);
    pen.fillRect(-widthM / 2 - aroundM, -lengthM / 2 - aroundM, widthM + 2 * aroundM, lengthM + 2 * aroundM);
    pen.restore();
  }
}

/** Without a map: the woods, the water and the towns, by squares of 100 m that are the same for all the pieces, and the runways. */
function paintCells(work, terrain, centre, { x, z } = { x: 0, z: 0 }) {
  const { pen, pxPerM } = work, { width: side } = work.canvas;
  pen.fillStyle = GROUND_COLOURS.free;
  pen.fillRect(0, 0, side, side);
  if (!terrain) return;
  const [west, north] = [x, z].map(middle => Math.floor((middle - SHEET_M / 2) / CELL_M) - 1), count = Math.ceil(SHEET_M / CELL_M) + 3;
  const cells = Object.assign(document.createElement('canvas'), { width: count, height: count }), cellPen = cells.getContext('2d');
  for (let row = 0; row < count; row++) {
    for (let column = 0; column < count; column++) {
      const point = toDcs(centre, { x: (west + column + 0.5) * CELL_M, z: (north + row + 0.5) * CELL_M });
      cellPen.fillStyle = GROUND_COLOURS[terrain.ground(point)];
      cellPen.fillRect(column, row, 1, 1);
    }
  }
  pen.drawImage(cells, onSheet(west * CELL_M - x, pxPerM), onSheet(north * CELL_M - z, pxPerM), count * CELL_M * pxPerM,
    count * CELL_M * pxPerM);
  const middle = toDcs(centre, { x, z }), runways = terrain.airfields.flatMap(airfield => airfield.runways)
    .map(runway => ({ ...runway, ...toView(middle, runway), turn: runway.headingDeg * RADIANS }));
  fillFootprints(work, runways, 0, RUNWAY);
}

function meanColour(canvas) {
  const small = Object.assign(document.createElement('canvas'), { width: 8, height: 8 });
  const pen = small.getContext('2d', { willReadFrequently: true });
  pen.drawImage(canvas, 0, 0, 8, 8);
  const { data } = pen.getImageData(0, 0, 8, 8);
  return [0, 1, 2].map(channel => data.reduce((sum, value, i) => (i % 4 === channel ? sum + value : sum), 0) / 64 / 255);
}

// ---- the map of DCS

/** Takes away what the view draws itself, quietens the colours, and gives the woods: the olive green of the map. */
async function cleanGameMap(work, lines, buildings, breathe) {
  const { pen } = work, image = pen.getImageData(0, 0, MAP_PX, MAP_PX), { data } = image;
  const mask = sheet(MAP_PX);
  strokeLines(mask, lines, DRAWN_ROAD_M, '#fff');
  fillFootprints(mask, buildings, DRAWN_WALL_M, '#fff');
  await breathe();
  const { data: covered } = mask.pen.getImageData(0, 0, MAP_PX, MAP_PX), holes = new Uint8Array(MAP_PX * MAP_PX);
  await inBands(breathe, (from, to) => findHoles(holes, data, covered, from, to));
  const woods = holes.map(hole => 1 - hole);
  await fillHoles(data, holes, breathe);
  await inBands(breathe, (from, to) => {
    for (let i = from; i < to; i++) if (woods[i] && !isOlive(data, i * 4)) woods[i] = 0;
    quieten(data, from, to);
  });
  pen.putImageData(image, 0, 0);
  return (x, z) => woods[Math.floor(onSheet(z, work.pxPerM)) * MAP_PX + Math.floor(onSheet(x, work.pxPerM))] === 1;
}

/** The whole picture, some rows at a time. @param {(from: number, to: number) => void} work  from this pixel to that one */
async function inBands(breathe, work) {
  for (let from = 0; from < MAP_PX * MAP_PX; from += BAND) {
    work(from, from + BAND);
    await breathe();
  }
}

const isOlive = (data, i) => data[i + 1] > data[i] * 0.86 && data[i + 2] < data[i + 1] * 0.5 && data[i + 1] > 52 && data[i + 1] < 140;
const isStandNumber = (data, i) => data[i + 2] > data[i + 1] + 16 && data[i + 2] > data[i] + 8;

/** 1 where the map is to be painted over: under the mask, and on the blue numbers of the stands with what is close to them. */
function findHoles(holes, data, mask, from, to) {
  const close = [0, 1, -1, 2, -2, MAP_PX, -MAP_PX, 2 * MAP_PX, -2 * MAP_PX];
  for (let i = from; i < to; i++) {
    if (mask[i * 4 + 3] > 90) holes[i] = 1;
    if (isStandNumber(data, i * 4)) for (const step of close) if (i + step in holes) holes[i + step] = 1;
  }
}

/** Fills the holes from their edges inwards with the colours around them. */
async function fillHoles(data, holes, breathe) {
  let left = [];
  holes.forEach((hole, i) => hole && left.push(i));
  for (let pass = 0; pass < 40 && left.length; pass++) {
    const inside = [], filled = [];
    for (const i of left) {
      let [count, red, green, blue] = [0, 0, 0, 0];
      for (const near of [i - 1, i + 1, i - MAP_PX, i + MAP_PX]) {
        if (holes[near] !== 0) continue;       // a hole too, or off the picture
        count++;
        red += data[near * 4];
        green += data[near * 4 + 1];
        blue += data[near * 4 + 2];
      }
      if (count) filled.push(i, red / count, green / count, blue / count);
      else inside.push(i);
    }
    for (let k = 0; k < filled.length; k += 4) {
      const i = filled[k];
      for (let channel = 0; channel < 3; channel++) data[i * 4 + channel] = filled[k + 1 + channel];
      holes[i] = 0;
    }
    left = inside;
    await breathe();
  }
}

/** Roads that are left go from red to the colour of a track; then less colour, and more light. */
function quieten(data, from = 0, to = data.length / 4) {
  for (let i = from * 4; i < to * 4; i += 4) {
    const road = clamp((data[i] - data[i + 1] * 1.52 - 6) / 34, 0, 1);
    if (road > 0) for (let channel = 0; channel < 3; channel++) data[i + channel] = mix(data[i + channel], TRACK[channel], road);
    const grey = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
    for (let channel = 0; channel < 3; channel++) data[i + channel] = LIGHTER[Math.round(mix(grey, data[i + channel], QUIET))];
  }
}
