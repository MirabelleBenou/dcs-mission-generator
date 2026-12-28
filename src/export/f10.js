/**
 * What the user drew on the map of the page, for the F10 map of DCS: each item of a layer of Mission Plan becomes one or two drawings of
 * the core. Shapes are worked out on the plane of the map of DCS, where its own drawings lie.
 */
import { createStore } from '../core/store.js';
import { centre, headingTo, offset } from '../core/geo.js';
import { pictureOf } from './picture.js';
import { fromLatLon, hasProjection } from './projection.js';

const M_PER_NM = 1852;
/** A step to the north and to the east, in degrees, to find where a heading goes on the plane. */
const STEP_DEG = 0.01;
/** A line of 2 pixels on the page is one of 8 for DCS, which its editor uses as well. */
const PX_FOR_ONE = 4;
const THICKNESS_PX = [2, 20];
/** The letters of the page are measured in fourths of a pixel; 40, the usual size, is 24 for DCS. */
const LETTER = 0.6;
const LETTER_PX = [12, 60];
const STEPS_OF_CURVE = 8;
const STEPS_OF_TURN = 12;
const DRAWN = 'drawn';
const UNNAMED = 'Mission Generator';
const LONGEST_NAME = 60;
const SIDES = ['blue', 'red'];

const between = (value, [least, most]) => Math.round(Math.min(most, Math.max(least, value)));

/**
 * Who sees a layer: what the user said, else the side of the players for what he drew himself. A layer that came with a file, or that is
 * hidden on the page, is for nobody until he says so.
 * @param {import('../core/state.js').State} state
 * @param {{ id: string, visible?: boolean, source?: { kind: string } }} layer
 * @param {'blue' | 'red' | undefined} side
 * @returns {'blue' | 'red' | 'all' | 'nobody'}
 */
export function viewersOf(state, { id, visible, source }, side) {
  const chosen = state.meta.drawingsFor?.[id];
  return chosen ?? (source?.kind === DRAWN && visible !== false && SIDES.includes(side) ? side : 'nobody');
}

/**
 * @param {import('../core/state.js').State} state
 * @param {{ side?: 'blue' | 'red' }} options  that of the players
 * @returns {{ drawings: import('../core/f10.js').Drawing[], left: number }}  `left`: the points and the symbols without a name, which would
 *   be nothing on the F10 map
 */
export function f10Drawings(state, { side }) {
  if (!hasProjection(state.theatre)) return { drawings: [], left: 0 };
  const found = state.meta.drawings.flatMap((layer) => {
    const to = viewersOf(state, layer, side),
      nameOf = ({ name }) => titleOf(name).slice(0, LONGEST_NAME) || titleOf(layer.name) || UNNAMED;
    const shown = (drawing) => ({ ...drawing, to, name: nameOf(drawing) });
    return to === 'nobody' ? [] : layer.items.map((item) => drawingsOf(state.theatre, item).map(shown));
  });
  return { drawings: found.flat(), left: found.filter((list) => !list.length).length };
}

/** One line, without what no title of DCS takes. */
const titleOf = (name) =>
  String(name ?? '')
    .replace(/[\s\u0000-\u001f\u007f]+/g, ' ')
    .trim();

/**
 * The mission with these drawings on its F10 map, for the file that is given; the same one when there is nothing to change.
 * @returns {{ ok: true, state: Object } | { ok: false, error: { code: string, params: Object } }}
 */
export function withF10(state, { tables, side }) {
  const store = createStore(state, { tables }),
    done = store.run('write_drawings', { drawings: f10Drawings(state, { side }).drawings });
  return done.ok ? { ok: true, state: store.state } : { ok: false, error: done.error };
}

/**
 * The names of the enemy that these texts give away, for whoever makes the mission: a text is read by the side that sees its layer.
 * @param {import('../core/state.js').State} state
 * @param {import('./picture.js').PictureOptions} options
 * @returns {import('./picture.js').Warning[]}
 */
export function f10Warnings(state, options) {
  const texts = f10Drawings(state, options).drawings.filter(({ kind }) => kind === 'text');
  const found = SIDES.flatMap((side) => {
    const read = texts.filter(({ to }) => to === side || to === 'all').map(({ text }) => ({ key: 'f10', text }));
    return read.length ? pictureOf(state, { ...options, side }).namesIn(read) : [];
  });
  const names = new Set(found.map(({ params }) => params.name));
  return [...names].map((name) => ({ code: 'NAME_IN_DRAWING', params: { name }, refs: [] }));
}

// ---------------------------------------------------------------- one item

function drawingsOf(theatre, item) {
  const at = ([lat, lon]) => fromLatLon(theatre, { lat, lon });
  return SHAPES[item.type]?.(item, { at, pos: item.lat === undefined ? null : at([item.lat, item.lon]), theatre }) ?? [];
}

/** By type of item: `pos` is its place, `at` turns a pair of degrees into a place. */
const SHAPES = {
  zone: zoneDrawings,
  circle: circleDrawings,
  box: boxDrawings,
  orbit: orbitDrawings,
  point: (item, { pos }) => label(item, pos),
  symbol: (item, { pos }) => label(item, pos),
  text: textDrawings,
};

function inkOf({ name, color, lineOpacity = 1, lineWidth = 2, dash = 'solid', filled, fillOpacity = 0.5 }) {
  const fill = filled ? { colour: color, opacity: fillOpacity } : null;
  return { name, colour: color, opacity: lineOpacity, style: dash, thicknessPx: between(lineWidth * PX_FOR_ONE, THICKNESS_PX), fill };
}

/** Its name, written there: DCS keeps that of a drawing to itself. */
function label({ name, color = '#000000' }, pos) {
  const text = titleOf(name);
  return text ? [{ kind: 'text', name: text, colour: color, pos, text }] : [];
}

function textDrawings({ name, text, fg, bg, filled, size }, { pos }) {
  const said = text?.replace(/\r\n?/g, '\n').trim();
  if (!said) return [];
  const fill = filled ? { colour: bg, opacity: 1 } : null;
  return [{ kind: 'text', name: name || said, colour: fg, fill, pos, text: said, sizePx: between(size * LETTER, LETTER_PX) }];
}

function circleDrawings(item, { pos }) {
  return [{ ...inkOf(item), kind: 'circle', pos, radiusM: item.radiusNm * M_PER_NM }, ...(item.showName ? label(item, pos) : [])];
}

function zoneDrawings(item, { at }) {
  const { kind, closed, widthNm, color, fillOpacity = 0.5 } = item,
    points = item.points.map(at),
    ink = inkOf(item);
  if (kind === 'corridor') {
    const fill = { colour: color, opacity: fillOpacity };
    return [{ ...ink, kind: 'area', points: bandOf(points, widthNm * M_PER_NM), fill }, ...label(item, points[points.length >> 1])];
  }
  const isCurve = kind === 'curve' && points.length > 2,
    around = isCurve ? curveOf(points) : points,
    isArea = (isCurve || (closed && kind !== 'flot')) && around.length > 2;
  return [{ ...ink, kind: isArea ? 'area' : 'line', points: around, fill: isArea ? ink.fill : null }, ...label(item, centre(points))];
}

/** The place of a box is the middle of the side that it starts from; `brg` goes along its length. */
function boxDrawings(item, { pos, theatre }) {
  const ahead = gridHeading(theatre, item, item.brg),
    [length, half] = [item.lengthNm * M_PER_NM, (item.widthNm * M_PER_NM) / 2];
  const corners = [[0, -half], [length, -half], [length, half], [0, half]],
    points = corners.map(([along, right]) => offset(pos, ahead, along, right));
  return [{ ...inkOf(item), kind: 'area', points }, ...label(item, offset(pos, ahead, length / 2, -half))];
}

/** Two legs and two half turns: the first leg comes to the place of the orbit, which then turns to its left, or to its right. */
function orbitDrawings(item, { pos, at, theatre }) {
  const from = at([item.lat2, item.lon2]),
    ahead = gridHeading(theatre, item, item.brg),
    wide = item.widthNm * M_PER_NM * (item.clockwise ? 1 : -1);
  const turn = (start, way) =>
    Array.from({ length: STEPS_OF_TURN + 1 }, (_, i) => (i * Math.PI) / STEPS_OF_TURN).map((angle) =>
      offset(start, ahead, (way * Math.sin(angle) * Math.abs(wide)) / 2, ((1 - way * Math.cos(angle)) * wide) / 2),
    );
  const points = [...turn(pos, 1), ...turn(from, -1)];
  return [{ ...inkOf({ ...item, dash: 'dash' }), kind: 'area', points }, ...label(item, offset(centre([pos, from]), ahead, 0, wide))];
}

/** Where a true heading goes on the plane of the map, whose north is not that of the globe. */
function gridHeading(theatre, { lat, lon }, brg) {
  const angle = (brg * Math.PI) / 180,
    ahead = { lat: lat + Math.cos(angle) * STEP_DEG, lon: lon + (Math.sin(angle) * STEP_DEG) / Math.cos((lat * Math.PI) / 180) };
  return headingTo(fromLatLon(theatre, { lat, lon }), fromLatLon(theatre, ahead));
}

/** A band around a line: at each point, half the width on each side of the way from the point before to the one after. */
function bandOf(points, widthM) {
  const side = (right) =>
    points.map((point, i) => {
      const [before, after] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]];
      return offset(point, headingTo(before, after), 0, (right * widthM) / 2);
    });
  return [...side(-1), ...side(1).reverse()];
}

/** The closed curve of Catmull and Rom, that the page draws through the same points. */
function curveOf(points) {
  const at = (i) => points[(i + points.length) % points.length];
  const between4 = (a, b, c, d, t) => (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3) / 2;
  return points.flatMap((_, i) =>
    Array.from({ length: STEPS_OF_CURVE }, (__, k) => k / STEPS_OF_CURVE).map((t) => {
      const four = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      return { x: between4(...four.map((p) => p.x), t), y: between4(...four.map((p) => p.y), t) };
    }),
  );
}
