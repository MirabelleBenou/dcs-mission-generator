/** A padlock holds a group whatever the operation, and nothing opens it but the one who does it on purpose. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { groupById } from '../../../src/core/views.js';
import { handMadeTerrain, smallStore, tables, textsOf } from './helpers.js';

const at = (x, y) => ({ x, y });
const ref = (id) => ({ kind: 'group', id });
const terrain = handMadeTerrain();
const TANKS = { side: 'red', country: 'USSR', pos: at(1000, 2000), units: [{ type: 'T-55', count: 3 }] };
const DRAWN = { ...TANKS, meta: { source: 'generated', role: 'close', site: 's1', slot: 'close' } };

/** Tanks of a draw, changed by hand, then locked; a flight on its stand, locked too. */
async function scene() {
  const small = await smallStore({ terrain }),
    { does } = small;
  const { groupId: tanks } = does('add_group', DRAWN);
  does('set_group', { groupId: tanks, orders: { roe: 4 } });
  const { groupId: flight } = does('add_flight', {
    side: 'red',
    country: 'USSR',
    type: 'Mi-24P',
    count: 2,
    player: true,
    start: 'parkingCold',
    airbaseId: 14,
    route: [{ pos: at(10000, 2000) }],
  });
  does('lock_groups', { groupIds: [tanks, flight], locked: true });
  const last = groupById(small.store.state, tanks).units.at(-1).id;
  return { ...small, tanks, flight, last };
}

test('what is locked is locked by every way: placed, turned, laid out, started or led elsewhere, added to, taken from', async () => {
  const { store, refuses, tanks, flight, last } = await scene();
  const { name } = groupById(store.state, tanks);
  assert.deepEqual(refuses('move_objects', { refs: [ref(tanks)], to: at(3000, 2000) }, 'LOCKED'), { kind: 'group', id: tanks, name });
  const ways = [
    ['move_objects', { refs: [{ kind: 'unit', id: last }], to: at(1200, 2100) }],
    ['rotate_objects', { refs: [ref(tanks)], byDeg: 90 }],
    ['arrange_units', { groupId: tanks, layout: 'line', spacingM: 60 }],
    ['add_waypoint', { groupId: tanks, point: { pos: at(3000, 9000) } }],
    ['add_unit', { groupId: tanks }],
    ['delete_objects', { refs: [{ kind: 'unit', id: last }] }],
    ['delete_objects', { refs: [ref(tanks)], evenIfReferenced: true }],
    ['set_start', { groupId: flight, start: 'air', pos: at(-5000, 5000) }],
    ['set_route', { groupId: flight, points: [{ pos: at(0, 0) }] }],
    ['move_waypoint', { groupId: flight, index: 1, to: at(0, 0) }],
    ['delete_waypoint', { groupId: flight, index: 1 }],
  ];
  for (const [op, input] of ways) refuses(op, input, 'LOCKED');
  const error = refuses('apply_batch', { label: 'x', operations: [{ op: ways[0][0], input: ways[0][1] }] }, 'OPERATION_FAILED');
  assert.equal(error.code, 'LOCKED');
});

test('its settings can change, its copy is free, and once it is unlocked it goes', async () => {
  const { store, does, tanks, flight } = await scene();
  does('set_group', { groupId: tanks, name: 'Guards', orders: { alarm: 2 } });
  does('set_start', { groupId: flight, start: 'parkingHot' });
  does('set_waypoint', { groupId: flight, index: 1, speedKmh: 150, name: 'Ford' });
  const [copy] = does('duplicate_objects', { refs: [ref(tanks)], to: at(5000, 2000) }).created;
  does('move_objects', { refs: [copy], to: at(6000, 2000) });
  does('lock_groups', { groupIds: [tanks], locked: false });
  does('move_objects', { refs: [ref(tanks)], to: at(3000, 2000) });
  assert.equal(groupById(store.state, tanks).x, 3000);
});

test('a group goes back as it came with its padlock on, but not to another place', async () => {
  const { store, does, refuses, tanks } = await scene();
  does('restore_group', { groupId: tanks });
  const { meta, orders } = groupById(store.state, tanks);
  assert.deepEqual([orders.roe ?? 2, meta.locked, meta.touched, meta.site], [2, true, undefined, 's1']);
  does('lock_groups', { groupIds: [tanks], locked: false });
  does('move_objects', { refs: [ref(tanks)], to: at(3000, 2000) });
  does('lock_groups', { groupIds: [tanks], locked: true });
  refuses('restore_group', { groupId: tanks }, 'LOCKED');
  // the padlock is that of now, not that of the time when it was changed
  does('lock_groups', { groupIds: [tanks], locked: false });
  does('restore_group', { groupId: tanks });
  assert.deepEqual([groupById(store.state, tanks).x, Boolean(groupById(store.state, tanks).meta.locked)], [1000, false]);
});

test('a padlock on one group of a site holds the whole site', async () => {
  const { does, refuses } = await smallStore({ terrain });
  const parts = [at(-20000, 0), at(-20000, 300)].map((pos) => ({ category: 'vehicle', units: [{ type: 'T-55', pos }] }));
  const site = { templateId: 'east-sa8', level: 'normal', side: 'red', country: 'USSR', threatPoints: 3, groups: parts };
  const { groupIds } = does('place_template', site);
  does('lock_groups', { groupIds: [groupIds[1]], locked: true });
  assert.equal(refuses('move_objects', { refs: [ref(groupIds[0])], to: at(-21000, 0) }, 'LOCKED').id, groupIds[0]);
});

test('a pad does not go away from under the end of a route that is locked', async () => {
  const { store, does, refuses } = await smallStore({ terrain });
  const { groupId: pad, unitId: padId } = does('add_farp', {
    side: 'red',
    country: 'USSR',
    pos: at(1000, 60000),
    kind: 'singlePad',
    services: false,
  });
  const route = [{ pos: at(0, 0), type: 'land', padId }],
    hip = { side: 'red', country: 'USSR', type: 'Mi-8MT', count: 1, player: true, start: 'parkingCold', airbaseId: 14 };
  const { groupId } = does('add_flight', { ...hip, route });
  does('lock_groups', { groupIds: [groupId], locked: true });
  assert.equal(refuses('move_objects', { refs: [ref(pad)], to: at(2000, 60000) }, 'LOCKED').id, groupId);
  assert.equal(groupById(store.state, pad).x, 1000);
});

test('a group of the file that is only locked is not judged more than before, and unlocking it leaves no note', async () => {
  const { store, does } = await smallStore({ terrain });
  const judged = () => check(store.state, { terrain, tables }).map(({ code, state, why }) => [code, state, why]),
    before = [judged(), store.state.meta.groups, textsOf(store.state)];
  does('lock_groups', { groupIds: [3, 4, 11, 12], locked: true });
  assert.deepEqual(judged(), before[0]);
  does('lock_groups', { groupIds: [3, 4, 11, 12], locked: false });
  assert.deepEqual([judged(), store.state.meta.groups, textsOf(store.state)], before);
});
