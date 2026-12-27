import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, toJS } from '../../../src/core/lua.js';
import { zoneTables } from '../../../src/core/walk.js';
import { zones } from '../../../src/core/views.js';
import { smallStore } from './helpers.js';

const zoneOf = (state, id) => zones(state).find((z) => z.id === id);
const at = (x, y) => ({ x, y });
const BRIDGE = { kind: 'bridge', pos: at(1000, 2000), headingDeg: 90, lengthM: 90, widthM: 10 };

test('a zone is written as DCS writes it, round or with four corners', async () => {
  const { store, does } = await smallStore();
  const round = does('add_zone', {
    name: 'Round',
    shape: 'circle',
    pos: at(1, 2),
    radiusM: 300,
    color: '#ff000080',
    properties: { ROLE: 'target' },
  }).zoneId;
  const corners = [at(0, 0), at(0, 20), at(10, 20), at(10, 0)],
    quad = does('add_zone', { name: 'Quad', shape: 'quad', corners }).zoneId;
  assert.deepEqual([round, quad], [6, 7]);
  const [a, b] = zoneTables(store.state.docs.mission.root).slice(-2).map(toJS);
  assert.deepEqual([a.type, a.radius, a.color, a.properties], [0, 300, [1, 0, 0, 0.502], [{ key: 'ROLE', value: 'target' }]]);
  assert.deepEqual([b.type, b.x, b.y, b.verticies], [2, 5, 10, corners]);
});

test('set_zone changes what it is given', async () => {
  const { store, does } = await smallStore();
  const { zone } = does('set_zone', { zoneId: 1, name: 'Goal', radiusM: 50 });
  assert.deepEqual([zone.name, zone.radiusM, zone.x, zone.hidden], ['Goal', 50, -20000, false]);
  does('set_zone', { zoneId: 1, corners: [at(0, 0), at(0, 20), at(10, 20), at(10, 0)] });
  assert.deepEqual([zoneOf(store.state, 1).shape, zoneOf(store.state, 1).x, zoneOf(store.state, 1).name], ['quad', 5, 'Goal']);
});

test('a target of the map builds nothing: a zone goes around it, and follows it', async () => {
  const { store, does } = await smallStore();
  const { targetId, zoneId } = does('add_target', BRIDGE),
    zone = zoneOf(store.state, zoneId);
  assert.deepEqual(store.state.meta.targets, [
    { id: 1, kind: 'bridge', x: 1000, y: 2000, headingDeg: 90, lengthM: 90, widthM: 10, airfieldId: null, zoneId, source: 'placed' },
  ]);
  // the deck lies east to west: 90 m and 10 m, with 5 m around
  assert.deepEqual(
    [Math.min, Math.max].flatMap((f) => [f(...zone.corners.map((c) => Math.round(c.x))), f(...zone.corners.map((c) => Math.round(c.y)))]),
    [990, 1950, 1010, 2050],
  );
  const target = { kind: 'target', id: targetId };
  does('move_objects', { refs: [target], to: at(1500, 2000) });
  assert.deepEqual([store.state.meta.targets[0].x, Math.round(zoneOf(store.state, zoneId).x)], [1500, 1500]);
  does('move_objects', { refs: [target, { kind: 'zone', id: zoneId }], to: at(1600, 2000) });
  assert.equal(Math.round(zoneOf(store.state, zoneId).x), 1600, 'the zone moves once');
  does('rotate_objects', { refs: [target], headingDeg: 0 });
  assert.equal(store.state.meta.targets[0].headingDeg, 0);
  assert.equal(Math.round(Math.max(...zoneOf(store.state, zoneId).corners.map((c) => c.x))), 1650);
  does('set_objective', { targetId });
  assert.deepEqual(store.state.meta.objective, { target: targetId });
  const { warnings } = does('delete_objects', { refs: [target] });
  assert.deepEqual(
    [warnings.map((w) => w.code), store.state.meta.targets, store.state.meta.objective, zoneOf(store.state, zoneId)],
    [['OBJECTIVE_GONE'], [], null, undefined],
  );
});

test('nothing in DCS can tell that a runway is hit, so a runway has no zone', async () => {
  const { store, does } = await smallStore();
  const { targetId, zoneId } = does('add_target', { ...BRIDGE, kind: 'runway', airfieldId: 16 });
  assert.equal(zoneId, null);
  const made = does('set_target', { targetId, kind: 'building', lengthM: 20, widthM: 20 }).zoneId;
  assert.ok(zoneOf(store.state, made));
  assert.equal(does('set_target', { targetId, kind: 'runway' }).zoneId, null);
  assert.equal(zoneOf(store.state, made), undefined);
});

test('a target whose size is not known has a round zone, and loses it if the user takes the zone away', async () => {
  const { store, does } = await smallStore();
  const { zoneId } = does('add_target', { kind: 'free', pos: at(0, 0), name: 'Tower' });
  assert.deepEqual([zoneOf(store.state, zoneId).shape, zoneOf(store.state, zoneId).name], ['circle', 'Tower']);
  does('delete_objects', { refs: [{ kind: 'zone', id: zoneId }] });
  assert.equal(store.state.meta.targets[0].zoneId, null);
});

test('the objective goes away with the group that was it', async () => {
  const { store, does } = await smallStore();
  does('set_objective', { groupId: 6 });
  does('delete_objects', { refs: [{ kind: 'group', id: 6 }] });
  assert.equal(store.state.meta.objective, null);
  assert.equal(get(store.state.docs.mission.root, 'theatre'), 'Syria');
});

test('a target and its zone, chosen together, go as one', async () => {
  const { store, does } = await smallStore();
  const made = () => does('add_target', { kind: 'bridge', pos: { x: 500, y: 500 }, headingDeg: 0, lengthM: 90, widthM: 10 }),
    both = ({ targetId, zoneId }) => [
      { kind: 'target', id: targetId },
      { kind: 'zone', id: zoneId },
    ];
  const first = made(),
    zoneOf = ({ zoneId }) => zones(store.state).find((z) => z.id === zoneId);
  const [corner] = zoneOf(first).corners;
  does('rotate_objects', { refs: both(first), byDeg: 90 });
  const [turned] = zoneOf(first).corners;
  // a quarter turn around the middle: north becomes east
  assert.deepEqual([Math.round(turned.x - 500), Math.round(turned.y - 500)], [Math.round(500 - corner.y), Math.round(corner.x - 500)]);
  does('move_objects', { refs: both(first), byBearingDeg: 0, byDistanceM: 100 });
  assert.equal(Math.round(zoneOf(first).x), 600);
  does('delete_objects', { refs: both(first) });
  assert.deepEqual([store.state.meta.targets, zoneOf(first)], [[], undefined]);
});
