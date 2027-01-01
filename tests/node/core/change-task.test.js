/** A task that changes: what is given is written as add_task would, and all the rest that the file holds stays, known to us or not. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromJS, get, list, setIn, toJS } from '../../../src/core/lua.js';
import { saveGroup } from '../../../src/core/edit.js';
import { ENTRIES, entriesOf } from '../../../src/core/entries.js';
import { JOB_NAMES } from '../../../src/core/jobs.js';
import { taskParams } from '../../../src/core/ops/jobs.js';
import { createStore } from '../../../src/core/store.js';
import { tasksAt } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { ON_FOOT, handMadeTerrain, smallStore, tables, textsOf } from './helpers.js';

const at = (x, y) => ({ x, y });
const FIRST = { groupId: 13, index: 0, taskIndex: 0 };
const pointOf = (state, id, index) => get(indexOf(state.docs.mission.root).groups.get(id).table, 'route', 'points', index + 1);
const entryOf = (state, { groupId, index, taskIndex }) => toJS(entriesOf(pointOf(state, groupId, index))[taskIndex]);

/** The small mission whose A-10C is told first what a file of DCS could tell it. */
async function told(entry) {
  const { store } = await smallStore({ terrain: handMadeTerrain() }),
    placement = indexOf(store.state.docs.mission.root).groups.get(13);
  const table = setIn(placement.table, ['route', 'points', 1, ...ENTRIES, 1], fromJS({ number: 1, auto: false, enabled: true, ...entry }));
  const from = createStore(saveGroup(store.state, placement, table), { terrain: handMadeTerrain(), tables });
  const does = (op, input) => {
    const result = from.run(op, input, 'op');
    assert.ok(result.ok, JSON.stringify(result.error));
    return result;
  };
  return { store: from, does, before: entryOf(from.state, FIRST) };
}

const ATTACK = {
  id: 'AttackGroup',
  enabled: false,
  name: 'The tanks first',
  params: {
    groupId: 4,
    weaponType: 14,
    expend: 'All',
    attackQtyLimit: true,
    attackQty: 2,
    groupAttack: false,
    altitudeEnabled: false,
    altitude: 2000,
    directionEnabled: false,
    direction: 0,
    fromAnotherVersion: { kept: true },
  },
};

test('an attack whose height changes keeps its name, its passes, what it drops, and stays off', async () => {
  const { store, does, before } = await told(ATTACK);
  does('change_task', { ...FIRST, params: { altM: 5000 } });
  const { params, ...entry } = entryOf(store.state, FIRST),
    { params: had, ...same } = before;
  assert.deepEqual(entry, same);
  assert.deepEqual(params, { ...had, altitudeEnabled: true, altitude: 5000, altitudeEdited: true });
  does('change_task', { ...FIRST, params: { targetId: 3 } });
  assert.deepEqual(entryOf(store.state, FIRST).params, { ...params, groupId: 3 });
});

test('a change that gives what is there already changes nothing, not even a byte', async () => {
  const { store, does } = await told(ATTACK),
    texts = textsOf(store.state);
  const same = { params: { weapon: 'guidedBombs' }, name: 'The tanks first', enabled: false, until: {}, when: { flag: null } };
  does('change_task', { ...FIRST, ...same });
  assert.deepEqual(textsOf(store.state), texts);
  assert.equal(store.canUndo, false);
});

test('a condition that we do not know stays beside the one that changes, and a task without any is bare again', async () => {
  const { store, does } = await told({
    id: 'ControlledTask',
    params: { task: { id: 'AttackGroup', params: ATTACK.params }, stopCondition: { duration: 60, lastWaypoint: 2 } },
  });
  does('change_task', { ...FIRST, until: { durationS: null, atS: 900 }, when: { chancePct: 50 } });
  const { task, stopCondition, condition } = entryOf(store.state, FIRST).params;
  assert.deepEqual([stopCondition, condition], [{ time: 900, lastWaypoint: 2 }, { probability: 50 }]);
  assert.deepEqual(task.params, ATTACK.params);
  const bare = await told(ATTACK);
  bare.does('change_task', { ...FIRST, until: { flag: '7' } });
  assert.equal(entryOf(bare.store.state, FIRST).id, 'ControlledTask');
  assert.deepEqual([entryOf(bare.store.state, FIRST).name, entryOf(bare.store.state, FIRST).enabled], ['The tanks first', false]);
  bare.does('change_task', { ...FIRST, until: { flag: null } });
  assert.deepEqual(entryOf(bare.store.state, FIRST), bare.before);
});

test('a task goes to another point as it is; only the number of its own point follows', async () => {
  const { store, does, before } = await told(ATTACK),
    { taskIndex } = does('change_task', { ...FIRST, toIndex: 1 });
  assert.deepEqual(entryOf(store.state, { groupId: 13, index: 1, taskIndex }), { ...before, number: taskIndex + 1 });
  assert.equal(tasksAt(store.state, 13, 0).length, 1);
  const action = { id: 'SwitchWaypoint', params: { goToWaypointIndex: 3, fromWaypointIndex: 1 } },
    jump = await told({ id: 'WrappedAction', params: { action } });
  jump.does('add_waypoint', { groupId: 13, point: { pos: at(5000, 5000) } });
  const second = { groupId: 13, index: 1, taskIndex: jump.does('change_task', { ...FIRST, toIndex: 1 }).taskIndex };
  assert.deepEqual(entryOf(jump.store.state, second).params.action.params, { goToWaypointIndex: 3, fromWaypointIndex: 2 });
});

test('what DCS had put by itself is that of the user once it is changed', async () => {
  const { store, does } = await told({ id: 'AttackGroup', auto: true, params: ATTACK.params });
  does('change_task', { ...FIRST, params: { groupAttack: true } });
  assert.equal(entryOf(store.state, FIRST).auto, false);
});

test('a forward controller keeps its name on the radio when its laser code changes', async () => {
  const fac = { designation: 'Auto', datalink: false, number: 3, callname: 7, frequency: 133000000, modulation: 0 };
  const { store, does } = await told({ id: 'FAC', params: fac });
  does('change_task', { ...FIRST, params: { laserCode: 1511 } });
  assert.deepEqual(entryOf(store.state, FIRST).params, { ...fac, designation: 'Laser', laserCode: 1511 });
  does('change_task', { ...FIRST, params: { laserCode: null } });
  assert.deepEqual(entryOf(store.state, FIRST).params, fac);
});

const AIM = { weapon: 'guidedBombs', fromDeg: 90, altM: 5000, groupAttack: true };
const RADIO = { laserCode: 1511, mhz: 30.5, modulation: 'FM' };
/** By task: who, for what, what it needs, and another value for each of its params. */
const CHANGES = {
  attackGroup: [13, 'CAS', { targetId: 4 }, { targetId: 14, ...AIM }],
  attackUnit: [13, 'CAS', { unitId: 41 }, { unitId: 141, ...AIM }],
  attackScenery: [13, 'Ground Attack', { pos: at(1, 2) }, { pos: at(3, 4), ...AIM }],
  bombPoint: [13, 'Ground Attack', { pos: at(1, 2) }, { pos: at(3, 4), ...AIM }],
  bombRunway: [13, 'Runway Attack', { airbaseId: 14 }, { airbaseId: 44, ...AIM, groupAttack: false }],
  orbit: [13, 'CAS', { pattern: 'circle' }, { pattern: 'raceTrack', altM: 7000, speedKmh: 720 }],
  escort: [11, 'Escort', { targetId: 12 }, { targetId: 13, engageWithinKm: 20, targets: ['air'], offsetM: [-9, 1, 5], untilIndex: 1 }],
  follow: [13, 'CAS', { targetId: 11 }, { targetId: 12, offsetM: [-9, 1, 5], untilIndex: 1 }],
  land: [14, 'CAS', { pos: at(1, 2) }, { pos: at(3, 4), durationS: 60 }],
  refuel: [13, 'CAS', {}, {}],
  pickUp: [14, 'Transport', { groupIds: [5] }, { groupIds: [5, 3], pos: at(3, 4), durationS: 60 }],
  dropOff: [14, 'Transport', { groupIds: [5] }, { groupIds: [5, 3], pos: at(3, 4) }],
  waitForTransport: [5, null, {}, { pos: at(3, 4), radiusM: 300, carrier: 'Mi-8MT' }],
  fireAtPoint: [4, null, { pos: at(1, 2) }, { pos: at(3, 4), radiusM: 50, rounds: 12 }],
  hold: [4, null, {}, {}],
  engageGroup: [13, 'CAS', { targetId: 4 }, { targetId: 14, weapon: 'guidedBombs', priority: 3 }],
  engageInZone: [
    13,
    'CAS',
    { pos: at(1, 2), radiusM: 9000, targets: ['air'] },
    { pos: at(3, 4), radiusM: 8000, targets: ['ships'], priority: 3 },
  ],
  engageTargets: [13, 'CAS', { targets: ['air'] }, { targets: ['ships'], maxDistanceKm: 40, priority: 3 }],
  fac: [13, 'AFAC', {}, RADIO],
  designate: [13, 'AFAC', { targetId: 4 }, { targetId: 5, ...RADIO }],
  setFrequency: [13, 'CAS', { mhz: 251.5, modulation: 'AM' }, { mhz: 252, modulation: 'FM' }],
  tacan: [12, 'Refueling', { channel: 4, band: 'Y' }, { channel: 80, band: 'X', callsign: 'TEX' }],
  icls: [10, null, { channel: 1 }, { channel: 11, callsign: 'STN' }],
  link4: [10, null, { mhz: 336 }, { mhz: 331 }],
  acls: [10, null, {}, {}],
  switchWaypoint: [13, 'CAS', { toIndex: 1 }, { toIndex: 2 }],
  runScript: [13, 'CAS', { lua: 'x = 1' }, { lua: 'x = 2' }],
};

test('each param that changes, or is left out, gives what add_task gives with it, or without', async () => {
  for (const [job, [groupId, role, needed, others]] of Object.entries(CHANGES)) {
    const { store, does } = await smallStore(),
      point = { groupId, index: 0 };
    if (needed.groupIds || job === 'waitForTransport') for (const step of ON_FOOT) does(...step);
    if (needed.groupIds) for (const id of [3, 5]) does('add_task', { groupId: id, index: 0, task: 'waitForTransport' });
    does('add_waypoint', { groupId: 13, point: { pos: at(5000, 5000) } });
    if (role) does('set_task', { groupId, task: role });
    const make = (params) => {
      does('remove_task', point);
      const { taskIndex } = does('add_task', { ...point, task: job, params });
      return entryOf(store.state, { ...point, taskIndex }).params;
    };
    const change = (params) => {
      const taskIndex = tasksAt(store.state, groupId, 0).length - 1;
      does('change_task', { ...point, taskIndex, params });
      return entryOf(store.state, { ...point, taskIndex }).params;
    };
    const { properties, required } = taskParams()[job];
    assert.deepEqual(Object.keys(others).sort(), Object.keys(properties).sort(), job);
    for (const [name, value] of Object.entries(others)) {
      const [bare, other] = [make(needed), make({ ...needed, [name]: value })];
      make(needed);
      assert.deepEqual(change({ [name]: value }), other, `${job}, ${name}`);
      if (!required.includes(name)) assert.deepEqual(change({ [name]: null }), bare, `${job}, without ${name}`);
    }
  }
  const once = ['cap', 'sweep', 'cas', 'sead', 'antiShip', 'tanker', 'awacs'];
  assert.deepEqual([...Object.keys(CHANGES), ...once].sort(), [...JOB_NAMES].sort(), 'those have no param');
});
