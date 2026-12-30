/** The objective moves: the flights that were going to it go on going to it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { groupById, groups, tasksAt } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { apply, blank, orderWith, play } from '../engine/mission_kit.js';
import { largeBases, terrain as syria } from '../engine/theatre.js';
import { handMadeTerrain, smallStore, tables } from './helpers.js';

const at = (x, y) => ({ x, y });
const terrain = handMadeTerrain();
const TANKS = { side: 'red', country: 'USSR', units: [{ type: 'T-55', count: 3 }] };
const STRIKE = { side: 'blue', country: 'USA', type: 'F-4E-45MC', count: 2, player: true, role: 'strike', start: 'air' };
const LAND = { pos: at(221470, -33250), type: 'land', airbaseId: 16 };
const PLACE = at(100000, 10000);
const placesOf = (state, id) => groupById(state, id).route.map(({ x, y }) => [Math.round(x), Math.round(y)]);
const stateOf = (state, code, land = terrain) => check(state, { terrain: land, tables }).find((c) => c.code === code);

/** An objective of two groups, and a strike that goes over it. */
async function scene(changes = {}) {
  const { store, does, refuses } = await smallStore({ terrain });
  const { groupId: objective } = does('add_group', { ...TANKS, pos: PLACE }),
    { groupId: guard } = does('add_group', { ...TANKS, pos: at(100500, 10000) });
  does('set_objective', { groupId: objective });
  const route = [{ pos: at(140000, 0) }, { pos: at(100200, 10100) }, { pos: at(130000, 30000) }, LAND];
  const { groupId: flight } = does('add_flight', { ...STRIKE, pos: at(200000, -20000), route, ...changes });
  return { store, does, refuses, objective, guard, flight };
}

/** The same, with an objective of the generator: what was put by hand has nothing to go back to. */
async function generated() {
  const made = await scene(),
    { groupId: objective } = made.does('add_group', { ...TANKS, pos: PLACE, meta: { source: 'generated', role: 'objective' } });
  made.does('set_objective', { groupId: objective });
  return { ...made, objective };
}

/** The places that the tasks of a point aim at, and their names. */
const aims = (state, id, index) =>
  tasksAt(state, id, index)
    .filter(({ params }) => params.pos)
    .map(({ task, params: { pos } }) => [task, Math.round(pos.x), Math.round(pos.y)]);

test('the bombs follow a target of the map, for a flight that goes there, one that passes by, and guns that move with it', async () => {
  const { store, does } = await smallStore({ terrain });
  const { targetId } = does('add_target', { kind: 'free', pos: PLACE });
  does('set_objective', { targetId });
  const flies = (route) => does('add_flight', { ...STRIKE, player: false, pos: at(200000, -20000), route }).groupId;
  const there = flies([{ pos: at(140000, 0) }, { pos: PLACE }]),
    aside = flies([{ pos: at(140000, 0) }, { pos: at(130000, 30000) }]);
  const { groupId: guns } = does('add_group', { side: 'blue', country: 'USA', pos: at(110000, 0), units: [{ type: 'M-109' }] });
  const { groupId: enemy } = does('add_group', { ...TANKS, pos: at(100000, 20000) });
  for (const groupId of [there, aside])
    for (const task of ['bombPoint', 'attackScenery']) does('add_task', { groupId, index: 1, task, params: { pos: at(100050, 10000) } });
  does('add_task', { groupId: there, index: 1, task: 'bombPoint', params: { pos: at(120000, 0) } });
  does('add_task', { groupId: guns, index: 0, task: 'fireAtPoint', params: { pos: PLACE } });
  does('add_task', { groupId: enemy, index: 0, task: 'fireAtPoint', params: { pos: PLACE } });
  const before = store.state;
  const { followed } = does('move_objects', {
    refs: [
      { kind: 'target', id: targetId },
      { kind: 'group', id: guns },
    ],
    to: at(106000, 14000),
  });
  const bombs = [
    ['bombPoint', 106050, 14000],
    ['attackScenery', 106050, 14000],
  ];
  assert.deepEqual(aims(store.state, there, 1), [...bombs, ['bombPoint', 120000, 0]], 'the other target stays');
  assert.deepEqual([aims(store.state, aside, 1), aims(store.state, guns, 0)], [bombs, [['fireAtPoint', 106000, 14000]]]);
  assert.deepEqual(aims(store.state, enemy, 0), [['fireAtPoint', 100000, 10000]]);
  assert.deepEqual(
    new Map(followed.map(({ groupId, indexes, tasks }) => [groupId, [indexes, tasks]])),
    new Map([
      [there, [[2], 2]],
      [aside, [[], 2]],
      [guns, [[], 1]],
    ]),
  );
  store.undo();
  assert.equal(store.state, before);
});

test('a flight that was going to the objective follows it, in the same step, and its hours are worked out again', async () => {
  const { store, does, objective, guard, flight } = await scene();
  const before = store.state,
    old = groupById(before, flight);
  const refs = [objective, guard].map((id) => ({ kind: 'group', id }));
  const { followed, changed } = does('move_objects', { refs, to: at(70000, 50000) });
  assert.deepEqual(
    followed.map(({ byBearingDeg, byDistanceM, ...who }) => ({ ...who, by: [Math.round(byBearingDeg), Math.round(byDistanceM)] })),
    [{ groupId: flight, name: old.name, indexes: [2], tasks: 0, by: [127, 50000] }],
  );
  assert.ok(changed.some(({ kind, id }) => kind === 'group' && id === flight));
  assert.deepEqual(placesOf(store.state, flight), [
    [200000, -20000],
    [140000, 0],
    [70200, 50100],
    [130000, 30000],
    [221470, -33250],
  ]);
  const { route } = groupById(store.state, flight);
  assert.equal(route[1].etaS, old.route[1].etaS);
  assert.ok(route[2].etaS > old.route[2].etaS && route[4].etaS > old.route[4].etaS);
  assert.equal(stateOf(store.state, 'OBJECTIVE_OFF_ROUTE').state, 'good');
  store.undo();
  assert.equal(store.state, before);
});

test('during a gesture the flight is where the finger is, not further each time', async () => {
  const { store, objective, flight } = await scene();
  const gesture = store.gesture('move'),
    refs = [{ kind: 'group', id: objective }];
  for (const x of [101000, 103000, 105000]) gesture.update('move_objects', { refs, to: at(x, 10000), route: 'keep' });
  gesture.commit();
  assert.deepEqual(placesOf(store.state, flight)[2], [105200, 10100]);
  store.undo();
  assert.deepEqual(placesOf(store.state, flight)[2], [100200, 10100]);
});

test('a target of the map that is the objective takes its flights along too, by either operation', async () => {
  const { store, does, flight } = await scene();
  const { targetId } = does('add_target', { kind: 'bridge', pos: PLACE });
  does('set_objective', { targetId });
  const { followed } = does('set_target', { targetId, pos: at(101000, 10000) });
  assert.deepEqual([followed.length, placesOf(store.state, flight)[2]], [1, [101200, 10100]]);
  assert.equal(does('move_objects', { refs: [{ kind: 'target', id: targetId }], byBearingDeg: 0, byDistanceM: 1000 }).followed.length, 1);
  assert.deepEqual(placesOf(store.state, flight)[2], [102200, 10100]);
  assert.deepEqual(does('set_target', { targetId, headingDeg: 90 }).followed, []);
});

test('what is not the objective takes nobody along; a flight that goes elsewhere, is locked or defends the objective stays', async () => {
  const { store, does, objective, guard, flight } = await scene();
  const move = (id, x) => does('move_objects', { refs: [{ kind: 'group', id }], to: at(x, 10000) }).followed;
  assert.deepEqual(move(guard, 101000), []);
  const elsewhere = [{ pos: at(140000, 0) }, { pos: at(101000, 10000) }, LAND];
  does('add_flight', { ...STRIKE, pos: at(200000, -20000), route: elsewhere });
  does('add_flight', { ...STRIKE, side: 'red', country: 'USSR', type: 'MiG-29A', pos: at(0, 0), route: [{ pos: PLACE }] });
  does('set_group', { groupId: flight, locked: true });
  assert.deepEqual(move(objective, 110000), []);
  const { state, params, refs } = stateOf(store.state, 'OBJECTIVE_OFF_ROUTE');
  assert.equal(state, 'toSee');
  const place = refs.findIndex(({ id }) => id === flight),
    { name, distanceM } = params.found[place];
  assert.deepEqual([name, Math.round(distanceM / 100)], [groupById(store.state, flight).name, 98]);
});

test('a flight that could no longer keep an hour that was fixed stays where it is', async () => {
  const { store, does, objective, flight } = await scene();
  const { route } = groupById(store.state, flight);
  does('set_waypoint', { groupId: flight, index: 3, etaS: route[3].etaS });
  assert.deepEqual(does('move_objects', { refs: [{ kind: 'group', id: objective }], to: at(-200000, 300000) }).followed, []);
  assert.deepEqual(placesOf(store.state, flight)[2], [100200, 10100]);
  assert.equal(stateOf(store.state, 'OBJECTIVE_OFF_ROUTE').state, 'toSee');
});

test('the objective that goes back to where it was brings its flights back', async () => {
  const { store, does, objective, flight } = await generated();
  const place = groupById(store.state, objective);
  does('move_objects', { refs: [{ kind: 'group', id: objective }], to: at(101800, 10000) });
  const { followed, changed } = does('restore_group', { groupId: objective });
  assert.deepEqual([followed.length, changed.map(({ id }) => id)], [1, [objective, flight]]);
  const { x, y } = groupById(store.state, objective);
  assert.deepEqual([x, y], [place.x, place.y]);
  assert.deepEqual(placesOf(store.state, flight)[2], [100200, 10100]);
});

test('a site that turns around its middle takes its flights along, and one that turns on itself does not', async () => {
  const { store, does, objective, guard, flight } = await scene();
  const refs = [objective, guard].map((id) => ({ kind: 'group', id }));
  assert.deepEqual(does('rotate_objects', { refs, byDeg: 90 }).followed, []);
  assert.equal(does('rotate_objects', { refs, byDeg: 180, pivot: 'together' }).followed.length, 1);
  assert.deepEqual(placesOf(store.state, flight)[2], [100700, 10100]);
});

test('whatever moves the objective, the flights follow: its first unit goes away, the start of its route moves, a batch', async () => {
  const { store, does, objective, flight } = await scene();
  const gap = () => {
    const [{ x, y }, [fx, fy]] = [groupById(store.state, objective), placesOf(store.state, flight)[2]];
    return [Math.round(fx - x), Math.round(fy - y)];
  };
  const before = gap(),
    [first] = groupById(store.state, objective).units;
  assert.equal(does('delete_objects', { refs: [{ kind: 'unit', id: first.id }] }).followed.length, 1);
  assert.deepEqual(gap(), before);
  assert.equal(does('move_waypoint', { groupId: objective, index: 0, to: at(103000, 12000) }).followed.length, 1);
  assert.deepEqual(gap(), before);
  // each operation of a batch has its own, and the batch does not move them a second time
  const input = (x) => ({ refs: [{ kind: 'group', id: objective }], to: at(x, 12000) });
  const operations = [105000, 107000].map((x) => ({ op: 'move_objects', input: input(x) }));
  const { results } = does('apply_batch', { label: 'x', operations });
  assert.deepEqual([results.map(({ followed }) => followed.length), gap()], [[1, 1], before]);
  store.undo();
  assert.deepEqual(gap(), before);
});

test('a column is met on its way: a flight follows that place, as far as it moves', async () => {
  const { store, does } = await smallStore({ terrain });
  const { groupId: column } = does('add_group', { ...TANKS, pos: PLACE, route: [{ pos: at(100000, 50000) }] });
  does('set_objective', { groupId: column });
  const meets = (y) =>
    does('add_flight', { ...STRIKE, pos: at(200000, 0), route: [{ pos: at(140000, 0) }, { pos: at(100100, y) }] }).groupId;
  const [half, end] = [meets(30000), meets(50000)],
    points = () => [half, end].map((id) => placesOf(store.state, id)[2]);
  const drag = (route) => does('move_objects', { refs: [{ kind: 'group', id: column }], to: at(104000, 10000), route }).followed;
  assert.deepEqual(
    [drag('shift').map(({ byDistanceM }) => byDistanceM), points()],
    [
      [4000, 4000],
      [
        [104100, 30000],
        [104100, 50000],
      ],
    ],
  );
  store.undo();
  // its start moves alone: half of that is felt half way, and nothing at the end
  assert.deepEqual(
    [drag('keep').map(({ byDistanceM }) => byDistanceM), points()],
    [
      [2000],
      [
        [102100, 30000],
        [100100, 50000],
      ],
    ],
  );
});

test('a patrol of the enemy that flies over a target of the map does not follow it', async () => {
  const { store, does } = await smallStore({ terrain });
  const { targetId } = does('add_target', { kind: 'bridge', pos: PLACE });
  does('set_objective', { targetId });
  const over = { player: false, role: 'cap', pos: at(0, 0), route: [{ pos: at(100100, 10000) }, { pos: at(60000, 0) }] };
  const patrol = does('add_flight', { ...STRIKE, ...over, side: 'red', country: 'USSR', type: 'MiG-29A' }).groupId;
  const move = (x) => does('move_objects', { refs: [{ kind: 'target', id: targetId }], to: at(x, 10000) }).followed.map((f) => f.groupId);
  assert.deepEqual(move(105000), []);
  assert.deepEqual(placesOf(store.state, patrol)[1], [100100, 10000]);
  // nor when somebody strikes it: he follows, with his escort, and the patrol stays
  store.undo();
  const strike = does('add_flight', { ...STRIKE, pos: at(200000, 0), route: [{ pos: PLACE }] }).groupId,
    escort = does('add_flight', { ...STRIKE, ...over, pos: at(201000, 0), type: 'F-15C' }).groupId;
  assert.deepEqual(move(105000), [strike, escort]);
});

/** The mission of an order, and the same with its objective 2 km away or more, where the ground lets it stand. */
function drawnThenMoved(order, before) {
  const { after } = play(order, syria, before),
    { objective } = after.meta;
  const { site } = groupById(after, objective.group).meta,
    refs = groups(after)
      .filter(({ id, meta }) => id === objective.group || (site && meta.site === site))
      .map(({ id }) => ({ kind: 'group', id }));
  const place = groupById(after, objective.group),
    to = [2, 3, 4, 5].flatMap((km) => [0, 90, 180, 270].map((deg) => ({ byBearingDeg: deg, byDistanceM: km * 1000 })));
  const moves = to.map((where) => [{ op: 'move_objects', input: { refs, ...where, route: 'keep' } }]);
  const moved = moves.map((operations) => tryTo(after, operations)).find(Boolean);
  assert.ok(moved, 'the site finds no other place');
  const now = groupById(moved, objective.group),
    flight = groups(moved).find(({ players }) => players),
    target = flight.route.find(({ name }) => name === 'OBJ');
  assert.ok(Math.hypot(now.x - place.x, now.y - place.y) > 1900);
  assert.ok(Math.hypot(target.x - now.x, target.y - now.y) < 300);
  assert.equal(stateOf(moved, 'OBJECTIVE_OFF_ROUTE', syria).state, 'good');
  const again = draw(order, { terrain: syria, state: moved, tables, tries: { route: 1 } });
  assert.ok(!again.refused.some(({ code }) => code === 'ROUTE_KEPT'), JSON.stringify(again.refused));
  return flight;
}

test('the route of the generator follows the objective that it drew, and the next draw may still write another', () => {
  const order = orderWith({ players: { flights: [{ type: 'Mi-24P', count: 2 }] }, objective: { kind: 'depot' }, seed: 'follow' });
  const { meta } = drawnThenMoved(order);
  assert.deepEqual([meta.source, Boolean(meta.touched)], ['generated', false]);
  // the same for a flight that was there, whose route the generator wrote
  const [base] = largeBases,
    put = { side: 'blue', country: 'CJTF Blue', type: 'Mi-24P', count: 2, player: true, start: 'parkingCold', airbaseId: base.id };
  const before = apply(blank(), [{ op: 'add_flight', input: put }], syria),
    { id } = groups(before).find(({ players }) => players);
  const flight = drawnThenMoved({ ...order, players: { flights: [{ groupId: id }] } }, before);
  assert.deepEqual([flight.id, flight.meta.source], [id, 'placed']);
});

function tryTo(state, operations) {
  try {
    return apply(state, operations, syria);
  } catch {
    return null;
  }
}
