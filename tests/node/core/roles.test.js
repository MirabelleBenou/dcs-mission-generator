/** One flight for each role of a mission where several go together, each at its own hour. ARCHITECTURE.md has the same calls. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, toJS } from '../../../src/core/lua.js';
import { ENTRIES } from '../../../src/core/entries.js';
import { check } from '../../../src/core/checks.js';
import { groupById, tasksAt } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { handMadeTerrain, smallStore, tables } from './helpers.js';

const at = (x, y) => ({ x, y });
const terrain = handMadeTerrain();
const H = 3600,
  MIN = 60;
const US = { side: 'blue', country: 'USA', player: false, start: 'parkingCold', airbaseId: 16 };
const HOME = { pos: at(0, 0), type: 'land', airbaseId: 16 };
const FLIES = { altM: 6000, speedKmh: 750 };
const table = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;
const entries = (state, id, index) => toJS(get(table(state, id), 'route', 'points', index + 1, ...ENTRIES));
const hours = (state, id) => groupById(state, id).route.map(({ etaS }) => Math.round(etaS));
const jobs = (state, id, index) => tasksAt(state, id, index).map(({ task }) => task);

/** A wide field, so that every flight has its stand, and a column of the other side. */
async function scene() {
  const wide = structuredClone({ ...terrain, ground: undefined, slopeDeg: undefined, roads: undefined });
  const stands = Array.from({ length: 12 }, (_, i) => ({ ...wide.airfields[0].stands[0], id: 40 + i, name: `W${i}`, x: 222000 + i * 60 }));
  wide.airfields[0].stands.push(...stands);
  const small = await smallStore({ terrain: { ...terrain, airfields: wide.airfields } });
  const units = [{ type: 'Kub 1S91 str' }, { type: 'Kub 2P25 ln', count: 2 }];
  const { groupId: samId } = small.does('add_group', { side: 'red', country: 'USSR', pos: at(60000, 0), units });
  return { ...small, samId };
}

test('cap: parked until its hour, on station from H-15, a racetrack until H+20 whatever happens, then home', async () => {
  const { store, does } = await scene();
  const station = [at(100000, -20000), at(100000, 20000)];
  const { groupId, role, warnings } = does('add_flight', {
    ...US,
    type: 'F-15C',
    count: 2,
    role: 'cap',
    startS: H - 45 * MIN,
    route: [{ pos: station[0], ...FLIES, etaS: H - 15 * MIN }, { pos: station[1], ...FLIES, etaS: H + 25 * MIN }, HOME],
  });
  const orbit = { pattern: 'raceTrack', altM: 6000, speedKmh: 750 };
  does('add_task', { groupId, index: 1, task: 'orbit', params: orbit, until: { atS: H + 20 * MIN } });
  assert.deepEqual([role, warnings], ['cap', []]);
  assert.equal(get(table(store.state, groupId), 'start_time'), H - 45 * MIN);
  assert.deepEqual(hours(store.state, groupId).slice(1, 3), [H - 15 * MIN, H + 25 * MIN]);
  const paces = groupById(store.state, groupId).route.slice(1).map(({ speedKmh }) => Math.round(speedKmh));
  assert.deepEqual(paces, [750, 750, 540], 'what it waits for is in no speed');
  const [held] = entries(store.state, groupId, 1);
  assert.deepEqual([held.id, held.params.stopCondition, held.params.task.id], ['ControlledTask', { time: H + 20 * MIN }, 'Orbit']);
  assert.equal(held.params.task.params.pattern, 'Race-Track');
  assert.ok(jobs(store.state, groupId, 0).includes('cap'), 'it engages what comes, by its role');
  assert.deepEqual(tasksAt(store.state, groupId, 1)[0].until, { atS: H + 20 * MIN });
  // something can come after: the orbit has an end
  does('add_task', { groupId, index: 1, task: 'switchWaypoint', params: { toIndex: 3 } });
});

test('attack: a fixed hour over the target, the task at the point before it; « cas » for units, « strike » for a place', async () => {
  const { store, does, refuses, samId } = await scene();
  const route = [{ pos: at(120000, 0), ...FLIES }, { pos: at(60000, 0), altM: 6000, etaS: H - 5 * MIN }, HOME];
  const phantoms = { ...US, type: 'F-4E-45MC', count: 2, startS: H - 40 * MIN, route };
  const { groupId, role } = does('add_flight', { ...phantoms, role: 'cas' });
  const { tasks } = does('add_task', { groupId, index: 1, task: 'attackGroup', params: { targetId: samId, weapon: 'ironBombs' } });
  assert.deepEqual([role, tasks.at(-1).task, hours(store.state, groupId)[2]], ['cas', 'attackGroup', H - 5 * MIN]);
  const { groupId: other } = does('add_flight', { ...phantoms, role: 'strike' });
  refuses('add_task', { groupId: other, index: 1, task: 'attackGroup', params: { targetId: samId } }, 'TASK_NOT_FOR_ROLE');
  does('add_task', { groupId: other, index: 1, task: 'bombPoint', params: { pos: at(60000, 0), weapon: 'ironBombs' } });
});

test('sead: it keeps the radars quiet from H-12 to H+10', async () => {
  const { store, does, samId } = await scene();
  const route = [{ pos: at(110000, 0), altM: 6000, etaS: H - 12 * MIN }, { pos: at(110000, 30000), ...FLIES }, HOME];
  const { groupId, role } = does('add_flight', { ...US, type: 'F-16C_50', count: 2, role: 'sead', startS: H - 40 * MIN, route });
  does('add_task', { groupId, index: 1, task: 'engageGroup', params: { targetId: samId, weapon: 'antiRadarMissiles' } });
  does('add_task', { groupId, index: 1, task: 'orbit', params: { pattern: 'raceTrack' }, until: { atS: H + 10 * MIN } });
  assert.equal(role, 'sead');
  assert.ok(jobs(store.state, groupId, 0).includes('sead'));
  assert.deepEqual(jobs(store.state, groupId, 1), ['engageGroup', 'orbit']);
});

test('escort: from the point where they meet to the one where the others leave the danger', async () => {
  const { store, does } = await scene();
  const route = [
    { pos: at(120000, 0), altM: 6000, etaS: H - 15 * MIN },
    { pos: at(60000, 0), ...FLIES },
    { pos: at(120000, 9000), ...FLIES },
    HOME,
  ];
  const { groupId: strikeId } = does('add_flight', { ...US, type: 'F-4E-45MC', count: 2, role: 'strike', startS: H - 45 * MIN, route });
  const meeting = [{ pos: at(121000, 0), altM: 6500, etaS: H - 15 * MIN }, HOME];
  const { groupId, role } = does('add_flight', { ...US, type: 'F-15C', count: 2, role: 'escort', startS: H - 45 * MIN, route: meeting });
  const { tasks } = does('add_task', {
    groupId,
    index: 1,
    task: 'escort',
    params: { targetId: strikeId, engageWithinKm: 60, untilIndex: 3 },
  });
  assert.equal(role, 'escort');
  const { lastWptIndex, lastWptIndexFlag, groupId: escorted } = entries(store.state, groupId, 1).at(-1).params;
  assert.deepEqual([lastWptIndex, lastWptIndexFlag, escorted], [4, true, strikeId]);
  assert.equal(tasks.at(-1).params.untilIndex, 3);
  const far = does('add_task', { groupId, index: 1, task: 'follow', params: { targetId: strikeId, untilIndex: 40 } });
  assert.equal(far.tasks.at(-1).params.untilIndex, 4, 'no further than the end of the route');
});

test('the players: their seats are open from the beginning, and the hour of the first point says when they leave', async () => {
  const { store, does } = await scene();
  const hinds = { side: 'red', country: 'USSR', type: 'Mi-24P', count: 2, player: true, start: 'parkingCold', airbaseId: 14 };
  const route = [
    { pos: at(20000, 60000), etaS: H - 12 * MIN },
    { pos: at(30000, 30000), etaS: H },
    { pos: at(0, 0), type: 'land', airbaseId: 14 },
  ];
  const { groupId, warnings } = does('add_flight', { ...hinds, role: 'strike', route });
  assert.deepEqual([warnings, hours(store.state, groupId).slice(0, 3)], [[], [0, H - 12 * MIN, H]]);
  assert.equal(get(table(store.state, groupId), 'start_time'), 0);
  const blocking = check(store.state, { terrain, tables }).filter(
    ({ severity, ok, refs }) => severity === 'blocking' && !ok && refs?.some(({ id }) => id === groupId),
  );
  assert.deepEqual(blocking, []);
});
