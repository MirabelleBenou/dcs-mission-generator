/** What is drawn on the page, for the F10 map: where it is on the page, for those who may see it, and nothing else. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list, toJS } from '../../../src/core/lua.js';
import { withMeta } from '../../../src/core/state.js';
import { f10Drawings, f10Warnings, viewersOf, withF10 } from '../../../src/export/f10.js';
import { toLatLon } from '../../../src/export/projection.js';
import { GOAL, addSecrets, strike, tables } from './missions.js';

const RADIANS = Math.PI / 180;
const M_PER_NM = 1852;
const PLACE = toLatLon('Syria', GOAL);
const drawn = (items, more) => ({ id: 'mine', name: 'Plan', visible: true, source: { kind: 'drawn', file: '' }, items, ...more });
const withLayers = (layers, state = strike().state) => withMeta(state, { drawings: layers });
const USUAL = { id: 'a', name: '', color: '#123456', ...PLACE };
const only = (item) => f10Drawings(withLayers([drawn([{ ...USUAL, ...item }])]), { side: 'blue' }).drawings;

/** Length and true heading from one place of the map to another, on the globe. */
function onGlobe(from, to) {
  const [a, b] = [from, to].map((p) => toLatLon('Syria', p)),
    [la, lb] = [a.lat, b.lat].map((deg) => deg * RADIANS),
    dLon = (b.lon - a.lon) * RADIANS;
  const half = Math.sin((lb - la) / 2) ** 2 + Math.cos(la) * Math.cos(lb) * Math.sin(dLon / 2) ** 2,
    heading = Math.atan2(Math.sin(dLon) * Math.cos(lb), Math.cos(la) * Math.sin(lb) - Math.sin(la) * Math.cos(lb) * Math.cos(dLon));
  return { nm: (2 * 6371008.8 * Math.asin(Math.sqrt(half))) / M_PER_NM, heading: (heading / RADIANS + 360) % 360 };
}
const isNear = (value, wanted, within, what) => assert.ok(Math.abs(value - wanted) < within, `${what}: ${value}, not ${wanted}`);
const pairs = (points) => points.map(({ x, y }) => Object.values(toLatLon('Syria', { x, y })));

test('a line, an area and a circle are where the page shows them, with their look', () => {
  const points = [GOAL, { x: GOAL.x + 4000, y: GOAL.y }, { x: GOAL.x, y: GOAL.y + 9000 }];
  const zone = { type: 'zone', kind: 'lines', points: pairs(points), lineWidth: 3, dash: 'dot', lineOpacity: 0.5 };
  const [line] = only(zone);
  line.points.forEach((p, i) => isNear(Math.hypot(p.x - points[i].x, p.y - points[i].y), 0, 0.01, `point ${i}`));
  const { points: _, ...look } = line;
  const ink = { colour: '#123456', thicknessPx: 12, style: 'dot', opacity: 0.5, fill: null };
  assert.deepEqual(look, { kind: 'line', to: 'blue', name: 'Plan', ...ink });
  const [area] = only({ ...zone, closed: true, filled: true, fillOpacity: 0.2 });
  assert.deepEqual([area.kind, area.points.length, area.fill], ['area', 3, { colour: '#123456', opacity: 0.2 }]);
  const [circle, name] = only({ type: 'circle', name: 'Ring', radiusNm: 5, showName: true });
  isNear(Math.hypot(circle.pos.x - GOAL.x, circle.pos.y - GOAL.y), 0, 0.01, 'centre');
  assert.deepEqual([circle.radiusM, name.kind, name.text], [9260, 'text', 'Ring']);
});

test('a box has its length along its heading, from the middle of its first side', () => {
  const [{ points }] = only({ type: 'box', brg: 37, lengthNm: 20, widthNm: 8 }),
    [a, b, c, d] = points;
  for (const [from, to, nm, heading] of [[a, b, 20, 37], [b, c, 8, 127], [c, d, 20, 217]]) {
    const leg = onGlobe(from, to);
    isNear(leg.nm, nm, nm * 0.005, 'length');
    isNear(leg.heading, heading, 0.6, 'heading'); // the globe turns it by as much from one end to the other
  }
  isNear(Math.hypot((a.x + d.x) / 2 - GOAL.x, (a.y + d.y) / 2 - GOAL.y), 0, 0.01, 'its place');
});

test('an orbit turns on the side that it says, and a corridor is as wide as it says', () => {
  const start = { x: GOAL.x - 20000, y: GOAL.y },
    { lat, lon } = toLatLon('Syria', start),
    orbit = { type: 'orbit', lat2: lat, lon2: lon, brg: onGlobe(start, GOAL).heading, widthNm: 5 };
  for (const [clockwise, side] of [[false, -1], [true, 1]]) {
    const [{ points }] = only({ ...orbit, clockwise }),
      east = points.map((p) => (p.y - GOAL.y) * side);
    isNear(Math.max(...east), 5 * M_PER_NM, 60, 'across');
    assert.ok(Math.min(...east) > -60, 'nothing on the other side');
    isNear(Math.max(...points.map((p) => p.x)), GOAL.x + 2.5 * M_PER_NM, 60, 'its turn goes past its place');
  }
  const [{ points, fill }] = only({ type: 'zone', kind: 'corridor', widthNm: 4, points: pairs([start, GOAL]) });
  assert.ok(points.every((p) => Math.abs(Math.abs(p.y - GOAL.y) - 2 * M_PER_NM) < 5) && fill.opacity === 0.5);
});

test('a curve is closed and goes through its points; a text keeps its lines; what has no name and no shape is counted', () => {
  const corners = [GOAL, { x: GOAL.x + 5000, y: GOAL.y }, { x: GOAL.x, y: GOAL.y + 5000 }];
  const [curve] = only({ type: 'zone', kind: 'curve', points: pairs(corners) });
  assert.ok(curve.kind === 'area' && corners.every((c) => curve.points.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < 1)));
  const [text] = only({ type: 'text', text: ' Hold\r\nhere ', fg: '#ffffff', bg: '#000000', filled: true, size: 40 });
  assert.deepEqual([text.text, text.name, text.sizePx, text.fill], ['Hold\nhere', 'Hold here', 24, { colour: '#000000', opacity: 1 }]);
  const symbols = [{ type: 'symbol' }, { type: 'point' }, { type: 'point', name: 'Gate' }].map((item) => ({ ...PLACE, ...item }));
  const { drawings, left } = f10Drawings(withLayers([drawn(symbols)]), { side: 'blue' });
  assert.deepEqual([drawings.map((d) => d.text), left], [['Gate'], 2]);
});

test('what is drawn here is for the side of the players; a layer of a file, or a hidden one, for nobody until it is said', () => {
  const item = { type: 'circle', radiusNm: 1, ...PLACE, color: '#000000' };
  const [mine, file, hidden] = [
    drawn([item]),
    drawn([item], { id: 'file', source: { kind: 'combatflite', file: 'a.cf' } }),
    drawn([item], { id: 'hidden', visible: false }),
  ];
  const state = withLayers([mine, file, hidden]),
    seenBy = (from, side) => f10Drawings(from, { side }).drawings.map(({ to }) => to);
  assert.deepEqual([seenBy(state, 'red'), seenBy(state, undefined)], [['red'], []]);
  const said = withMeta(state, { drawingsFor: { mine: 'nobody', file: 'all' } });
  assert.deepEqual([seenBy(said, 'red'), viewersOf(said, hidden, 'red')], [['all'], 'nobody']);
  assert.deepEqual(f10Drawings({ ...state, theatre: 'Iraq' }, { side: 'blue' }), { drawings: [], left: 0 }, 'a map without a projection');
});

test('they are written for the file alone, and nothing of the enemy that the page hides goes with them', () => {
  const { state } = addSecrets(strike()),
    page = withLayers([drawn([{ type: 'text', text: 'Hold', fg: '#000000', bg: '#ffffff', size: 40, ...PLACE }])], state);
  const { ok, state: given } = withF10(page, { tables, side: 'blue' });
  assert.ok(ok && page.docs === state.docs, 'the open mission is as it was');
  const objects = list(get(given.docs.mission.root, 'drawings', 'layers')).flatMap((layer) => list(get(layer, 'objects')).map(toJS));
  assert.deepEqual(objects.map(({ text, layerName }) => [text, layerName]), [['Hold', 'Blue']]);
  assert.equal(withF10(state, { tables, side: 'blue' }).state, state, 'nothing drawn: nothing written');
  assert.equal(withF10(given, { tables, side: 'blue' }).state, given, 'a second time changes nothing');
});

test('a text that names an enemy group is said to whoever makes the mission, for the side that reads it', () => {
  const said = (to, options) => {
    const texts = [{ type: 'point', name: 'Beware of FOX WALK', ...PLACE }],
      state = withMeta(withLayers([drawn(texts)], addSecrets(strike()).state), { drawingsFor: { mine: to } });
    return f10Warnings(state, { side: 'blue', ...options }).map(({ code, params }) => [code, params.name]);
  };
  assert.deepEqual([said('blue'), said('all')], [[['NAME_IN_DRAWING', 'Fox walk']], [['NAME_IN_DRAWING', 'Fox walk']]]);
  assert.deepEqual([said('red'), said('nobody'), said('blue', { intel: 'exact' })], [[], [], []]);
});
