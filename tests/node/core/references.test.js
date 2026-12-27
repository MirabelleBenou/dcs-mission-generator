import assert from 'node:assert/strict';
import { test } from 'node:test';
import { citationsInRule } from '../../../src/core/citations.js';
import { fromJS, get, setIn, toJS } from '../../../src/core/lua.js';
import { check } from '../../../src/core/checks.js';
import { withRoot } from '../../../src/core/state.js';
import { smallStore, tables } from './helpers.js';

const group = (id) => ({ kind: 'group', id });
const TENT = { side: 'red', country: 'USSR', type: 'FARP Tent', pos: { x: 1000, y: 0 } };
const TANK = { side: 'red', country: 'USSR', pos: { x: 3000, y: 0 }, units: [{ type: 'T-55' }] };

/** The small mission with one more static, and a trigger of the file with this condition or this action about it. */
async function withRule(part, itemOf) {
  const scene = await smallStore(),
    { groupId, unitId } = scene.does('add_static', TENT);
  const { root } = scene.store.state.docs.mission,
    rule = { predicate: 'triggerOnce', comment: 'x', rules: [], actions: [], [part]: [itemOf({ groupId, unitId })] };
  scene.store.replace(withRoot(scene.store.state, 'mission', setIn(root, ['trigrules', 9], rule)), 'x');
  return { ...scene, groupId, unitId };
}

const NAMES_IT = [
  ['rules', 'c_unit_in_zone_unit', 'zoneunit', 'unitId'],
  ['rules', 'c_unit_out_zone_unit', 'zoneunit', 'unitId'],
  ['rules', 'c_cargo_unhooked_in_zone', 'cargo', 'unitId'],
  ['rules', 'c_coalition_has_helipad', 'helipadlist', 'unitId'],
  ['actions', 'a_activate_static', 'group', 'groupId'],
  ['actions', 'a_play_argument', 'object', 'groupId'],
  ['actions', 'a_set_altitude', 'object', 'groupId'],
  ['actions', 'a_set_ATC_silent_mode', 'object', 'unitId'],
];

for (const [part, predicate, field, id] of NAMES_IT) {
  test(`${predicate} names what its ${field} says: it cannot go away unseen, nor give its id to another`, async () => {
    const { does, refuses, ...ids } = await withRule(part, (made) => ({ predicate, [field]: made[id] }));
    const { references } = refuses('delete_objects', { refs: [group(ids.groupId)] }, 'STILL_REFERENCED');
    assert.deepEqual(
      references.map((r) => [r.by.kind, r.field]),
      [['trigger', `${predicate}.${field}`]],
    );
    assert.equal(does('delete_objects', { refs: [group(ids.groupId)], evenIfReferenced: true }).broken.length, 1);
    assert.notEqual(does('add_static', TENT)[id], ids[id]);
  });
}

test('every field that the catalog of the triggers calls a group, a unit, a load or a zone is in the table', () => {
  const kinds = { group: 'group', unit: 'unit', cargo: 'unit', zone: 'zone', task: 'group' };
  for (const [predicate, { args }] of Object.entries(tables.triggerCatalog.predicates)) {
    for (const { field, type } of args.filter((a) => kinds[a.type])) {
      const item = fromJS({ predicate, [field]: type === 'task' ? { 1: 7, 2: 1 } : 7 });
      assert.deepEqual(
        citationsInRule(item).map((c) => [c.kind, c.id, c.field]),
        [[kinds[type], 7, `${predicate}.${field}`]],
        predicate,
      );
    }
  }
});

test('whoever names a thing is given by name, with the way it names it', async () => {
  const { store, does, refuses } = await smallStore();
  const said = (ref) =>
    does('find_references', { ref }).references.map(({ by, as, what, index }) => [
      as,
      by.kind,
      by.name,
      ...(as === 'task' ? [what, index] : []),
    ]);
  assert.deepEqual(said(group(4)), [
    ['task', 'group', 'Strike', 'AttackGroup', 0],
    ['trigger', 'trigger', 'Reserve comes'],
    ['trigger', 'trigger', 'Reserve comes'],
    ['script', 'file', 'script.lua'],
  ]);
  assert.deepEqual(said({ kind: 'zone', id: 1 }), [['trigger', 'trigger', 'Into the zone']]);
  assert.deepEqual(said(group(10)), [
    ['link', 'group', 'Deck truck'],
    ['link', 'zone', 'Escort'],
  ]);
  assert.deepEqual(said(group(14)), [['stock', 'unit', 'Pad']]);
  does('set_objective', { groupId: 5 });
  assert.deepEqual(said(group(5)).at(1), ['trigger', 'trigger', 'Reserve comes']);
  assert.ok(said(group(5)).some(([as]) => as === 'objective'));
  const goal = { comment: 'Hold the pass', rules: [{ predicate: 'c_group_dead', group: 3 }], score: 100 };
  store.replace(withRoot(store.state, 'mission', setIn(store.state.docs.mission.root, ['goals', 1], goal)), 'x');
  assert.ok(said(group(3)).some((r) => r.join() === 'goal,goal,Hold the pass'));
  // the refusal says the same, and so does the check once the thing is gone
  const { references } = refuses('delete_objects', { refs: [group(4)] }, 'STILL_REFERENCED');
  assert.deepEqual([...new Set(references.map(({ by }) => by.name))], ['Strike', 'Reserve comes', 'script.lua']);
  does('delete_objects', { refs: [group(3)], evenIfReferenced: true });
  const [gone] = check(store.state, { terrain: null, tables }).find(({ code }) => code === 'NAMED_BUT_GONE').params.found;
  assert.deepEqual([gone.why, gone.name], ['named', 'Hold the pass']);
});

test('an id that a field we do not know still says is not given to another thing', async () => {
  const { does, groupId, unitId } = await withRule('actions', (made) => ({
    predicate: 'a_new_thing',
    whom: made.groupId,
    what: made.unitId,
  }));
  does('delete_objects', { refs: [group(groupId)] });
  const next = does('add_group', { ...TANK, units: [{ type: 'T-55', count: 3 }] });
  assert.notEqual(next.groupId, groupId);
  assert.ok(!next.unitIds.includes(unitId));
  assert.deepEqual(
    next.unitIds.map((id) => id - next.unitIds[0]),
    [0, 1, 2],
  );
});

test('an id that nothing says any more is given again', async () => {
  const { does } = await smallStore();
  const { groupId } = does('add_static', TENT);
  does('delete_objects', { refs: [group(groupId)] });
  assert.equal(does('add_static', TENT).groupId, groupId);
});

test('a depot that supplies an airfield is named by it, and leaves its list when it goes away', async () => {
  const { store, does, refuses } = await smallStore();
  const [first, second] = [0, 1].map(() => does('add_static', { ...TENT, type: 'Warehouse' }));
  const suppliers = [first, second].map(({ unitId }) => ({ Id: unitId, type: 'warehouses' })).concat({ Id: 14, type: 'airports' }),
    path = ['airports', 16, 'suppliers'];
  store.replace(withRoot(store.state, 'warehouses', setIn(store.state.docs.warehouses.root, path, suppliers)), 'x');
  const [reference] = refuses('delete_objects', { refs: [group(first.groupId)] }, 'STILL_REFERENCED').references;
  assert.deepEqual([reference.by.kind, reference.by.id, reference.field], ['airbase', 16, 'suppliers']);
  does('delete_objects', { refs: [group(first.groupId)], evenIfReferenced: true });
  assert.deepEqual(toJS(get(store.state.docs.warehouses.root, ...path)), suppliers.slice(1));
});

test('a stock that names a depot that is gone is found by the checks', async () => {
  const { store, does } = await smallStore();
  const { unitId } = does('add_static', { ...TENT, type: 'Warehouse' }),
    path = ['airports', 16, 'suppliers'],
    gone = [{ Id: unitId + 1, type: 'warehouses' }];
  const [found] = check(withRoot(store.state, 'warehouses', setIn(store.state.docs.warehouses.root, path, gone)), { terrain: null, tables })
    .filter((c) => c.code === 'NAMED_BUT_GONE')
    .flatMap((c) => c.params.found);
  assert.deepEqual([found.kind, found.id, found.field, found.by.kind], ['unit', unitId + 1, 'suppliers', 'airbase']);
});
