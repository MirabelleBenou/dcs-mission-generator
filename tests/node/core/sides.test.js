/** A group that changes sides: what bound it to the former one goes away or turns with it, and is said. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { removeIn } from '../../../src/core/lua.js';
import { withRoot } from '../../../src/core/state.js';
import { createStore } from '../../../src/core/store.js';
import { groupById, tasksAt } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { handMadeTerrain, smallStore, tables, textsOf, undoesAll } from './helpers.js';

const at = (x, y) => ({ x, y });
const terrain = handMadeTerrain();
const RED = 'CJTF Red',
  BLUE = 'CJTF Blue';
const codes = ({ warnings }) => warnings.map(({ code }) => code);

/** A column, a flight that attacks it, and another that escorts the first. */
async function scene() {
  const small = await smallStore({ terrain }),
    { store, does } = small;
  const flies = (type, y, role, last) =>
    does('add_flight', {
      side: 'blue',
      country: BLUE,
      type,
      count: 2,
      player: false,
      start: 'air',
      pos: at(60000, y),
      role,
      route: [{ pos: at(20000, 2000) }, { pos: last }],
    }).groupId;
  const { groupId: column } = does('add_group', { side: 'red', country: RED, pos: at(1000, 2000), units: [{ type: 'M-113', count: 3 }] });
  const [strike, escort] = [flies('A-10C', 3000, 'cas', at(1000, 2000)), flies('F-15C', 9000, 'escort', at(9000, 0))];
  does('add_task', { groupId: strike, index: 1, task: 'attackGroup', params: { targetId: column } });
  does('add_task', { groupId: strike, index: 1, task: 'orbit', params: { pattern: 'circle' } });
  does('add_task', { groupId: escort, index: 1, task: 'escort', params: { targetId: strike } });
  const told = (id) =>
    tasksAt(store.state, id, 1)
      .filter(({ auto }) => !auto)
      .map(({ task }) => task);
  return { ...small, told, column, strike, escort };
}

test('nobody goes on attacking what is now on his side, and the other tasks stay', async () => {
  const { store, does, told, column, strike } = await scene(),
    before = textsOf(store.state);
  const result = does('change_side', { groupId: column, country: BLUE }),
    { name } = groupById(store.state, strike);
  assert.deepEqual(result.dropped, [{ groupId: strike, name, index: 1, what: 'task', task: 'attackGroup' }]);
  assert.deepEqual([codes(result), told(strike)], [['NO_SENSE_LEFT'], ['orbit']]);
  assert.ok(result.changed.some(({ id }) => id === strike));
  store.undo();
  assert.deepEqual(textsOf(store.state), before);
});

test('nobody goes on escorting an enemy, whichever of the two has left', async () => {
  const one = await scene();
  assert.deepEqual(
    one.does('change_side', { groupId: one.escort, country: RED }).dropped.map(({ groupId, task }) => [groupId, task]),
    [[one.escort, 'escort']],
  );
  const two = await scene();
  const { dropped } = two.does('change_side', { groupId: two.strike, country: RED });
  assert.deepEqual(
    new Set(dropped.map(({ groupId, task }) => `${groupId} ${task}`)),
    new Set([`${two.strike} attackGroup`, `${two.escort} escort`]),
  );
  assert.deepEqual([two.told(two.escort), two.told(two.strike)], [[], ['orbit']]);
});

test('those that change sides together stay together, and the one that cannot is said', async () => {
  const { store, does, refuses, told, column, strike, escort } = await scene();
  const changes = [
    { groupId: escort, country: RED },
    { groupId: strike, country: RED },
    { groupId: column, country: BLUE },
    { groupId: 999999, country: BLUE },
  ];
  refuses('change_sides', { changes, allOrNothing: true }, 'NOT_FOUND');
  const { moved, left, dropped, turned } = does('change_sides', { changes });
  assert.deepEqual([moved, dropped, turned], [[escort, strike, column], [], []]);
  assert.deepEqual(
    left.map(({ id, code }) => [id, code]),
    [[999999, 'NOT_FOUND']],
  );
  assert.deepEqual([told(escort), told(strike)], [['escort'], ['attackGroup', 'orbit']]);
  assert.deepEqual(
    [escort, strike, column].map((id) => groupById(store.state, id).side),
    ['red', 'red', 'blue'],
  );
});

test('troops are not taken aboard by the other side', async () => {
  const { store, does } = await smallStore({ terrain });
  const squad = (y) => {
    const { groupId } = does('add_group', { side: 'red', country: RED, pos: at(1000, y), units: [{ type: 'Infantry AK ver2', count: 4 }] });
    does('add_task', { groupId, index: 0, task: 'waitForTransport', params: {} });
    return groupId;
  };
  const [a, b] = [squad(2000), squad(2300)];
  const hip = {
    side: 'red',
    country: RED,
    type: 'Mi-8MT',
    count: 2,
    player: false,
    start: 'groundCold',
    pos: at(3000, 3000),
    role: 'transport',
  };
  const { groupId } = does('add_flight', { ...hip, route: [{ pos: at(2000, 2000) }] });
  does('add_task', { groupId, index: 1, task: 'pickUp', params: { groupIds: [a, b], pos: at(1500, 2500) } });
  const boards = () =>
    tasksAt(store.state, groupId, 1)
      .filter(({ task }) => task === 'pickUp')
      .map(({ params }) => params.groupIds);
  does('change_side', { groupId: a, country: BLUE });
  assert.deepEqual(boards(), [[b]]);
  assert.equal(does('change_side', { groupId: b, country: BLUE }).dropped.length, 1);
  assert.deepEqual(boards(), []);
});

test('a pad that changes hands: those that start from it are said and found by the checks, those that came to it fly over', async () => {
  const { store, does } = await smallStore({ terrain });
  const { groupId: pad, unitId: padId } = does('add_farp', {
    side: 'red',
    country: 'USSR',
    pos: at(30000, 2000),
    kind: 'farp',
    evenIfEnemyNear: true,
  });
  const hind = { side: 'red', country: 'USSR', type: 'Mi-24P', count: 2, player: true, start: 'parkingCold', padId };
  const { groupId } = does('add_flight', {
    ...hind,
    route: [
      { pos: at(10000, 2000), altM: 60 },
      { pos: at(30000, 2000), type: 'land', padId },
    ],
  });
  const wrong = () => check(store.state, { terrain, tables }).find(({ code }) => code === 'PAD_NOT_FRIENDLY');
  assert.equal(wrong().ok, true);
  const result = does('change_side', { groupId: pad, country: BLUE });
  assert.deepEqual(codes(result), ['NO_SENSE_LEFT', 'PAD_NOT_FRIENDLY']);
  assert.deepEqual(
    result.dropped.map(({ groupId: id, index, what }) => [id, index, what]),
    [[groupId, 2, 'land']],
  );
  const [, , last] = groupById(store.state, groupId).route;
  assert.deepEqual([last.type, last.padUnitId, last.x, last.altM], ['turningPoint', null, 30000, 60]);
  assert.deepEqual([wrong().severity, wrong().refs], ['blocking', [{ kind: 'group', id: groupId }]]);
});

test('a sentence speaks to the side of its flight, and changes sides with it', async () => {
  const { store, does } = await smallStore({ terrain }),
    before = textsOf(store.state);
  const uh1 = {
    side: 'blue',
    country: BLUE,
    type: 'UH-1H',
    count: 1,
    player: true,
    start: 'air',
    pos: at(60000, 0),
    route: [{ pos: at(0, 0) }],
  };
  const { groupId: flightId } = does('add_flight', uh1),
    { groupId: target } = does('add_group', { side: 'red', country: RED, pos: at(1000, 9000), units: [{ type: 'M-113' }] });
  const around = { kind: 'group', id: target };
  does('add_trigger', { recipe: 'flightLanded', values: { flightId, around, text: 'Aboard' } });
  does('add_trigger', { recipe: 'groupDestroyed', values: { target: around, text: 'Done', points: 10 } });
  does('add_trigger', { recipe: 'reinforceAtTime', values: { afterS: 600, spawnId: target, side: 'blue', text: 'They come' } });
  const sides = () => does('list_triggers', {}).sentences.map(({ values }) => values.side);
  assert.deepEqual(sides(), ['blue', 'blue', 'blue']);
  const result = does('change_side', { groupId: flightId, country: RED });
  assert.deepEqual([sides(), codes(result)], [['red', 'blue', 'blue'], ['SENTENCES_TURNED']]);
  assert.deepEqual(
    result.turned.map(({ sentenceId, side }) => [sentenceId, side]),
    [[1, 'red']],
  );
  // the one who destroys it is now the other side
  does('change_side', { groupId: target, country: BLUE });
  assert.deepEqual(sides(), ['red', 'red', 'blue']);
  undoesAll(store, before);
});

test('a group of the file that lacks its place stops nobody else: moves, sides, settings, padlocks', async () => {
  const { store, does } = await smallStore({ terrain });
  const ids = [0, 1, 2].map(
    (i) => does('add_group', { side: 'red', country: RED, pos: at(1000, 2000 + i * 900), units: [{ type: 'M-113' }] }).groupId,
  );
  const { root } = store.state.docs.mission,
    { path } = indexOf(root).groups.get(ids[2]);
  const broken = createStore(withRoot(store.state, 'mission', removeIn(root, [...path, 'x'])), { terrain, tables });
  const refs = ids.map((id) => ({ kind: 'group', id }));
  const moved = broken.run('move_objects', { refs, to: at(1000, 7000) });
  assert.deepEqual(
    [moved.ok, moved.moved, moved.left.map(({ id, code }) => [id, code])],
    [true, refs.slice(0, 2), [[ids[2], 'KEPT_AS_IS']]],
  );
  const changed = broken.run('change_sides', { changes: ids.map((groupId) => ({ groupId, country: BLUE })) });
  assert.equal(changed.ok, true, JSON.stringify(changed.error));
  assert.equal(changed.moved.length + changed.left.length, 3);
  assert.deepEqual(changed.moved, ids.slice(0, 2));
  const given = broken.run('copy_settings', { fromGroupId: ids[0], toGroupIds: ids.slice(1), sections: ['orders'] });
  assert.deepEqual([given.copied, given.skipped], [{ orders: [ids[1]] }, [{ groupId: ids[2], section: 'orders', code: 'KEPT_AS_IS' }]]);
  assert.equal(broken.run('lock_groups', { groupIds: ids, locked: true }).changed.length, 3);
});
