import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listOperations } from '../../../src/core/ops/registry.js';
import { groupById, groups } from '../../../src/core/views.js';
import { handMadeTerrain, missionFiles, smallStore } from './helpers.js';

const READS = {
  list_triggers: {},
  describe_mission: {},
  list_objects: { kind: 'group' },
  get_object: { ref: { kind: 'group', id: 3 } },
  find_references: { ref: { kind: 'group', id: 4 } },
  list_types: { category: 'vehicle' },
  list_airbases: {},
  list_stands: { airbaseId: 14, type: 'Mi-24P' },
  list_equipment: { type: 'Mi-24P', what: 'liveries', country: 'USSR' },
  check_mission: {},
};

test('a question changes nothing, and is answered in plain JSON', async () => {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() });
  const before = store.state;
  for (const { name } of listOperations().filter((op) => op.kind === 'read')) {
    const { state, ...answer } = does(name, READS[name]);
    assert.equal(state, before, name);
    assert.deepEqual(JSON.parse(JSON.stringify(answer)), answer, name);
  }
  assert.equal(store.canUndo, false);
});

test('describe_mission sums up, says what is kept, and warns of what comes from elsewhere', async () => {
  const mission = missionFiles()
    .mission.replace('["requiredModules"] = {}', '["requiredModules"] = { ["Some mod"] = "Some mod" }')
    .replace('"T-55"', '"T-1000"')
    .replace('["version"] = 23', '["version"] = 24');
  const { does } = await smallStore({ changes: { mission } });
  const { mission: summary, kept, warnings } = does('describe_mission', {});
  assert.deepEqual([summary.theatre, summary.title, summary.date, summary.units], ['Syria', 'Small', '1986-05-14', 16]);
  assert.deepEqual(summary.groups.red, { vehicle: 3, static: 2, helicopter: 1 });
  assert.deepEqual(
    summary.playerFlights.map((f) => [f.type, f.players]),
    [
      ['F-16C_50', 2],
      ['Mi-8MT', 1],
    ],
  );
  assert.ok(JSON.stringify(summary).length < 2000);
  assert.deepEqual(Object.fromEntries(kept.map((k) => [k.what, k.count])), { triggers: 2, scripts: 1, linkedZones: 1, linkedStatics: 1 });
  assert.deepEqual(
    warnings.map((w) => [w.code, Object.values(w.params)[0]]),
    [
      ['MODULES_REQUIRED', ['Some mod']],
      ['NEWER_VERSION', 24],
      ['TYPES_NOT_KNOWN', ['T-1000']],
    ],
  );
});

test('list_objects filters, sorts by distance, and gives a long list by parts', async () => {
  const { does } = await smallStore();
  const names = (input) => does('list_objects', { kind: 'group', ...input }).items.map((o) => o.name);
  assert.deepEqual(names({ side: 'red', category: 'vehicle' }), ['Convoy', 'Target', 'Reserve']);
  assert.deepEqual(names({ text: 'ammunition' }), ['Depot']);
  assert.deepEqual(names({ near: { x: -22100, y: 64000 }, radiusM: 5000 }), ['Reserve', 'Depot', 'Target']);
  const first = does('list_objects', { kind: 'group', limit: 5 }),
    second = does('list_objects', { kind: 'group', limit: 50, cursor: first.nextCursor });
  assert.deepEqual([first.items.length, first.total, second.items.length, second.nextCursor], [5, 12, 7, null]);
  assert.deepEqual(
    does('list_objects', { kind: 'trigger' }).items.map((t) => t.name),
    ['Reserve comes', 'Into the zone'],
  );
  assert.deepEqual(
    does('list_objects', { kind: 'file' }).items.map((f) => f.name),
    ['theatre', 'l10n/DEFAULT/script.lua'],
  );
});

test('get_object gives the parts it is asked for', async () => {
  const { does } = await smallStore();
  const { object } = does('get_object', { ref: { kind: 'group', name: 'Strike' }, parts: ['tasks', 'payload'] });
  assert.deepEqual(
    [object.units, object.route, object.tasks[0].params.tasks[0].id, object.payload[0].unitId],
    [undefined, undefined, 'AttackGroup', 131],
  );
  assert.equal(does('get_object', { ref: { kind: 'group', id: 3 }, parts: ['raw'] }).object.raw.groupId, 3);
  assert.equal(does('get_object', { ref: { kind: 'unit', id: 42 } }).object.groupId, 4);
  assert.equal(does('get_object', { ref: { kind: 'trigger', id: 1 } }).object.raw.predicate, 'triggerOnce');
});

test('find_references finds triggers, tasks, links, stocks and scripts, and not the numbers of a data link', async () => {
  const { does } = await smallStore();
  const by = (ref) => does('find_references', { ref }).references.map((r) => [r.by.kind, r.by.id, r.field, r.breaks]);
  assert.deepEqual(by({ kind: 'group', id: 4 }), [
    ['group', 13, 'AttackGroup.groupId', true],
    ['trigger', 1, 'c_group_dead.group', true],
    ['trigger', 1, 'c_unit_dead.unit', true],
    ['file', 'l10n/DEFAULT/script.lua', 'Target-1', false],
  ]);
  assert.deepEqual(by({ kind: 'unit', id: 101 }), [
    ['group', 9, 'linkUnit', true],
    ['zone', 3, 'linkUnit', true],
  ]);
  assert.deepEqual(by({ kind: 'group', id: 14 }), [['unit', 81, 'linkDynTempl', true]]);
  assert.deepEqual(by({ kind: 'zone', id: 1 }), [['trigger', 2, 'c_part_of_coalition_in_zone.zone', true]]);
  // group 3 is in a field that this predicate does not use; a line of script names it
  assert.deepEqual(by({ kind: 'group', id: 3 }), [['trigger', 2, 'Convoy', false]]);
});

test('list_types gives what a country has, in service that year when the years are known', async () => {
  const { store, does } = await smallStore();
  const types = (input) => does('list_types', { limit: 1000, ...input }).types.map((t) => t.type);
  const soviet = types({ category: 'vehicle', country: 'USSR' });
  assert.ok(soviet.includes('T-55') && !soviet.includes('M-1 Abrams'));
  assert.deepEqual(types({ category: 'vehicle', text: 'fan song' }), ['SNR_75V']);
  assert.ok(types({ category: 'static', family: 'fuel' }).includes('Tank'));
  assert.ok(types({ category: 'helicopter' }).includes('Mi-24P') && !types({ category: 'plane' }).includes('Mi-24P'));
  assert.ok(store.state);
});

test('without a terrain the airfields have a name and a side, and it is said that nothing else is known', async () => {
  const { does } = await smallStore();
  const { airbases, warnings, total } = does('list_airbases', { side: 'red' });
  assert.deepEqual([airbases, total, warnings[0].code], [[{ id: 14, name: 'Hama', side: 'red' }], 1, 'NO_TERRAIN_DATA']);
});

test('a view is the same object until its group changes', async () => {
  const { store, does } = await smallStore();
  const before = groups(store.state);
  assert.equal(groups(store.state), before);
  does('set_group', { groupId: 5, hiddenOnMap: true });
  const after = groups(store.state);
  assert.deepEqual(
    after.filter((g, i) => g !== before[i]).map((g) => g.id),
    [5],
  );
  assert.ok(Object.isFrozen(after[0]) && Object.isFrozen(after[0].units) && Object.isFrozen(after[0].units[0]));
  assert.equal(groupById(store.state, 999), undefined);
});
