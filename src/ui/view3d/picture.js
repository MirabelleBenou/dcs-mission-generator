/**
 * The picture that lies on the table: the map that is shown, or what the terrain file says of the ground. The map of DCS is cleaned of what
 * the view draws itself: its roads, its buildings, the numbers of its stands.
 */
import { TABLE_M, toDcs, toView } from './ground.js';
import { RADIANS, clamp, mix } from './vectors.js';

export const MAP_PX = 1024;                    // about the finest tiles of the map of DCS: 3 m
const PICTURE_PX = 2048;
const CELL_M = 100;                            // of the ground in the terrain file
const GROUND_COLOURS = { free: '#d2bd93', water: '#86a9ad', forest: '#a3a468', town: '#cdbca3', airfield: '#c3b99f', outside: '#c9b48c' };
const RUNWAY = '#a9a396', ROAD = '#f1e8d6', ROAD_EDGE = 'rgba(98, 76, 52, .62)';
const ROAD_M = 7.6, ROAD_WITH_EDGE_M = 11;
const DRAWN_ROAD_M = 25, DRAWN_WALL_M = 7;     // how much of the map a road and a wall cover, with their outlines
const TRACK = [205, 178, 138];                 // a road that the terrain file does not know is only made quieter
const BAND = 32 * MAP_PX;
const LIGHTER = Uint8ClampedArray.from({ length: 256 }, (_, value) => 25 + 230 * (value / 255) ** 0.82);
const QUIET = 0.62;                            // what is left of the colours: the sides must stand out

/**
 * @param {{ base: { canvas: HTMLCanvasElement, layer: string } | null, terrain: Object|null, centre: { x: number, y: number },
 *   buildings: import('./buildings.js').Building[], roads: { points: { x: number, y: number }[] }[] }} place  `base`: what pictureOfGround
 *   of rp.js gives
 * @param {import('./breath.js').Breathe} breathe
 * @returns {Promise<{ picture: HTMLCanvasElement, country: number[], isWood: (x: number, z: number) => boolean }>}  `country`: its mean
 *   colour, from 0 to 1
 */
export async function paintGround({ base, terrain, centre, buildings, roads }, breathe) {
  const work = sheet(MAP_PX), gameMap = base?.layer === 'dcs';
  const lines = roads.map(({ points }) => points.map(point => toView(centre, point)));
  let isWood = (x, z) => terrain?.ground(toDcs(centre, { x, z })) === 'forest';
  paintCells(work, terrain, centre);
  if (base) work.pen.drawImage(base.canvas, 0, 0, MAP_PX, MAP_PX);
  await breathe();
  if (gameMap) isWood = await cleanGameMap(work, lines, buildings, breathe);
  const { canvas, pen, pxPerM } = sheet(PICTURE_PX);
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(work.canvas, 0, 0, PICTURE_PX, PICTURE_PX);
  if (gameMap || !base) {
    strokeLines({ pen, pxPerM }, lines, ROAD_WITH_EDGE_M, ROAD_EDGE);
    strokeLines({ pen, pxPerM }, lines, ROAD_M, ROAD);
  }
  for (const [aroundM, shade] of [[7, '#281e120f'], [4.5, '#281e1214'], [2.4, '#281e121f']]) {
    fillFootprints({ pen, pxPerM }, buildings, aroundM, shade);
  }
  return { picture: canvas, country: meanColour(work.canvas), isWood };
}

/** A ground without anything on it. @returns {{ picture: HTMLCanvasElement, country: number[] }} */
export function plainGround() {
  const work = sheet(MAP_PX);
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

/** A square of paper, the table's size: a metre is `pxPerM` pixels, the centre is in its middle. */
function sheet(sizePx) {
  const canvas = Object.assign(document.createElement('canvas'), { width: sizePx, height: sizePx });
  return { canvas, pen: canvas.getContext('2d', { willReadFrequently: sizePx === MAP_PX }), pxPerM: sizePx / TABLE_M };
}

const onSheet = (metres, pxPerM) => (metres + TABLE_M / 2) * pxPerM;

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

/** Without a map: the woods, the water and the towns, by squares of 100 m, and the runways. */
function paintCells(work, terrain, centre) {
  const { pen } = work, count = TABLE_M / CELL_M;
  pen.fillStyle = GROUND_COLOURS.free;
  pen.fillRect(0, 0, MAP_PX, MAP_PX);
  if (!terrain) return;
  const cells = Object.assign(document.createElement('canvas'), { width: count, height: count }), cellPen = cells.getContext('2d');
  for (let row = 0; row < count; row++) {
    for (let column = 0; column < count; column++) {
      const point = toDcs(centre, { x: (column + 0.5) * CELL_M - TABLE_M / 2, z: (row + 0.5) * CELL_M - TABLE_M / 2 });
      cellPen.fillStyle = GROUND_COLOURS[terrain.ground(point)];
      cellPen.fillRect(column, row, 1, 1);
    }
  }
  pen.drawImage(cells, 0, 0, MAP_PX, MAP_PX);
  const runways = terrain.airfields.flatMap(airfield => airfield.runways)
    .map(({ x, y, headingDeg, lengthM, widthM }) => ({ ...toView(centre, { x, y }), turn: headingDeg * RADIANS, lengthM, widthM }));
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
