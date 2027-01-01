/**
 * What the user drew on the map of the page, for the F10 map of DCS: each item of a layer of Mission Plan becomes one or two drawings of
 * the core. Shapes are worked out on the plane of the map of DCS, where its own drawings lie.
 */
import { centre, headingTo, offset } from '../core/geo.js';
import { VIEWERS_OF_LAYER } from '../core/meta.js';
import { MOST_DRAWINGS, MOST_POINTS, canWriteDrawing } from '../core/ops/drawings.js';
import { createStore } from '../core/store.js';
import { pictureOf } from './picture.js';
import { fromLatLon, hasProjection } from './projection.js';
import { wellFormed } from './words.js';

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
const UNNAMED = 'Mission Generator';
const LONGEST_NAME = 60;
const SIDES = ['blue', 'red'];
/** How many names a warning gives. */
const MOST_NAMES = 3;

const between = (value, [least, most]) => Math.round(Math.min(most, Math.max(least, value)));

/**
 * Who a layer is for: it is written in it, and what is not is for nobody. The same word holds for all that is given: the F10 map, the map
 * of the briefing, the work file and the layers.
 * @param {{ to?: string | null }} layer
 * @returns {'blue' | 'red' | 'all' | 'nobody'}
 */
export const viewersOf = ({ to }) => (VIEWERS_OF_LAYER.includes(to) ? to : 'nobody');

/** Is it for this side, alone or with the other one? */
const isSeenBy = (side) => (layer) => [side, 'all'].includes(viewersOf(layer));

/**
 * The layers drawn by hand that go in a file for this side, as `dcs-layers-v1` has them: who they are for stays here.
 * @param {import('../core/state.js').State} state
 * @param {'blue' | 'red'} side
 */
export const layersFor = (state, side) => state.meta.drawings.filter(isSeenBy(side)).map(({ to, ...layer }) => layer);

/**
 * @typedef {'UNNAMED' | 'POINTS' | 'MANY' | 'LETTERS' | 'DAMAGED'} WhyLeft  a symbol without a name, which would be nothing there; more
 *   points than a drawing takes; more drawings than a mission takes; letters that this mission cannot hold; what is no drawing any more
 * @typedef {{ layer: object, name: string, to: 'blue' | 'red' | 'all' | 'nobody', made: import('../core/f10.js').Drawing[],
 *   why?: WhyLeft }} DrawnItem  something drawn on the page, by its name or that of its layer, as the drawings that it makes for DCS: none
 *   when it is for nobody, or when it cannot be written, and `why`
 * @param {import('../core/state.js').State} state
 * @returns {DrawnItem[]}
 */
export function drawnItems(state) {
  const isKnown = hasProjection(state.theatre);
  let count = 0;
  return state.meta.drawings.flatMap((layer) => {
    const to = viewersOf(layer);
    return layer.items.map((item) => {
      const { made = [], why } = to === 'nobody' || !isKnown ? {} : writable(state, layer, item, to),
        isTooMany = !why && count + made.length > MOST_DRAWINGS,
        name = titleOf(item.name) || titleOf(item.text) || titleOf(layer.name);
      if (!why && !isTooMany) count += made.length;
      return { layer, name, to, made: isTooMany ? [] : made, ...((why || isTooMany) && { why: why ?? 'MANY' }) };
    });
  });
}

/**
 * @param {import('../core/state.js').State} state
 * @returns {{ drawings: import('../core/f10.js').Drawing[], counts: Record<'blue' | 'red' | 'all' | 'nobody', number>,
 *   left: { name: string, why: WhyLeft }[] }}  what goes on the F10 map; how many of what is on the page go to whom; and what cannot be
 *   written, that `counts` leaves out
 */
export function f10Drawings(state) {
  const items = drawnItems(state),
    going = items.filter(({ why }) => !why),
    counts = { blue: 0, red: 0, all: 0, nobody: 0 };
  for (const { to } of going) counts[to] += 1;
  const left = items.filter(({ why }) => why).map(({ name, why }) => ({ name, why }));
  return { drawings: going.flatMap(({ made }) => made), counts, left };
}

/** The first of these names, once each, and a sign when there are more of them. @param {string[]} names */
export function firstNames(names) {
  const first = [...new Set(names.filter(Boolean))].slice(0, MOST_NAMES);
  return names.length > first.length ? [...first, '…'] : first;
}

/** An item as the drawings that it makes, or why it cannot be written. */
function writable({ theatre, docs }, layer, item, to) {
  if (!isSound(item)) return { why: 'DAMAGED' };
  const isForeign = Boolean(docs.mission.foreign),
    nameOf = ({ name }) => cut(isForeign ? plain(titleOf(name)) : titleOf(name)),
    made = drawingsOf(theatre, item).map((drawing) => ({ ...drawing, to, name: nameOf(drawing) || nameOf(layer) || UNNAMED }));
  if (!made.length) return { why: 'UNNAMED' };
  if (made.some(({ points }) => points?.length > MOST_POINTS)) return { why: 'POINTS' };
  if (isForeign && made.some(({ text }) => text && RE_BEYOND_ASCII.test(text))) return { why: 'LETTERS' };
  return made.every(canWriteDrawing) ? { made } : { why: 'DAMAGED' };
}

const RE_BEYOND_ASCII = /[^\x00-\x7f]/;
/** Without its accents: only the editor of DCS shows the name of a drawing. */
const plain = (name) => name.normalize('NFD').replace(/[^\x20-\x7e]/g, '');
const cut = (name) => [...name].slice(0, LONGEST_NAME).join('').trim();

/** One line, without what no title of DCS takes. */
const titleOf = (name) =>
  wellFormed(name ?? '')
    .replace(/[\s\u0000-\u001f\u007f]+/g, ' ')
    .trim();

/**
 * The mission with these drawings on its F10 map, for the file that is given; the same one when there is nothing to change.
 * @returns {{ ok: true, state: Object } | { ok: false, error: { code: string, params: Object } }}
 */
export function withF10(state, { tables }) {
  const store = createStore(state, { tables }),
    done = store.run('write_drawings', { drawings: f10Drawings(state).drawings });
  return done.ok ? { ok: true, state: store.state } : { ok: false, error: done.error };
}

/**
 * What whoever makes the mission must know of its drawings: the names of the enemy that these texts give away (a text is read by the side
 * that sees its layer), and what does not go to DCS.
 * @param {import('../core/state.js').State} state
 * @param {import('./picture.js').PictureOptions} options
 * @returns {import('./picture.js').Warning[]}
 */
export function f10Warnings(state, options) {
  const { drawings, left } = f10Drawings(state),
    texts = drawings.filter(({ kind }) => kind === 'text');
  const found = SIDES.flatMap((side) => {
    const read = texts.filter(({ to }) => to === side || to === 'all').map(({ text }) => ({ key: 'f10', text }));
    return read.length ? pictureOf(state, { ...options, side }).namesIn(read) : [];
  });
  const cited = new Set(found.map(({ params }) => params.name)),
    reasons = new Set(left.map(({ why }) => why));
  return [
    ...[...cited].map((name) => ({ code: 'NAME_IN_DRAWING', params: { name }, refs: [] })),
    ...[...reasons].map((reason) => {
      const names = left.filter(({ why }) => why === reason).map(({ name }) => name);
      return { code: `DRAWING_${reason}`, params: { count: names.length, names: firstNames(names) }, refs: [] };
    }),
  ];
}

// ---------------------------------------------------------------- one item

const PLACE = ['lat', 'lon'];
/** What each type cannot do without: numbers. A layer comes from a file, that anybody may have changed. */
const NUMBERS = {
  zone: [],
  circle: [...PLACE, 'radiusNm'],
  box: [...PLACE, 'brg', 'lengthNm', 'widthNm'],
  orbit: [...PLACE, 'lat2', 'lon2', 'brg', 'widthNm'],
  point: PLACE,
  symbol: PLACE,
  text: PLACE,
};

/** Can it be drawn? A layer comes from a file, that anybody may have changed. */
export function isSound(item) {
  if (!Object.hasOwn(NUMBERS, item.type) || !NUMBERS[item.type].every((field) => Number.isFinite(item[field]))) return false;
  if (item.type === 'text') return typeof item.text === 'string';
  const isPlace = (pair) => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite);
  return item.type !== 'zone' || (Array.isArray(item.points) && item.points.length > 1 && item.points.every(isPlace));
}

/** An item of a layer as drawings of DCS. */
export function drawingsOf(theatre, item) {
  const at = ([lat, lon]) => fromLatLon(theatre, { lat, lon });
  return SHAPES[item.type](item, { at, pos: item.lat === undefined ? null : at([item.lat, item.lon]), theatre });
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
  const said = wellFormed(text)
    .replace(/\r\n?|[\u000b\u000c\u0085\u2028\u2029]/g, '\n') // the ends of a line of other programs
    .replace(/[\u0000-\u0008\u000e-\u001f\u007f]/g, '')
    .trim();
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
export function gridHeading(theatre, { lat, lon }, brg) {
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
