import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list, toJS } from '../../../src/core/lua.js';
import { groupById, groups, zones } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { handMadeTerrain, smallStore } from './helpers.js';

const group = (id) => ({ kind: 'group', id });
const tableOf = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;
const stockOf = (state, unitId) => get(state.docs.warehouses.root, 'warehouses', unitId);

// ---------------------------------------------------------------- statics and templates

test('a static says its shape, and a depot or a pad has its stock', async () => {
  const { store, does } = await smallStore();
  const { groupId, unitId } = does('add_static', {
    side: 'blue',
    country: 'USA',
    type: 'Warehouse',
    pos: { x: 5, y: 6 },
    headingDeg: 90,
    name: 'Stores',
  });
  const unit = toJS(get(tableOf(store.state, groupId), 'units', 1));
  assert.deepEqual([unit.type, unit.category, unit.shape_name, unit.rate, unit.name], ['Warehouse', 'Warehouses', 'sklad', 100, 'Stores']);
  assert.equal(get(tableOf(store.state, groupId), 'heading'), Math.PI / 2);
  assert.equal(get(stockOf(store.state, unitId), 'coalition'), 'blue');
  const pad = does('add_static', { side: 'red', country: 'USSR', type: 'Invisible FARP', pos: { x: 500, y: 6 } });
  assert.equal(get(tableOf(store.state, pad.groupId), 'units', 1, 'heliport_frequency'), '127.5');
  assert.equal(get(stockOf(store.state, pad.unitId), 'coalition'), 'red');
  const house = does('add_static', { side: 'red', country: 'USSR', type: 'Military staff', pos: { x: 900, y: 6 } });
  assert.equal(stockOf(store.state, house.unitId), undefined);
});

test('a template puts its groups with what they cost, one group for each static', async () => {
  const { store, does } = await smallStore();
  const at = (x, y) => ({ x, y }),
    input = {
      templateId: 'east-sa6',
      level: 'hard',
      side: 'red',
      country: 'Syria',
      threatPoints: 7,
      meta: { source: 'generated', role: 'airDefence' },
      groups: [
        {
          category: 'vehicle',
          name: 'Site',
          units: [
            { type: 'Kub 1S91 str', pos: at(0, 0), headingDeg: 200 },
            { type: 'Kub 2P25 ln', pos: at(80, 0), skill: 'High' },
          ],
          orders: { alarm: 2 },
        },
        { category: 'vehicle', country: 'CJTF Red', units: [{ type: 'Ural-375', pos: at(-90, 0) }] },
        {
          category: 'static',
          units: [
            { type: 'FARP Tent', pos: at(-50, 0) },
            { type: 'Container brown', pos: at(-50, 30), headingDeg: 45 },
          ],
        },
      ],
    };
  const { groupIds, unitIds, threatPoints } = does('place_template', input),
    views = groupIds.map((id) => groupById(store.state, id));
  assert.deepEqual([groupIds.length, unitIds.length, threatPoints], [4, 5, 7]);
  assert.deepEqual(
    views.map((v) => v.category),
    ['vehicle', 'vehicle', 'static', 'static'],
  );
  assert.deepEqual(
    views.map((v) => v.country),
    ['Syria', 'CJTF Red', 'Syria', 'Syria'],
  );
  assert.equal(
    views.reduce((sum, v) => sum + v.meta.threatPoints, 0),
    7,
  );
  assert.ok(views.every((v) => v.meta.template === 'east-sa6' && v.meta.source === 'generated' && v.meta.level === 'hard'));
  assert.deepEqual([views[0].units[0].headingDeg, views[0].orders.alarm], [200, 2]);
  store.undo();
  assert.equal(groupById(store.state, groupIds[0]), undefined);
});

// ---------------------------------------------------------------- copies

test('a copy has its own ids, names and callsigns, and what it names is the copy when that was copied too', async () => {
  const { store, does } = await smallStore();
  const { created } = does('duplicate_objects', { refs: [group(13), group(4)], to: { x: 50000, y: 1000 } });
  const [strike, target] = created.map(({ id }) => groupById(store.state, id)),
    ids = groups(store.state).flatMap((g) => [g.id]);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([strike.name, target.name, target.units[0].name], ['Strike-1', 'Target-1', 'Target-1-1']);
  assert.deepEqual([strike.x, strike.y, target.x, target.y], [50000, 1000, -10000, 61000]);
  assert.deepEqual([strike.route[1].x, strike.route[1].y], [10000, 31000]);
  assert.equal(strike.units[0].callsign, 'Enfield21');
  const [attack, unit51] = list(get(tableOf(store.state, strike.id), 'route', 'points', 1, 'task', 'params', 'tasks'));
  assert.equal(get(attack, 'params', 'groupId'), target.id);
  assert.equal(get(unit51, 'params', 'unitId'), 51, 'what was not copied is still named');
  assert.deepEqual(strike.meta, { source: 'placed', role: 'placed' });
});

test('copies in a row stand apart, a depot with its stock and a zone with its corners', async () => {
  const { store, does } = await smallStore();
  const { created } = does('duplicate_objects', { refs: [group(6), { kind: 'zone', id: 2 }], to: { x: 0, y: 0 }, count: 3, offsetM: 200 });
  const depots = created.filter((r) => r.kind === 'group').map(({ id }) => groupById(store.state, id));
  assert.deepEqual(
    depots.map((d) => [d.x, d.y]),
    [
      [0, 0],
      [0, 200],
      [0, 400],
    ],
  );
  assert.ok(depots.every((d) => stockOf(store.state, d.units[0].id)));
  const copies = created.filter((r) => r.kind === 'zone').map(({ id }) => zones(store.state).find((z) => z.id === id));
  assert.deepEqual(
    copies.map((z) => z.name),
    ['Bridge-1', 'Bridge-2', 'Bridge-3'],
  );
  assert.deepEqual(copies[1].corners[0], { x: 24000 - 15050, y: 54990 - 62000 + 200 });
});

test('the copy of a parked flight goes on other stands, and a model of dynamic spawn stays the only one', async () => {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() });
  const [{ id }] = does('duplicate_objects', { refs: [group(11)], to: { x: 0, y: 0 } }).created,
    view = groupById(store.state, id);
  assert.deepEqual(
    view.units.map((u) => u.stand),
    ['12', '15'],
  );
  assert.deepEqual(
    view.units.map((u) => u.callsign),
    ['Enfield21', 'Enfield22'],
  );
  const members = list(get(tableOf(store.state, id), 'units', 1, 'datalinks', 'Link16', 'network', 'teamMembers')).map((m) =>
    get(m, 'missionUnitId'),
  );
  assert.deepEqual(
    members,
    view.units.map((u) => u.id),
    'the data link names the copies',
  );
});

// ---------------------------------------------------------------- country and side

test('a group that changes country goes to its side, with its stock and callsigns of the right form', async () => {
  const { store, does } = await smallStore();
  assert.equal(does('change_side', { groupId: 6, country: 'USA' }).side, 'blue');
  assert.deepEqual([groupById(store.state, 6).side, get(stockOf(store.state, 61), 'coalition')], ['blue', 'blue']);
  const { warnings } = does('change_side', { groupId: 14, country: 'USA' });
  assert.deepEqual(
    warnings.map((w) => w.code),
    ['PAD_NOT_FRIENDLY', 'CALLSIGNS_CHANGED'],
  );
  assert.equal(groupById(store.state, 14).units[0].callsign, 'Enfield21');
  assert.deepEqual(does('change_side', { groupId: 13, country: 'UK' }).warnings, []);
  assert.equal(groupById(store.state, 13).units[0].callsign, 'Springfield11');
  const base = does('change_side', { groupId: 11, country: 'CJTF Red' }).warnings.find((w) => w.code === 'AIRBASE_NOT_FRIENDLY');
  assert.equal(base.params.side, 'blue');
  assert.equal(does('change_side', { groupId: 3, country: 'USSR' }).changed.length, 0);
});

// ---------------------------------------------------------------- settings

test('set_group changes what it is given and nothing else, and says when a script knew the name', async () => {
  const { store, does } = await smallStore();
  const { group: view, warnings } = does('set_group', {
    groupId: 5,
    name: 'Second line',
    hiddenOnMap: true,
    visibleBefore: true,
    lateActivation: false,
    spawnChancePct: 40,
  });
  assert.deepEqual([view.name, view.hidden, view.lateActivation], ['Second line', true, false]);
  assert.deepEqual([get(tableOf(store.state, 5), 'visible'), get(tableOf(store.state, 5), 'probability')], [true, 40]);
  assert.deepEqual(
    warnings.map((w) => [w.code, w.params.by.name]),
    [['NAME_IN_SCRIPT', 'script.lua']],
  );
  assert.deepEqual(view.meta, { touched: true });
  does('set_group', { groupId: 5, locked: true });
  assert.equal(groupById(store.state, 5).meta.locked, true);
  does('set_group', { groupId: 11, frequencyMhz: 305.5, modulation: 'FM', uncontrolled: true });
  assert.deepEqual(
    ['frequency', 'modulation', 'uncontrolled'].map((k) => get(tableOf(store.state, 11), k)),
    [305.5, 1, true],
  );
});

test('a name that is a key of the dictionary changes in the dictionary', async () => {
  const { store, does } = await smallStore();
  does('set_group', { groupId: 7, name: 'Battery' });
  assert.equal(groupById(store.state, 7).name, 'Battery');
  assert.equal(get(tableOf(store.state, 7), 'name'), 'DictKey_GroupName_7');
  assert.equal(get(store.state.docs.dictionary.root, 'DictKey_GroupName_7'), 'Battery');
  assert.deepEqual(groupById(store.state, 7).meta, { touched: true });
});

test('one more unit takes the type of the last and its place in the layout, on free ground', async () => {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() });
  const tanks = { side: 'red', country: 'USSR', pos: { x: 0, y: 0 }, units: [{ type: 'T-55', count: 2 }], layout: 'line', spacingM: 50 };
  const { groupId } = does('add_group', tanks);
  does('add_unit', { groupId });
  assert.deepEqual(
    groupById(store.state, groupId).units.map((u) => [u.type, Math.round(u.x), Math.round(u.y)]),
    [
      ['T-55', 0, 0],
      ['T-55', 0, -50],
      ['T-55', 0, 50],
    ],
  );
  // the next place of this one is in the lake: it goes beside
  const wet = does('add_group', { ...tanks, pos: { x: -12000, y: 51970 }, units: [{ type: 'T-55', count: 2 }] }).groupId;
  does('add_unit', { groupId: wet });
  assert.equal(handMadeTerrain().ground(groupById(store.state, wet).units[2]), 'free');
});

test('another type takes away what belonged to the old one', async () => {
  const { store, does } = await smallStore();
  does('set_unit', { unitId: 41, livery: 'desert' });
  const { unit } = does('set_unit', { unitId: 41, type: 'ZSU-23-4 Shilka', skill: 'High' });
  assert.deepEqual([unit.type, unit.skill, unit.livery], ['ZSU-23-4 Shilka', 'High', null]);
  does('set_unit', { unitId: 61, type: 'Military staff' });
  assert.deepEqual(
    ['shape_name', 'category'].map((k) => get(tableOf(store.state, 6), 'units', 1, k)),
    ['aviashtab', 'Fortifications'],
  );
  does('set_unit', { unitId: 131, type: 'F-15C' });
  const strike = get(tableOf(store.state, 13), 'units', 1);
  assert.deepEqual([get(strike, 'type'), get(strike, 'livery_id')], ['F-15C', '12th Fighter SQN (AK)']);
});

test('the statics of a template take the name of their piece; what a static does not take is refused', async () => {
  const { store, does, refuses } = await smallStore();
  const at = (x) => ({ x, y: 0 }),
    piece = {
      category: 'static',
      name: 'Stores',
      units: [
        { type: 'FARP Tent', pos: at(0) },
        { type: 'FARP Tent', pos: at(50) },
      ],
    },
    site = { templateId: 't', level: 'easy', side: 'red', country: 'USSR', groups: [piece] };
  const { groupIds } = does('place_template', site);
  assert.deepEqual(
    groupIds.map((id) => groupById(store.state, id).name),
    ['Stores', 'Stores-2'],
  );
  refuses('place_template', site, 'NAME_TAKEN');
  const wrong = { route: [{ pos: at(9) }], orders: { roe: 2 }, units: [{ type: 'FARP Tent', pos: at(0), skill: 'High' }] };
  for (const [field, value] of Object.entries(wrong)) {
    const params = refuses('place_template', { ...site, groups: [{ ...piece, name: 'Other', [field]: value }] }, 'NOT_FOR_CATEGORY');
    assert.deepEqual(params, { field: field === 'units' ? 'skill' : field, category: 'static' });
  }
});

const piece = (type, x) => ({ category: 'vehicle', units: [{ type, pos: { x, y: 0 } }] });
const twoGroups = {
  templateId: 'east-sa8',
  level: 'easy',
  side: 'red',
  country: 'USSR',
  groups: [piece('Osa 9A33 ln', 0), piece('T-55', 80)],
};

test('a static says its shape, and a depot or a pad has its stock', async () => {
  const { store, does } = await smallStore();
  const { groupId, unitId } = does('add_static', {
    side: 'blue',
    country: 'USA',
    type: 'Warehouse',
    pos: { x: 5, y: 6 },
    headingDeg: 90,
    name: 'Stores',
  });
  const unit = toJS(get(tableOf(store.state, groupId), 'units', 1));
  assert.deepEqual([unit.type, unit.category, unit.shape_name, unit.rate, unit.name], ['Warehouse', 'Warehouses', 'sklad', 100, 'Stores']);
  assert.equal(get(tableOf(store.state, groupId), 'heading'), Math.PI / 2);
  assert.equal(get(stockOf(store.state, unitId), 'coalition'), 'blue');
  const pad = does('add_static', { side: 'red', country: 'USSR', type: 'Invisible FARP', pos: { x: 500, y: 6 } });
  assert.equal(get(tableOf(store.state, pad.groupId), 'units', 1, 'heliport_frequency'), '127.5');
  assert.equal(get(stockOf(store.state, pad.unitId), 'coalition'), 'red');
  const house = does('add_static', { side: 'red', country: 'USSR', type: 'Military staff', pos: { x: 900, y: 6 } });
  assert.equal(stockOf(store.state, house.unitId), undefined);
});

test('a template puts its groups with what they cost, one group for each static', async () => {
  const { store, does } = await smallStore();
  const at = (x, y) => ({ x, y }),
    input = {
      templateId: 'east-sa6',
      level: 'hard',
      side: 'red',
      country: 'Syria',
      threatPoints: 7,
      meta: { source: 'generated', role: 'airDefence' },
      groups: [
        {
          category: 'vehicle',
          name: 'Site',
          units: [
            { type: 'Kub 1S91 str', pos: at(0, 0), headingDeg: 200 },
            { type: 'Kub 2P25 ln', pos: at(80, 0), skill: 'High' },
          ],
          orders: { alarm: 2 },
        },
        { category: 'vehicle', country: 'CJTF Red', units: [{ type: 'Ural-375', pos: at(-90, 0) }] },
        {
          category: 'static',
          units: [
            { type: 'FARP Tent', pos: at(-50, 0) },
            { type: 'Container brown', pos: at(-50, 30), headingDeg: 45 },
          ],
        },
      ],
    };
  const { groupIds, unitIds, threatPoints } = does('place_template', input),
    views = groupIds.map((id) => groupById(store.state, id));
  assert.deepEqual([groupIds.length, unitIds.length, threatPoints], [4, 5, 7]);
  assert.deepEqual(
    views.map((v) => v.category),
    ['vehicle', 'vehicle', 'static', 'static'],
  );
  assert.deepEqual(
    views.map((v) => v.country),
    ['Syria', 'CJTF Red', 'Syria', 'Syria'],
  );
  assert.equal(
    views.reduce((sum, v) => sum + v.meta.threatPoints, 0),
    7,
  );
  assert.ok(views.every((v) => v.meta.template === 'east-sa6' && v.meta.source === 'generated' && v.meta.level === 'hard'));
  assert.deepEqual([views[0].units[0].headingDeg, views[0].orders.alarm], [200, 2]);
  store.undo();
  assert.equal(groupById(store.state, groupIds[0]), undefined);
});

// ---------------------------------------------------------------- copies

test('a copy has its own ids, names and callsigns, and what it names is the copy when that was copied too', async () => {
  const { store, does } = await smallStore();
  const { created } = does('duplicate_objects', { refs: [group(13), group(4)], to: { x: 50000, y: 1000 } });
  const [strike, target] = created.map(({ id }) => groupById(store.state, id)),
    ids = groups(store.state).flatMap((g) => [g.id]);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([strike.name, target.name, target.units[0].name], ['Strike-1', 'Target-1', 'Target-1-1']);
  assert.deepEqual([strike.x, strike.y, target.x, target.y], [50000, 1000, -10000, 61000]);
  assert.deepEqual([strike.route[1].x, strike.route[1].y], [10000, 31000]);
  assert.equal(strike.units[0].callsign, 'Enfield21');
  const [attack, unit51] = list(get(tableOf(store.state, strike.id), 'route', 'points', 1, 'task', 'params', 'tasks'));
  assert.equal(get(attack, 'params', 'groupId'), target.id);
  assert.equal(get(unit51, 'params', 'unitId'), 51, 'what was not copied is still named');
  assert.deepEqual(strike.meta, { source: 'placed', role: 'placed' });
});

test('copies in a row stand apart, a depot with its stock and a zone with its corners', async () => {
  const { store, does } = await smallStore();
  const { created } = does('duplicate_objects', { refs: [group(6), { kind: 'zone', id: 2 }], to: { x: 0, y: 0 }, count: 3, offsetM: 200 });
  const depots = created.filter((r) => r.kind === 'group').map(({ id }) => groupById(store.state, id));
  assert.deepEqual(
    depots.map((d) => [d.x, d.y]),
    [
      [0, 0],
      [0, 200],
      [0, 400],
    ],
  );
  assert.ok(depots.every((d) => stockOf(store.state, d.units[0].id)));
  const copies = created.filter((r) => r.kind === 'zone').map(({ id }) => zones(store.state).find((z) => z.id === id));
  assert.deepEqual(
    copies.map((z) => z.name),
    ['Bridge-1', 'Bridge-2', 'Bridge-3'],
  );
  assert.deepEqual(copies[1].corners[0], { x: 24000 - 15050, y: 54990 - 62000 + 200 });
});

test('a template that is copied whole is one still; a part of it is a group like any other', async () => {
  const { store, does } = await smallStore();
  const [main, guard] = does('place_template', twoGroups).groupIds,
    metaOf = (id) => groupById(store.state, id).meta;
  const copies = does('duplicate_objects', { refs: [group(main), group(guard)], to: { x: 9000, y: 0 } }).created.map(({ id }) => id);
  assert.deepEqual(
    copies.map((id) => [metaOf(id).template, metaOf(id).set]),
    [
      ['east-sa8', undefined],
      ['east-sa8', copies[0]],
    ],
  );
  const [alone] = does('duplicate_objects', { refs: [group(guard)], to: { x: 9500, y: 0 } }).created;
  assert.equal(metaOf(alone.id).template, undefined);
});

test('a static ship is put and moved on the water, as on the land; a building is not', async () => {
  const { store, does, refuses } = await smallStore({ terrain: handMadeTerrain() });
  const pier = { x: -12000, y: 52500 },
    site = (category) => ({
      templateId: 'elsewhere',
      level: 'normal',
      side: 'red',
      country: 'USSR',
      groups: [{ category: 'static', units: [{ type: 'Not in our tables', pos: pier, look: { category } }] }],
    });
  refuses('place_template', site('Fortifications'), 'BAD_GROUND');
  const [ship] = does('place_template', site('Ships')).groupIds;
  does('move_objects', { refs: [group(ship)], to: { x: pier.x + 100, y: pier.y } });
  assert.equal(groupById(store.state, ship).units[0].x, pier.x + 100);
});
