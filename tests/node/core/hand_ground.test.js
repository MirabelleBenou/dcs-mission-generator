/**
 * By hand, the ground refuses only what the editor of DCS refuses: a vehicle or an object in the water, a ship on the land. A wood, houses,
 * a slope and an airfield take what is put there; without the hand, each operation refuses as it did. A point of a route gets no warning.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forSearch, groundProblem, takesAnything } from '../../../src/core/ground.js';
import { distance } from '../../../src/core/geo.js';
import { blankMission } from '../../../src/core/blank.js';
import { createStore } from '../../../src/core/store.js';
import { groupById } from '../../../src/core/views.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf } from '../terrain/helpers.js';
import { handMadeTerrain, smallMission, tables, textsOf } from './helpers.js';

const terrain = handMadeTerrain();
const group = (id) => ({ kind: 'group', id });
const unit = (id) => ({ kind: 'unit', id });
const at = (x, y) => ({ x, y });
// the wood of the hand-made land spans x -26000..-25000, y 60000..66000; its lake x -13000..-11000, y 52000..53000
const WOOD = at(-25500, 61000), NEAR_WOOD = at(-24950, 61000), LAKE = at(-12000, 52500), FIELD = at(221470, -33250);
const OPEN = at(-22000, 61000), WEST_OF_LAKE = at(-12000, 51000), EAST_OF_LAKE = at(-12000, 54000);
const SEA = at(-301000, 0), COAST = at(-300000, 0);

const TANKS = { side: 'red', country: 'USSR', pos: OPEN, units: [{ type: 'T-55', count: 3 }] };
const SHIPS = { side: 'blue', country: 'USA', pos: SEA, units: [{ type: 'PERRY', pos: SEA }] };

/** A store on the small mission: `hand` as on the screen, `land` another terrain; `first` is done before the test looks. */
async function storeOn({ hand = false, land = terrain, first = [] } = {}) {
  const store = createStore(await smallMission(), { terrain: land, tables });
  if (hand) store.byHand();
  const ids = first.map(([op, input]) => done(store, op, input));
  return { store, ids };
}

function done(store, op, input) {
  const result = store.run(op, input);
  assert.ok(result.ok, `${op}: ${JSON.stringify(result.error)}`);
  return result;
}

const placed = (store, groupId) => groupById(store.state, groupId).units.map(({ x, y }) => at(Math.round(x), Math.round(y)));
const refusal = ({ error }) => (error.code === 'OPERATION_FAILED' ? error.params : error);

/** Each case: what is there already, and what is then asked for in the wood. */
const IN_THE_WOOD = {
  add_group: [[], () => ['add_group', { ...TANKS, pos: WOOD }]],
  add_static: [[], () => ['add_static', { side: 'red', country: 'USSR', type: 'Bunker', pos: WOOD }]],
  'move_objects, a group': [[['add_group', TANKS]], ([g]) => ['move_objects', { refs: [group(g.groupId)], to: WOOD }]],
  'move_objects, a unit': [[['add_group', TANKS]], ([g]) => ['move_objects', { refs: [unit(g.unitIds[1])], to: WOOD }]],
  rotate_objects: [[['add_group', { ...TANKS, pos: NEAR_WOOD, headingDeg: 90, spacingM: 200 }]],
    ([g]) => ['rotate_objects', { refs: [group(g.groupId)], byDeg: -90 }]],
  duplicate_objects: [[['add_group', TANKS]], ([g]) => ['duplicate_objects', { refs: [group(g.groupId)], to: WOOD }]],
  add_waypoint: [[['add_group', TANKS]], ([g]) => ['add_waypoint', { groupId: g.groupId, point: { pos: WOOD } }]],
  move_waypoint: [[['add_group', { ...TANKS, route: [{ pos: at(-21000, 61000) }] }]],
    ([g]) => ['move_waypoint', { groupId: g.groupId, index: 1, to: WOOD }]],
  add_farp: [[], () => ['add_farp', { side: 'blue', country: 'USA', pos: WOOD, kind: 'farp' }]],
};

for (const [name, [first, asked]] of Object.entries(IN_THE_WOOD)) {
  test(`${name}: refused in a wood without the hand; by hand, as if the wood were open ground`, async () => {
    // the same things are there on both sides: put by hand, where the wood makes no difference
    const strict = await storeOn({ first, land: takesAnything(terrain, 'vehicle') });
    const hand = await storeOn({ first, hand: true });
    const [op, input] = asked(hand.ids);
    const refused = (await storeOn({ first })).store.run(op, input);
    assert.equal(refusal(refused).code, 'BAD_GROUND');
    assert.equal(refusal(refused).params.why, 'forest');
    const result = done(hand.store, op, input);
    done(strict.store, op, input);
    assert.deepEqual(textsOf(hand.store.state), textsOf(strict.store.state), 'the same heights, routes and places');
    // a point of a route in the wood is taken without a word
    assert.equal(result.unusual?.why ?? null, name.endsWith('_waypoint') ? null : 'forest');
  });
}

test('the round of a patrol may pass through a wood without a word; units that go there are said, whatever their route', async () => {
  const [start, far] = [at(-22000, 61000), at(-23500, 61000)];
  const first = [['add_group', { ...TANKS, pos: start, route: [{ pos: far }, { pos: start }] }]];
  const hand = await storeOn({ first, hand: true }), refs = [group(hand.ids[0].groupId)];
  const input = { refs, to: at(-24000, 61000), route: 'loop' };
  assert.equal(refusal((await storeOn({ first })).store.run('move_objects', input)).params.why, 'forest');
  assert.equal(done(hand.store, 'move_objects', input).unusual, null);
  const both = done((await storeOn({ hand: true })).store, 'add_group', { ...TANKS, pos: WOOD, route: [{ pos: at(-25600, 61500) }] });
  assert.deepEqual(both.unusual, { why: 'forest', type: 'T-55' });
});

test('a group that stays out of the water does not hide the wood where another one goes, nor does one that goes aside', async () => {
  const first = [at(-8000, 50000), at(-21500, 58500)].map((pos, i) => ['add_group', { ...TANKS, pos, name: `G${i}` }]);
  for (const nearbyM of [0, 500]) {
    const { store, ids } = await storeOn({ hand: true, first });
    const moved = done(store, 'move_objects', { refs: ids.map(({ groupId }) => group(groupId)), to: at(-12000, 52050), nearbyM });
    assert.deepEqual([moved.left.length, moved.aside.length], nearbyM ? [0, 1] : [1, 0]);
    assert.deepEqual(moved.unusual, { why: 'forest', type: 'T-55' });
  }
});

test('on an airfield nothing is a fault, its slopes included', async () => {
  const { MarianaIslands } = JSON.parse(new TextDecoder().decode(bytesOf('data/terrain/index.json')));
  const andersen = await openTerrain(bytesOf(`data/terrain/${MarianaIslands.file}`), tables), pos = at(11425, 14223.9);
  assert.equal(andersen.ground(pos), 'airfield');
  assert.ok(andersen.slopeDeg(pos) > 25);
  const store = createStore(blankMission(tables, { theatre: 'MarianaIslands' }), { terrain: andersen, tables });
  store.byHand();
  assert.equal(groundProblem(store.lookedAt, 'vehicle', pos), null);
  const tank = { side: 'blue', country: 'USA', pos, units: [{ type: 'M-1 Abrams' }] };
  assert.ok(store.dry('add_group', tank).ok);
  assert.equal(done(store, 'add_group', tank).unusual, null);
});

test('a ship may be sent across an island, and the checks of the routes say it', async () => {
  const isIsland = ({ x }) => x < -304000 && x > -306000;
  const island = { ...terrain, ground: (point) => (isIsland(point) ? 'free' : terrain.ground(point)) };
  const across = { ...SHIPS, pos: SEA, units: [{ type: 'PERRY', pos: SEA }], route: [{ pos: at(-302000, 0) }, { pos: at(-310000, 0) }] };
  assert.equal((await storeOn({ land: island })).store.run('add_ships', across).error.params.why, 'land');
  const { store } = await storeOn({ hand: true, land: island });
  done(store, 'add_ships', across);
  const findings = done(store, 'check_mission', {}).findings.filter(({ code }) => code === 'LAND_ON_ROUTE');
  assert.deepEqual(findings.flatMap(({ params }) => params.found.map(({ from, to }) => [from, to])), [[1, 2]]);
});

test('a terrain that is looked at another way is made once, so that what is read of it is kept', () => {
  const ctx = { terrain, anyGround: true };
  assert.equal(forSearch(ctx).terrain, forSearch(ctx).terrain);
  assert.equal(takesAnything(terrain, 'ship'), takesAnything(terrain, 'ship'));
  assert.notEqual(takesAnything(terrain, 'ship'), takesAnything(terrain, 'vehicle'));
});

/** Each case: what is there already, what is asked for, and why neither the hand nor anything else may. */
const NEVER = {
  'a group in the water': [[], () => ['add_group', { ...TANKS, pos: LAKE }], 'water'],
  'an object in the water': [[], () => ['add_static', { side: 'red', country: 'USSR', type: 'Bunker', pos: LAKE }], 'water'],
  'a group moved into the water': [[['add_group', TANKS]], ([g]) => ['move_objects', { refs: [group(g.groupId)], to: LAKE }], 'water'],
  'a point in the water': [[['add_group', TANKS]],
    ([g]) => ['add_waypoint', { groupId: g.groupId, point: { pos: LAKE } }], 'water'],
  'a ship on the land': [[], () => ['add_ships', { ...SHIPS, pos: OPEN, units: [{ type: 'PERRY', pos: OPEN }] }], 'land'],
  'the point of a ship on the land': [[['add_ships', SHIPS]],
    ([g]) => ['add_waypoint', { groupId: g.groupId, point: { pos: OPEN } }], 'land'],
  'ships that turn onto the land': [[['add_ships', { ...SHIPS, pos: at(-300500, 0), headingDeg: 90,
    units: [{ type: 'PERRY', pos: at(-300500, 0) }, { type: 'PERRY', pos: at(-300500, -1500) }] }]],
    ([g]) => ['rotate_objects', { refs: [group(g.groupId)], byDeg: 90 }], 'swing'],
};

for (const [name, [first, asked, why]] of Object.entries(NEVER)) {
  test(`${name} is refused by hand too`, async () => {
    for (const hand of [false, true]) {
      const { store, ids } = await storeOn({ first, hand });
      const before = store.state, result = store.run(...asked(ids));
      assert.equal(refusal(result).code, 'BAD_GROUND');
      assert.equal(refusal(result).params.why, why);
      assert.equal(store.state, before);
    }
  });
}

test('a slope is taken by hand as a wood is, with its word', async () => {
  const SLOPE = at(90000, 90000), asked = { ...TANKS, pos: SLOPE };
  assert.equal(refusal((await storeOn()).store.run('add_group', asked)).params.why, 'slope');
  assert.equal(done((await storeOn({ hand: true })).store, 'add_group', asked).unusual?.why, 'slope');
});

test('a place off the map is refused by hand too', async () => {
  const { store } = await storeOn({ hand: true });
  assert.equal(store.run('add_group', { ...TANKS, pos: at(0, 400100) }).error.code, 'OUTSIDE_THEATRE');
});

test('by hand a leg crosses the water or the land without a word, and the checks of the routes still say it', async () => {
  const route = [{ pos: EAST_OF_LAKE }];
  const strict = await storeOn(), hand = await storeOn({ hand: true });
  const input = { ...TANKS, pos: WEST_OF_LAKE, route };
  assert.equal(strict.store.run('add_group', input).error.params.why, 'water');
  assert.equal(done(hand.store, 'add_group', input).unusual, null);
  const said = done(hand.store, 'check_mission', {}).findings.map(({ code }) => code);
  assert.ok(said.includes('WATER_ON_ROUTE'), said.join());
  const across = { ...SHIPS, pos: at(-300500, 0), units: [{ type: 'PERRY', pos: at(-300500, 0) }], route: [{ pos: at(-310000, 0) }] };
  done(hand.store, 'add_ships', across);
});

test('an airfield is a place like another: no warning, no finding; a wood has both', async () => {
  const { store } = await storeOn({ hand: true });
  assert.equal(done(store, 'add_group', { ...TANKS, pos: FIELD }).unusual, null);
  const findings = () => done(store, 'check_mission', {}).findings.filter(({ code }) => code === 'BAD_GROUND');
  assert.deepEqual(findings(), []);
  const { unusual } = done(store, 'add_group', { ...TANKS, pos: WOOD });
  assert.deepEqual(unusual, { why: 'forest', type: 'T-55' });
  assert.deepEqual(findings().flatMap(({ params }) => params.found.map(({ why }) => why)), ['forest', 'forest', 'forest']);
});

test('one more unit beside a wood goes on the open ground next to it, as without the hand', async () => {
  // a column that heads away from the wood: the next place of its layout is in it
  const first = [['add_group', { ...TANKS, pos: at(-24850, 61000), headingDeg: 0, spacingM: 60 }]];
  const strict = await storeOn({ first }), hand = await storeOn({ first, hand: true });
  for (const { store, ids } of [strict, hand]) done(store, 'add_unit', { groupId: ids[0].groupId, type: 'T-55' });
  assert.deepEqual(placed(hand.store, hand.ids[0].groupId), placed(strict.store, strict.ids[0].groupId));
  assert.equal(terrain.ground(placed(hand.store, hand.ids[0].groupId).at(-1)), 'free');
});

test('deep in a wood, by hand, one more unit goes to the next place all the same', async () => {
  const { store, ids } = await storeOn({ hand: true, first: [['add_group', { ...TANKS, pos: WOOD }]] });
  const { unusual } = done(store, 'add_unit', { groupId: ids[0].groupId, type: 'T-55' });
  assert.equal(unusual.why, 'forest');
  assert.equal(groupById(store.state, ids[0].groupId).units.length, 4);
});

test('groups moved together keep their distances over a wood; over the water one stands aside as before', async () => {
  const first = [0, 1, 2].map((i) => ['add_group', { ...TANKS, pos: at(-22000, 61000 + i * 300), name: `G${i}` }]);
  const { store, ids } = await storeOn({ hand: true, first });
  const refs = ids.map(({ groupId }) => group(groupId));
  const starts = () => ids.map(({ groupId }) => groupById(store.state, groupId).units[0]);
  const apart = () => starts().flatMap((one, i) => starts().slice(i + 1).map((other) => distance(one, other)));
  const before = apart();
  const moved = done(store, 'move_objects', { refs, to: at(-25100, 61000), nearbyM: 500 });
  assert.deepEqual([moved.aside, moved.left], [[], []]);
  apart().forEach((metres, i) => assert.ok(Math.abs(metres - before[i]) < 1));
  assert.equal(moved.unusual.why, 'forest');
  store.undo();
  // the first of them would be 100 m from the west bank of the lake, and in the water: it goes aside, the others stay where they are told
  const wet = done(store, 'move_objects', { refs: [refs[0]], to: at(-12000, 52050), nearbyM: 500 });
  assert.equal(wet.aside.length, 1);
  assert.equal(terrain.ground(starts()[0]), 'free');
});

test('a step that is done again another way is still one step of undo', async () => {
  const { store } = await storeOn({ hand: true });
  const before = textsOf(store.state);
  done(store, 'add_group', { ...TANKS, pos: WOOD });
  const again = store.amend('add_group', { ...TANKS, pos: OPEN }, 'add_group');
  assert.ok(again.ok);
  assert.deepEqual(placed(store, again.groupId)[0], OPEN);
  assert.ok(store.undo());
  assert.deepEqual(textsOf(store.state), before);
  assert.equal(store.canUndo, false);
});

test('the land and the water of a coast: the search for a place reads all of the ground, by hand too', async () => {
  const { store } = await storeOn({ hand: true });
  assert.equal(store.dry('add_group', { ...TANKS, pos: WOOD }).ok, false);
  assert.equal(store.dry('add_group', { ...TANKS, pos: FIELD }).ok, true);
  assert.equal(store.dry('add_ships', { ...SHIPS, pos: COAST, units: [{ type: 'PERRY', pos: at(-299000, 0) }] }).ok, false);
});
