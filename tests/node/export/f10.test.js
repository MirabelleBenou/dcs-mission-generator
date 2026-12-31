/** What is drawn on the page, for the F10 map: where it is on the page, for those who may see it, and nothing else. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list, toJS } from '../../../src/core/lua.js';
import { withMeta } from '../../../src/core/state.js';
import { f10Drawings, f10Warnings, layersFor, withF10 } from '../../../src/export/f10.js';
import { toLatLon } from '../../../src/export/projection.js';
import { GOAL, addSecrets, strike, tables } from './missions.js';

const RADIANS = Math.PI / 180;
const M_PER_NM = 1852;
const PLACE = toLatLon('Syria', GOAL);
const MINE = { id: 'mine', name: 'Plan', visible: true, source: { kind: 'drawn', file: '' }, to: 'blue' };
const drawn = (items, more) => ({ ...MINE, items, ...more });
const withLayers = (layers, state = strike().state) => withMeta(state, { drawings: layers });
const USUAL = { id: 'a', name: '', color: '#123456', ...PLACE };
const only = (item) => f10Drawings(withLayers([drawn([{ ...USUAL, ...item }])])).drawings;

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
  const { drawings, left } = f10Drawings(withLayers([drawn(symbols)]));
  assert.deepEqual([drawings.map((d) => d.text), left.map(({ why }) => why)], [['Gate'], ['UNNAMED', 'UNNAMED']]);
});

test('a layer is for whom it says, whatever the side that plays; one that says nothing, or nonsense, is for nobody', () => {
  const item = { type: 'circle', radiusNm: 1, ...PLACE, color: '#000000' },
    layers = ['blue', 'red', 'all', 'nobody', null, undefined, 'neutrals'].map((to, i) => drawn([item], { id: String(i), to })),
    state = withLayers(layers),
    { drawings, counts, left } = f10Drawings(state);
  assert.deepEqual([drawings.map(({ to }) => to), counts, left], [['blue', 'red', 'all'], { blue: 1, red: 1, all: 1, nobody: 4 }, []]);
  const inFile = (side) => layersFor(state, side).map(({ id, ...layer }) => [id, 'to' in layer]);
  assert.deepEqual([inFile('blue'), inFile('red')], [[['0', false], ['2', false]], [['1', false], ['2', false]]]);
  assert.deepEqual(f10Drawings({ ...state, theatre: 'Nowhere' }).drawings, [], 'a map without a projection');
});

const LINE = { type: 'zone', kind: 'lines', color: '#ff0000' };
const spots = (n) => pairs(Array.from({ length: n }, (_, i) => ({ x: GOAL.x + (i % 97) * 10, y: GOAL.y + i })));
const NOTE = { type: 'text', fg: '#112233', bg: '#ffffff', size: 40, ...PLACE };

test('a drawing that cannot be written is left out and said, and the others go', () => {
  const wrong = {
    POINTS: [
      { ...LINE, name: 'Long', points: spots(5001) },
      { ...LINE, name: 'Bend', kind: 'curve', points: spots(700) },
      { ...LINE, name: 'Band', kind: 'corridor', widthNm: 1, points: spots(2600) },
    ],
    DAMAGED: [
      { type: 'zone' },
      { ...LINE, points: [[35, 36], [35]] },
      { ...LINE, points: spots(3), color: 'red' },
      { type: 'circle', ...PLACE },
      { ...NOTE, text: 5 },
      { type: 'constructor' },
      { type: 'toString', ...PLACE },
      { type: 'circle', radiusNm: 1, color: '#ff0000', lineWidth: 'wide', ...PLACE },
    ],
  };
  const good = { type: 'point', name: 'Gate', ...PLACE },
    state = withLayers([drawn([...wrong.POINTS, good, ...wrong.DAMAGED])]),
    { drawings, left, counts } = f10Drawings(state);
  assert.deepEqual([drawings.length, counts.blue], [1, 1]);
  assert.deepEqual(left.map(({ why }) => why), [...wrong.POINTS.map(() => 'POINTS'), ...wrong.DAMAGED.map(() => 'DAMAGED')]);
  assert.ok(withF10(state, { tables }).ok);
  const said = f10Warnings(state, { side: 'blue' }).map(({ code, params }) => [code, params.count, params.names]);
  assert.deepEqual(said, [['DRAWING_POINTS', 3, ['Long', 'Bend', 'Band']], ['DRAWING_DAMAGED', 8, ['Plan', '5', '…']]]);
});

test('more drawings than a mission takes: the first ones go, and the others are counted', () => {
  const ring = (_, i) => ({ type: 'circle', name: `C${i}`, radiusNm: 1, showName: true, color: '#00ff00', ...PLACE }),
    state = withLayers([drawn(Array.from({ length: 1001 }, ring))]),
    { drawings, left } = f10Drawings(state);
  assert.deepEqual([drawings.length, left], [2000, [{ name: 'C1000', why: 'MANY' }]]);
  assert.ok(withF10(state, { tables }).ok);
});

test('a character is never cut in two, and the ends of a line of other programs are ends of a line', () => {
  const copter = '\u{1f681}',
    [text] = only({ ...NOTE, text: `${'x'.repeat(59)}${copter} north` }),
    [line] = only({ ...LINE, points: spots(3), name: 'y'.repeat(59) + copter + 'z' });
  assert.deepEqual([text.name, line.name], ['x'.repeat(59) + copter, 'y'.repeat(59) + copter]);
  const [typed] = only({ ...NOTE, text: `One\u000bTwo\u2028Three\u0007 ${copter.slice(0, 1)}!` });
  assert.equal(typed.text, 'One\nTwo\nThree !');
});

test('in a mission of another encoding, names lose their accents, and only the texts that have some stay here', () => {
  const ring = { type: 'circle', name: 'Dépôt', radiusNm: 1, color: '#ff0000', ...PLACE },
    state = withLayers([drawn([ring, { ...NOTE, text: 'Dépôt' }])]),
    docs = { ...state.docs, mission: { ...state.docs.mission, foreign: true } },
    foreign = { ...state, docs };
  const { drawings, left } = f10Drawings(foreign);
  assert.deepEqual([drawings.map(({ name }) => name), left], [['Depot'], [{ name: 'Dépôt', why: 'LETTERS' }]]);
  assert.ok(withF10(foreign, { tables }).ok);
});

test('they are written for the file alone, and nothing of the enemy that the page hides goes with them', () => {
  const { state } = addSecrets(strike()),
    page = withLayers([drawn([{ type: 'text', text: 'Hold', fg: '#000000', bg: '#ffffff', size: 40, ...PLACE }])], state);
  const { ok, state: given } = withF10(page, { tables });
  assert.ok(ok && page.docs === state.docs, 'the open mission is as it was');
  const objects = list(get(given.docs.mission.root, 'drawings', 'layers')).flatMap((layer) => list(get(layer, 'objects')).map(toJS));
  assert.deepEqual(objects.map(({ text, layerName }) => [text, layerName]), [['Hold', 'Blue']]);
  assert.equal(withF10(state, { tables }).state, state, 'nothing drawn: nothing written');
  assert.equal(withF10(given, { tables }).state, given, 'a second time changes nothing');
});

test('a text that names an enemy group is said to whoever makes the mission, for the side that reads it', () => {
  const said = (to, options) => {
    const texts = [{ type: 'point', name: 'Beware of FOX WALK', ...PLACE }],
      state = withLayers([drawn(texts, { to })], addSecrets(strike()).state);
    return f10Warnings(state, { side: 'blue', ...options }).map(({ code, params }) => [code, params.name]);
  };
  assert.deepEqual([said('blue'), said('all')], [[['NAME_IN_DRAWING', 'Fox walk']], [['NAME_IN_DRAWING', 'Fox walk']]]);
  assert.deepEqual([said('red'), said('nobody'), said('blue', { intel: 'exact' })], [[], [], []]);
});
