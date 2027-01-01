import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { blankMission } from '../../../../src/core/blank.js';
import { createStore } from '../../../../src/core/store.js';
import { ON_ROAD } from '../../../../src/core/kinds.js';
import { loadTables } from '../../../../src/core/tables.js';
import { groupById } from '../../../../src/core/views.js';
import {
  countRoutes, groundTile, groupToShow, heightAlong, readAlong, routeOf, seenParts, threatsOn,
} from '../../../../src/ui/map/profile_data.js';
import { lendRoute } from '../../../../src/ui/map/profile_lent.js';

const tables = loadTables(), at = (x, y) => ({ x, y });
const SEEN_BY_SA8 = 10300;

function mission() {
  const store = createStore(blankMission(tables), { tables });
  const add = (op, input) => {
    const result = store.run(op, input, op);
    assert.ok(result.ok, JSON.stringify(result.error));
    return result.groupId;
  };
  const vehicles = (side, type, pos, route) => add('add_group', { side, country: side === 'red' ? 'USSR' : 'USA', pos, units: [{ type }],
    ...(route && { route: route.map(point => ({ pos: point })) }) });
  const flight = (pos, to, player = true) => add('add_flight', { side: 'blue', country: 'USA', type: 'UH-1H', count: 1, player,
    start: 'air', pos, route: [{ pos: to, altM: 300, altRef: 'AGL' }] });
  return { store, vehicles, flight };
}

test('the chosen group is shown when it goes somewhere, or else the first flight of players', () => {
  const { store, vehicles, flight } = mission(), shown = ref => groupToShow(store.state, ref)?.id ?? null;
  const still = vehicles('red', 'T-55', at(0, 0)), convoy = vehicles('red', 'Ural-375', at(0, 5000), [at(9000, 5000)]);
  assert.equal(shown(null), null);
  const escort = flight(at(0, 20000), at(30000, 20000), false), players = flight(at(0, 30000), at(30000, 30000));
  assert.equal(countRoutes(store.state), 3);
  for (const chosen of [null, { kind: 'group', id: still }, { kind: 'target', id: 1 }]) assert.equal(shown(chosen), players);
  for (const id of [convoy, escort, players]) {
    assert.equal(shown({ kind: 'group', id }), id);
    assert.equal(shown({ kind: 'unit', id: groupById(store.state, id).units[0].id }), id);
  }
});

test('a convoy is on the ground, on its road; a flight at its altitudes', () => {
  const { store, vehicles, flight } = mission(), toSpot = ({ x, y }) => ({ lat: x / 1000, lon: y / 1000 });
  const road = [at(0, 100), at(4000, 900), at(9000, 100)];
  const terrain = { roads: { path: () => ({ points: road, lengthM: 9300, offRoadM: [0, 0] }) } };
  const convoy = vehicles('red', 'Ural-375', at(0, 0), [at(9000, 0)]), flying = flight(at(0, 0), at(5000, 0));
  const group = groupById(store.state, convoy), onRoad = group.route.map(point => ({ ...point, formation: ON_ROAD }));
  const { points, rolls, wayOf } = routeOf({ ...group, route: onRoad }, terrain, toSpot);
  assert.ok(rolls && points.every(({ alt, altRef }) => alt === 0 && altRef === 'AGL'));
  assert.deepEqual(wayOf(...points), [points[0], ...road.map(toSpot), points[1]]);
  const air = routeOf(groupById(store.state, flying), terrain, toSpot);
  assert.deepEqual([air.rolls, air.points[1].alt, air.points[1].altRef, air.wayOf(...air.points)], [false, 300, 'AGL', undefined]);
});

test('a start on the ground and a landing are as high as the ground there, whatever the file says', () => {
  const route = ['parkingCold', 'parkingHot', 'runway', 'groundCold', 'groundHot', 'turningPoint', 'flyOver', 'land', 'landRefuelRearm']
    .map((type, i) => ({ x: i * 1000, y: 0, name: '', type, altM: i === 5 ? 700 : 0, altRef: 'MSL' }));
  const { points } = routeOf({ id: 1, category: 'helicopter', name: 'A', units: [], route }, null, ({ x, y }) => ({ lat: x, lon: y }));
  assert.deepEqual(points.map(({ alt, altRef }) => `${alt} ${altRef}`),
    [...Array(5).fill('0 AGL'), '700 MSL', '0 MSL', '0 AGL', '0 AGL']);
});

test('the lines under a route say on which leg they are, and where the flight is too low for the pylons', () => {
  const place = (x, altM) => ({ x, y: 0, name: '', type: 'turningPoint', altM, altRef: 'AGL' });
  const route = [place(0, 100), place(1000, 100), place(3000, 30)], toSpot = ({ x, y }) => ({ lat: x, lon: y });
  const crossings = (from, to) => [{ x: to.x > 1000 ? 1500 : 250, y: 0, alongM: to.x > 1000 ? 500 : 250 }];
  const terrain = { powerLines: { crossings } };
  const shown = (category, land = terrain) => routeOf({ id: 1, category, name: 'A', units: [], route }, land, toSpot).lines;
  assert.deepEqual(shown('helicopter'), [{ leg: 1, share: 0.25, isLow: false }, { leg: 2, share: 0.25, isLow: true }]);
  assert.deepEqual(shown('helicopter', null), []);
});

test('only what fires from the other side, and reaches the route, counts', () => {
  const { store, vehicles, flight } = mission(), id = flight(at(0, 0), at(40000, 0));
  const near = vehicles('red', 'Osa 9A33 ln', at(20000, SEEN_BY_SA8 - 500));
  vehicles('red', 'Osa 9A33 ln', at(20000, SEEN_BY_SA8 + 500));
  vehicles('red', 'T-55', at(20000, 100));
  vehicles('blue', 'Hawk ln', at(20000, 100));
  const threats = threatsOn(store.state, groupById(store.state, id)), { x, y } = groupById(store.state, near);
  assert.deepEqual(threats, [{ key: `sa-8 ${x} ${y}`, name: 'SA-8', system: 'sa-8', x, y }]);
});

/** A reader of legs over a ground that rises by a metre for each metre to the east; a step every 10 m. */
const readSlope = async (from, to) => {
  const m = Math.hypot(to.lat - from.lat, to.lon - from.lon), n = Math.max(1, Math.ceil(m / 10));
  const between = key => Float64Array.from({ length: n + 1 }, (_, j) => from[key] + (to[key] - from[key]) * j / n);
  return { m, brg: 0, n, lat: between('lat'), lon: between('lon'), g: Float32Array.from(between('lon')), hi: n, cum: 0, safe: null };
};

test('a road is read whole, in steps of one length, with the ground that is under each', async () => {
  const spot = (lat, lon) => ({ lat, lon }), way = [spot(0, 0), spot(0, 105), spot(0, 105), spot(300, 105), spot(300, 40)];
  const leg = await readAlong(way, readSlope);
  assert.equal(leg.m, 105 + 300 + 65);
  assert.equal(leg.g.length, leg.n + 1);
  assert.deepEqual([leg.lat[0], leg.lon[0], leg.lat[leg.n], leg.lon[leg.n]], [0, 0, 300, 40]);
  assert.ok(Array.from(leg.g).every((ground, j) => ground === Math.fround(leg.lon[j])) && leg.g[leg.hi] === 105);
});

test('the parts under fire follow the line of the flight, across its points', () => {
  const samples = Array.from({ length: 21 }, (_, k) => k);
  const flat = { N: 21, d: samples.map(k => k * 100), leg: samples.map(k => (k > 10 ? 2 : 1)) };
  const read = { legs: [null, { cum: 0, m: 1000 }, { cum: 1000, m: 1000 }], flat, gp: [50, NaN, 0] };
  const points = [{ alt: 0, altRef: 'AGL' }, { alt: 1050, altRef: 'MSL' }, { alt: 50, altRef: 'MSL' }], heights = [];
  const parts = seenParts(read, points, (k, altitudeM) => {
    heights.push(Math.round(altitudeM));
    return altitudeM > 700 || k === 0;
  });
  assert.deepEqual([heights[0], heights[5], heights[10], heights[15], heights[20]], [50, 550, 1050, 550, 50]);
  assert.deepEqual(parts, [{ d0: 0, d1: 0 }, { d0: 700, d1: 1300 }]);
});

test('between two heights above the ground the flight goes over the relief; any other way is straight', () => {
  const ground = [100, 300, 100, 100, 500, 100, 100, NaN, 100], samples = ground.map((_, k) => k);
  const flat = { N: 9, d: samples.map(k => k * 100), g: ground, leg: samples.map(k => (k > 5 ? 3 : k > 2 ? 2 : 1)) };
  const read = { legs: [null, { cum: 0, m: 200 }, { cum: 200, m: 300 }, { cum: 500, m: 300 }], flat, gp: [100, 100, 100, 100] };
  const points = [['0', 'AGL'], ['100', 'AGL'], ['200', 'MSL'], ['50', 'AGL']].map(([alt, altRef]) => ({ alt: Number(alt), altRef }));
  const at = heightAlong(read, points);
  assert.deepEqual(samples.slice(0, 6).map(at), [100, 350, 200, 200, 200, 200], 'a crest of 300 m is crossed at 350, then a straight line');
  const low = heightAlong(read, points.map(point => ({ ...point, alt: 50, altRef: 'AGL' })));
  assert.deepEqual(samples.map(low), [150, 350, 150, 150, 550, 150, 150, 150, 150], 'where the ground is not known, the straight line');
});

test('our terrain takes the form of a tile of the relief, its north-west corner first', () => {
  const tile = groundTile({ z: 9, x: 307, y: 202 }, ({ lat, lon }) => (lat > 35 ? lat * 1000 + lon : null));
  const [first, right, below] = [tile[0], tile[255], tile[255 * 256]];
  assert.ok(right > first && right - first < 1 && first > 35000);
  assert.ok(below < first || Number.isNaN(below));
});

// ---- what is lent to the Route Planner: here, one of cardboard

let its, saved, drawn, now;
const OWN = Object.freeze([{ lat: 1, lon: 1 }]);

beforeEach(() => {
  const place = { points: OWN };
  [saved, drawn, now] = [[], [], 0];
  its = {
    state: () => place, threats: { act: [], grids: new Map(), state: '', spans: null }, systems: { 'sa-8': { id: 'sa-8', fire_m: 10300 } },
    kept: { key: '', data: null, seq: 0, rkey: '', topM: 900, rsig: 'x' },
    texts: { fr: { 'prof.title': 'PROFIL', 'prof.legend': 'a · b · c', 'prof.legend.base': 'b · c' } },
    ourTexts: { fr: { 'profile.coarse': 'approché' } },
    sync() {
      const key = JSON.stringify(place.points);
      if (key !== its.kept.key) its.kept.key = key;
      saved.push('sync');
    },
    draw: () => drawn.push([place.points, its.threats.act.map(({ key }) => key), its.texts.fr['prof.title'], its.texts.fr['prof.legend']]),
    setHeight: () => saved.push(place.points), read: () => place.points, wasRead() {}, failed: () => 'said', pointAt() {},
    readLeg: async () => 'straight', corridor: async () => 'corridor', describe: async () => { throw new Error('no network'); },
    tile: async () => 'its tile', threatTile: async () => 'its tile', threatsReady: () => [], threatAt: () => null, buildGrid: async a => a,
    isOffline: () => false,
  };
  globalThis.document = { documentElement: { style: { setProperty() {} } } };
});

const lent = () => lendRoute(its, () => now);
const ROUTE = { key: 'group 1', name: 'Enfield', points: [{ lat: 2, lon: 2 }, { lat: 3, lon: 3 }], wayOf: () => undefined };

test('it reads our route while it draws, and has its own again after, whatever happens', () => {
  const { instead, show } = lent(), threat = { key: 'k', name: 'SA-8', system: 'sa-8', grid: {} };
  show({ ...ROUTE, threats: [threat] });
  its.kept.data = { key: its.kept.key };
  instead.draw();
  assert.deepEqual(drawn.at(-1), [ROUTE.points, ['k'], 'PROFIL · Enfield', 'a · b · c']);
  its.draw = () => { throw new Error('broken'); };
  assert.throws(() => instead.draw(), /broken/);
  assert.equal(its.state().points, OWN);
  assert.deepEqual([its.threats.act, its.threats.state], [[], '']);
});

test('what it does to the rest of its page, it does with its own route', () => {
  const { instead, show } = lent();
  show(ROUTE);
  its.kept.data = { key: its.kept.key };
  its.draw = () => instead.setHeight(200);
  instead.draw();
  assert.equal(saved.at(-1), OWN);
});

test('while it reads the ground of a route, the next ones wait, and only the last is shown', async () => {
  const { instead, show } = lent();
  const move = lat => ({ ...ROUTE, points: [{ lat, lon: 0 }, ROUTE.points[1]] });
  show(ROUTE);
  for (const lat of [5, 6, 7]) show(move(lat));
  assert.equal(its.kept.key, JSON.stringify(ROUTE.points));
  its.kept.data = { key: its.kept.key };
  instead.wasRead();
  await null;
  assert.equal(its.kept.key, JSON.stringify(move(7).points));
});

test('another group brings the height of the graph back to what fits; the same one keeps it', () => {
  const { instead, show } = lent();
  show(ROUTE);
  instead.guard();
  assert.equal(its.kept.topM, null);
  its.kept.topM = 500;
  instead.guard();
  assert.equal(its.kept.topM, 500);
});

test('without the relief of DCS our terrain is read, and that is said; a minute later DCS is asked again', async () => {
  const { instead, show } = lent();
  show({ ...ROUTE, groundTile: tile => tile });
  const meta = await instead.describe('Syria');
  assert.deepEqual(await instead.tile('https://x/9/307/202', meta), { z: 9, x: 307, y: 202 });
  its.kept.data = { key: its.kept.key };
  instead.draw();
  assert.equal(drawn.at(-1)[3], 'approché · a · b · c');
  its.describe = async () => 'the relief';
  assert.equal(await instead.describe('Syria'), meta);
  now += 61000;
  assert.equal(await instead.describe('Syria'), 'the relief');
  its.isOffline = () => true;
  assert.equal(await instead.describe('Syria'), meta, 'without a network, nothing is asked');
});

test('without the relief and without a terrain, it says so itself', async () => {
  const { instead, show } = lent();
  show(ROUTE);
  await assert.rejects(instead.describe('Syria'));
  assert.equal(instead.failed('key'), 'said');
});

test('a convoy has neither a safe height nor zones of fire', async () => {
  const { instead, show } = lent();
  show({ ...ROUTE, rolls: true });
  its.kept.data = { key: its.kept.key };
  instead.draw();
  assert.equal(drawn.at(-1)[3], 'a');
  assert.equal(await instead.corridor(), null);
});
