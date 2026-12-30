import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { blankMission } from '../../../../src/core/blank.js';
import { distance, headingTo } from '../../../../src/core/geo.js';
import { createStore } from '../../../../src/core/store.js';
import { loadTables } from '../../../../src/core/tables.js';
import { openTerrain } from '../../../../src/terrain/terrain.js';
import { ROOM_M, closestRoom, ringsAround, roadSpots } from '../../../../src/ui/map/room.js';

const terrain = await openTerrain(new Uint8Array(readFileSync('tests/fixtures/terrain/jablah.mgt'))), tables = loadTables();
const TOWN = { x: 37600, y: 3700 }, SEA = { x: 40400, y: -2000 };
const newStore = () => createStore(blankMission(tables), { terrain, tables });
const tank = ({ x, y }) => ({ op: 'add_group',
  input: { side: 'red', country: 'USSR', pos: { x, y }, units: [{ type: 'T-55', count: 1 }] } });
const TANK = { label: 'op.addGroup', category: 'vehicle', operationsAt: spot => [[tank(spot)]] };

test('the closest place that takes a tank is on free ground, and what is offered goes there', () => {
  const store = newStore(), { state } = store, room = closestRoom(store, TOWN, TANK);
  assert.equal(terrain.ground(TOWN), 'town');
  assert.equal(terrain.ground(room.spot), 'free');
  assert.equal(store.state, state);                                                                 // looking changes nothing
  const closer = ringsAround(TOWN).filter(place => distance(place, TOWN) < distance(room.spot, TOWN) - 1);
  const goes = place => store.run('apply_batch', { label: 'x', operations: [tank(place)], dryRun: true }).ok;
  assert.ok(closer.length > 0 && !closer.some(goes));
  assert.ok(store.run('apply_batch', { label: 'op.addGroup', operations: room.operations }, 'op.addGroup').ok);
});

test('the same place is not offered twice: something stands there now', () => {
  const store = newStore(), first = closestRoom(store, TOWN, TANK);
  store.run('apply_batch', { label: 'op.addGroup', operations: first.operations }, 'op.addGroup');
  const second = closestRoom(store, TOWN, TANK);
  assert.ok(distance(first.spot, second.spot) >= 60);
});

test('too far from the land, or without a terrain, nothing is offered', () => {
  assert.equal(closestRoom(newStore(), SEA, TANK), null);
  assert.equal(closestRoom(createStore(blankMission(tables), { tables }), TOWN, TANK), null);
});

test('a column finds a road behind and under all of it, and looks the way that was asked', () => {
  for (const [ahead, other] of [[0, 180], [180, 0]]) {
    const spots = roadSpots(terrain, TOWN, 400, ahead);
    assert.ok(spots.length > 10);
    for (const spot of spots) {
      assert.ok(spot.isOnRoad && spot.headM >= 400 && distance(spot, TOWN) <= ROOM_M);
      assert.ok(terrain.roads.nearest(spot, 5));
    }
    assert.deepEqual(spots.map(spot => distance(spot, TOWN)), spots.map(spot => distance(spot, TOWN)).sort((a, b) => a - b));
    const [{ path }] = spots, looks = headingTo(path[0], path.at(-1)), off = deg => Math.abs((looks - deg + 540) % 360 - 180);
    assert.ok(off(ahead) < off(other));
  }
});

test('a column goes on through a junction to the road that leads straight to it', () => {
  const west = [{ x: 0, y: -300 }, { x: 0, y: 0 }], east = [{ x: 0, y: 0 }, { x: 0, y: 200 }], north = [{ x: 500, y: 0 }, { x: 0, y: 0 }];
  const roads = { near: () => [west, east, north].map(points => ({ main: true, points })) };
  const spots = roadSpots({ roads }, { x: 0, y: 150 }, 350, 90).filter(({ y }) => y > 0);
  assert.deepEqual(spots.map(({ x, y, headM }) => [x, y, headM]), [[0, 150, 450], [0, 100, 400], [0, 200, 500], [0, 50, 350]]);
  assert.deepEqual(spots[0].path, [{ x: 0, y: -300 }, { x: 0, y: 0 }, { x: 0, y: 200 }]);
});
