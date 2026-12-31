import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get } from '../../../src/core/lua.js';
import { countriesOfSides, groupById, groups, zones } from '../../../src/core/views.js';
import { changedLines, handMadeTerrain, missionFiles, smallStore, textsOf, undoesAll } from './helpers.js';

const group = (id) => ({ kind: 'group', id });
const unit = (id) => ({ kind: 'unit', id });
const zone = (id) => ({ kind: 'zone', id });
const TANKS = { side: 'red', country: 'USSR', pos: { x: 1000, y: 2000 }, units: [{ type: 'T-55', count: 3 }] };
const places = (units) => units.map(({ x, y }) => [Math.round(x), Math.round(y)]);

// ---------------------------------------------------------------- add_group

test('add_group puts a group that has all its ids, names and places', async () => {
  const { store, does } = await smallStore();
  const before = textsOf(store.state);
  const { groupId, unitIds } = does('add_group', { ...TANKS, name: 'Tanks', headingDeg: 90, spacingM: 50, orders: { alarm: 2, roe: 2 } });
  const view = groupById(store.state, groupId);
  assert.equal(groupId, 15);
  assert.deepEqual(unitIds, [142, 143, 144]);
  assert.deepEqual([view.name, view.side, view.country, view.category], ['Tanks', 'red', 'USSR', 'vehicle']);
  assert.deepEqual(
    view.units.map((u) => u.name),
    ['Tanks-1', 'Tanks-2', 'Tanks-3'],
  );
  assert.deepEqual(places(view.units), [
    [1000, 2000],
    [1000, 1950],
    [1000, 1900],
  ]);
  assert.ok(view.units.every((u) => u.headingDeg === 90));
  assert.deepEqual(view.orders, { alarm: 2, roe: 2 });
  assert.deepEqual(view.meta, { source: 'placed', role: 'placed', formation: 'column', spacingM: 50 });
  undoesAll(store, before);
});

test('add_group takes units that say where they stand, and notes that say why', async () => {
  const { store, does } = await smallStore();
  const units = [
    { type: 'Kub 1S91 str', pos: { x: 10, y: 20 }, headingDeg: 270, skill: 'High' },
    { type: 'Kub 2P25 ln', pos: { x: 90, y: 20 }, name: 'Launcher' },
  ];
  const meta = {
    source: 'generated',
    role: 'airDefence',
    template: 'east-sa6',
    level: 'normal',
    threatPoints: 5,
    why: [{ code: 'NEAR_ROAD', params: { m: 300 } }],
  };
  const added = does('add_group', { ...TANKS, pos: { x: 10, y: 20 }, units, meta }),
    view = groupById(store.state, added.groupId);
  assert.deepEqual(
    view.units.map((u) => [u.type, u.x, u.headingDeg, u.skill]),
    [
      ['Kub 1S91 str', 10, 270, 'High'],
      ['Kub 2P25 ln', 90, 0, 'Average'],
    ],
  );
  assert.equal(view.units[1].name, 'Launcher');
  assert.deepEqual(view.meta, meta);
});

test('add_group brings the country to its side, and refuses one that is on the other', async () => {
  const { store, does, refuses } = await smallStore();
  does('add_group', { ...TANKS, country: 'Poland' });
  assert.ok(countriesOfSides(store.state).red.includes(40));
  does('add_group', { ...TANKS, country: 'Abkhazia', units: [{ type: 'BTR-80' }] });
  assert.ok(!countriesOfSides(store.state).neutrals.includes(18));
  assert.equal(refuses('add_group', { ...TANKS, side: 'blue' }, 'COUNTRY_ON_OTHER_SIDE').side, 'red');
  refuses('add_group', { ...TANKS, country: 'Atlantis' }, 'UNKNOWN_COUNTRY');
});

test('add_group refuses what DCS would drop, rename or never move', async () => {
  const { refuses } = await smallStore({ terrain: handMadeTerrain() });
  refuses('add_group', { ...TANKS, units: [{ type: 'T-1000' }] }, 'UNKNOWN_TYPE');
  refuses('add_group', { ...TANKS, units: [{ type: 'Mi-24P' }] }, 'UNKNOWN_TYPE');
  refuses('add_group', { ...TANKS, units: [{ type: 'M-1 Abrams' }] }, 'TYPE_NOT_IN_COUNTRY');
  refuses(
    'add_group',
    {
      ...TANKS,
      units: [
        { type: 'T-55', count: 60 },
        { type: 'T-55', count: 60 },
      ],
    },
    'GROUP_FULL',
  );
  assert.equal(refuses('add_group', { ...TANKS, name: 'Convoy' }, 'NAME_TAKEN').free, 'Convoy-1');
  refuses('add_group', { ...TANKS, units: [{ type: 'T-55', name: 'Convoy-2' }] }, 'NAME_TAKEN');
  assert.deepEqual(refuses('add_group', { ...TANKS, pos: { x: -12000, y: 52500 } }, 'BAD_GROUND').why, 'water');
  assert.deepEqual(refuses('add_group', { ...TANKS, pos: { x: -25500, y: 62000 } }, 'BAD_GROUND').why, 'forest');
  assert.deepEqual(refuses('add_group', { ...TANKS, pos: { x: 90000, y: 90000 } }, 'BAD_GROUND').why, 'slope');
  refuses('add_group', { ...TANKS, pos: { x: 0, y: 500000 } }, 'OUTSIDE_THEATRE');
  refuses('add_group', { ...TANKS, route: [{ pos: { x: 0, y: 0 }, formation: 'Custom' }] }, 'BAD_VALUE');
  refuses('add_group', { ...TANKS, route: [{ pos: { x: 0, y: 0 }, altM: 100 }] }, 'NOT_FOR_CATEGORY');
});

test('a group that gets a route has the hours and speeds that DCS asks for', async () => {
  const { store, does } = await smallStore();
  const route = [
    { pos: { x: 1000, y: 12000 }, speedKmh: 36 },
    { pos: { x: 1000, y: 22000 }, etaS: 1500 },
  ];
  const added = does('add_group', { ...TANKS, route }),
    view = groupById(store.state, added.groupId);
  assert.deepEqual(
    view.route.map((p) => p.timeLocked),
    [true, false, true],
  );
  assert.deepEqual(
    view.route.map((p) => Math.round(p.etaS)),
    [0, 1000, 1500],
  );
  assert.deepEqual(
    view.route.map((p) => Math.round(p.speedKmh)),
    [0, 36, 72],
  );
  assert.ok(view.units.every((u) => u.headingDeg === 90));
  assert.deepEqual(
    places(view.units),
    [
      [1000, 2000],
      [1000, 1960],
      [1000, 1920],
    ],
    'the column is behind its first unit',
  );
});

// ---------------------------------------------------------------- move_objects

test('move_objects moves a group, its units, its route and nothing else', async () => {
  const { store, does } = await smallStore();
  const before = textsOf(store.state),
    old = groupById(store.state, 3),
    zoneBefore = zones(store.state);
  const { roadLegs } = does('move_objects', { refs: [group(3)], to: { x: -9000, y: 50500 } });
  const view = groupById(store.state, 3);
  const shifted = (points) => points.map(({ x, y }) => [x + 1000, y + 500]);
  assert.deepEqual(
    view.units.map(({ x, y }) => [x, y]),
    shifted(old.units),
  );
  assert.deepEqual(
    view.route.map(({ x, y }) => [x, y]),
    shifted(old.route),
  );
  assert.deepEqual(
    view.route.map((p) => p.etaS),
    old.route.map((p) => p.etaS),
  );
  assert.deepEqual([view.x, view.y, view.headingDeg], [-9000, 50500, old.headingDeg]);
  assert.deepEqual(
    roadLegs[3].map((leg) => leg.kind),
    ['unknown', 'offRoad'],
  );
  assert.deepEqual(view.meta, { touched: true });
  assert.deepEqual(zones(store.state), zoneBefore);
  const { gone, come } = changedLines(before.mission, textsOf(store.state).mission);
  assert.ok(
    come.every((line) => /^\["[xy]"\] = |^\["spans"\] = \{\}/.test(line)),
    come.join('\n'),
  );
  // the paths that DCS had kept are the only other lines to go
  assert.ok(
    gone.every((line) => /^\["[xy]"\] = |spans|^[{}]|^\[\d\] =$|end of \[\d\]$/.test(line)),
    gone.join('\n'),
  );
  undoesAll(store, before);
});

test('move_objects can move the start alone: the hours and the heading follow', async () => {
  const { store, does } = await smallStore();
  does('move_objects', { refs: [group(3)], to: { x: -16000, y: 56000 }, route: 'keep' });
  const view = groupById(store.state, 3);
  assert.deepEqual([view.route[0].x, view.route[1].x, view.route[2].x], [-16000, -10000, -10000]);
  assert.equal(view.headingDeg, 0);
  assert.equal(Math.round(view.route[1].etaS), 540);
  assert.equal(Math.round(view.route[2].etaS), 900);
});

test('one unit moves alone, and the first takes the start of the route with it', async () => {
  const { store, does } = await smallStore();
  does('move_objects', { refs: [unit(42)], byBearingDeg: 0, byDistanceM: 100 });
  assert.deepEqual(places(groupById(store.state, 4).units), [
    [-20000, 60000],
    [-19930, 60020],
  ]);
  assert.equal(groupById(store.state, 4).x, -20000);
  does('move_objects', { refs: [unit(41)], byBearingDeg: 0, byDistanceM: 100 });
  const view = groupById(store.state, 4);
  assert.deepEqual([view.x, view.units[0].x, view.route[0].x, view.units[1].x], [-19900, -19900, -19900, -19930]);
});

test('several things move together by as much as the first; a unit goes only once with its group', async () => {
  const { store, does } = await smallStore();
  const { moved } = does('move_objects', { refs: [group(4), unit(42), zone(1), zone(2), group(6)], to: { x: -20000, y: 61000 } });
  assert.equal(moved.length, 4);
  assert.deepEqual(places(groupById(store.state, 4).units), [
    [-20000, 61000],
    [-20030, 61020],
  ]);
  const [first, second] = zones(store.state);
  assert.deepEqual([first.x, first.y], [-20000, 61000]);
  assert.deepEqual(second.corners[0], { x: -15050, y: 55990 });
  assert.equal(groupById(store.state, 6).y, 63000);
});

test('move_objects finds a thing by its name when only one has it', async () => {
  const { does, refuses } = await smallStore();
  assert.deepEqual(does('move_objects', { refs: [{ kind: 'group', name: 'Hawk' }], byBearingDeg: 0, byDistanceM: 10 }).moved, [group(7)]);
  assert.deepEqual(refuses('move_objects', { refs: [{ kind: 'group', name: 'conv' }], to: { x: 0, y: 0 } }, 'NOT_FOUND').close, ['Convoy']);
  refuses('move_objects', { refs: [{ kind: 'group' }], to: { x: 0, y: 0 } }, 'BAD_VALUE');
});

test('what is tied stays: a flight on its stand, a pad, what stands on a carrier, a zone that follows', async () => {
  const { refuses } = await smallStore();
  const by = { byBearingDeg: 0, byDistanceM: 100 };
  refuses('move_objects', { refs: [group(11)], ...by }, 'PARKED');
  refuses('move_objects', { refs: [unit(141)], ...by }, 'PARKED');
  assert.deepEqual(refuses('move_objects', { refs: [group(8)], ...by }, 'CARRIES_OBJECTS').groups, [14]);
  refuses('move_objects', { refs: [group(9)], ...by }, 'KEPT_AS_IS');
  refuses('move_objects', { refs: [zone(3)], ...by }, 'KEPT_AS_IS');
});

test('a carrier of the file moves with what is on its deck', async () => {
  const { store, does } = await smallStore(),
    before = groupById(store.state, 9);
  const { changed } = does('move_objects', { refs: [group(10)], byBearingDeg: 0, byDistanceM: 100 });
  assert.deepEqual(changed, [group(10), group(9)]);
  const { x, y, units } = groupById(store.state, 9);
  assert.deepEqual([x, y, units[0].x, units[0].linkedTo], [before.x + 100, before.y, before.x + 100, 101]);
});

test('move_objects refuses a place where a unit cannot stand, and an order that says nothing or too much', async () => {
  const { refuses } = await smallStore({ terrain: handMadeTerrain() });
  const params = refuses('move_objects', { refs: [group(4)], to: { x: -10970, y: 52500 } }, 'BAD_GROUND');
  assert.deepEqual([params.unitId, params.why], [42, 'water']);
  refuses('move_objects', { refs: [group(3)], to: { x: -12000, y: 45500 } }, 'BAD_GROUND');
  refuses('move_objects', { refs: [zone(1)], to: { x: 0, y: 900000 } }, 'OUTSIDE_THEATRE');
  refuses('move_objects', { refs: [group(4)] }, 'NEED_ONE_TARGET');
  refuses('move_objects', { refs: [group(4)], byBearingDeg: 5 }, 'NEED_ONE_TARGET');
  refuses('move_objects', { refs: [group(4)], to: { x: 0, y: 0 }, byBearingDeg: 5, byDistanceM: 5 }, 'NEED_ONE_TARGET');
});

test('a convoy on a road that we know says its path', async () => {
  const { does } = await smallStore({ terrain: handMadeTerrain() });
  const [first, second] = does('move_objects', { refs: [group(3)], byBearingDeg: 90, byDistanceM: 5000 }).roadLegs[3];
  assert.deepEqual([first.kind, first.lengthM, first.points.length, second.kind], ['road', 9000, 2, 'offRoad']);
});

// ---------------------------------------------------------------- delete_objects

test('delete_objects takes a group away with its stock, and closes the list', async () => {
  const { store, does } = await smallStore();
  const before = textsOf(store.state),
    count = groups(store.state).length;
  assert.deepEqual(does('delete_objects', { refs: [group(6)] }).deleted, [group(6)]);
  assert.equal(groups(store.state).length, count - 1);
  assert.equal(get(store.state.docs.warehouses.root, 'warehouses', 61), undefined);
  undoesAll(store, before);
});

test('delete_objects refuses what is still named, says by whom, and leaves the triggers as they are', async () => {
  const { store, does, refuses } = await smallStore();
  const { references } = refuses('delete_objects', { refs: [group(4)] }, 'STILL_REFERENCED');
  const by = references.filter((r) => r.breaks).map((r) => [r.by.kind, r.by.name, r.field]);
  assert.deepEqual(by, [
    ['group', 'Strike', 'AttackGroup.groupId'],
    ['trigger', 'Reserve comes', 'c_group_dead.group'],
    ['trigger', 'Reserve comes', 'c_unit_dead.unit'],
  ]);
  const { trigrules } = store.state.docs.mission.root;
  const { broken, warnings } = does('delete_objects', { refs: [group(4)], evenIfReferenced: true });
  assert.equal(broken.length, 3);
  assert.deepEqual(
    warnings.map((w) => [w.code, w.params.name]),
    [['NAME_IN_SCRIPT', 'Target-1']],
  );
  assert.equal(store.state.docs.mission.root.trigrules, trigrules);
  // the trigger still names group 4: the next group must not take its place
  assert.equal(does('add_group', TANKS).groupId, 15);
});

test('two things that name each other can go together', async () => {
  const { does } = await smallStore();
  does('delete_objects', { refs: [group(14), group(8)] });
});

test('a dynamic spawn that copied a group that goes copies nothing', async () => {
  const { store, does, refuses } = await smallStore();
  assert.equal(refuses('delete_objects', { refs: [group(14)] }, 'STILL_REFERENCED').references[0].field, 'linkDynTempl');
  does('delete_objects', { refs: [group(14)], evenIfReferenced: true });
  assert.equal(get(store.state.docs.warehouses.root, 'warehouses', 81, 'aircrafts', 'helicopters', 'Mi-8MT', 'linkDynTempl'), 0);
});

test('a group that loses its first unit starts from the next one, and never stays empty', async () => {
  const { store, does } = await smallStore();
  does('delete_objects', { refs: [unit(31)] });
  const view = groupById(store.state, 3);
  assert.deepEqual([view.units.length, view.y, view.route[0].y, view.route[1].y], [2, 49970, 49970, 56000]);
  assert.deepEqual(does('delete_objects', { refs: [unit(32), unit(33)] }).deleted, [group(3)]);
  assert.equal(groupById(store.state, 3), undefined);
});

test('a country whose last group goes away goes too', async () => {
  const { store, does } = await smallStore();
  const before = textsOf(store.state);
  const { groupId } = does('add_group', { ...TANKS, country: 'Syria' });
  does('delete_objects', { refs: [group(groupId)] });
  assert.equal(textsOf(store.state).mission, before.mission);
});

// ---------------------------------------------------------------- files that others wrote

test('a group that cannot be told from another, or that is not whole, stays as it is', async () => {
  const { mission } = missionFiles();
  const { does, refuses } = await smallStore({
    changes: { mission: mission.replace('["groupId"] = 5', '["groupId"] = 4').replace('["unitId"] = 33', '["unitId"] = 32') },
  });
  refuses('move_objects', { refs: [group(4)], to: { x: 0, y: 0 } }, 'AMBIGUOUS_ID');
  refuses('set_unit', { unitId: 32, skill: 'High' }, 'AMBIGUOUS_ID');
  does('move_objects', { refs: [group(3)], to: { x: 0, y: 0 } });

  const hollow = await smallStore({
    changes: {
      mission: mission
        .replace('["groupId"] = 5,', '["groupId"] = 5,\n["units"] = {},')
        .replace(/(\["groupId"\] = 5,[^]*?)\["units"\] = \n[^]*?end of \["units"\]/, '$1'),
    },
  });
  assert.equal(groupById(hollow.store.state, 5).units.length, 0);
  assert.equal(hollow.refuses('set_group', { groupId: 5, hiddenOnMap: true }, 'KEPT_AS_IS').why, 'incomplete');
  hollow.does('delete_objects', { refs: [group(5)], evenIfReferenced: true });
});

test('a neutral country that has something on the map stays neutral', async () => {
  const { store, does, refuses } = await smallStore();
  const sweden = { ...TANKS, side: 'neutrals', country: 'Sweden', units: [{ type: 'Hummer' }] };
  does('add_group', sweden);
  const params = refuses('add_group', { ...sweden, side: 'blue' }, 'COUNTRY_ON_OTHER_SIDE');
  assert.deepEqual(params, { country: 'Sweden', side: 'neutrals' });
  does('add_group', { ...sweden, pos: { x: 5000, y: 0 } });
  // one that has nothing there can still be called
  does('add_group', { ...TANKS, side: 'blue', country: 'Norway', units: [{ type: 'Hummer' }] });
  assert.equal(groups(store.state).filter((g) => g.country === 'Sweden' && g.side === 'neutrals').length, 2);
});

test('a column on a route is laid out along it, and headings that it would not keep are refused', async () => {
  const { store, does, refuses } = await smallStore();
  const route = [{ pos: { x: 1000, y: 9000 } }];
  assert.equal(refuses('add_group', { ...TANKS, route, headingDeg: 180 }, 'HEADING_FROM_ROUTE').start, 'route');
  refuses('add_group', { ...TANKS, route, units: [{ type: 'T-55', headingDeg: 180 }] }, 'HEADING_FROM_ROUTE');
  const { groupId } = does('add_group', { ...TANKS, route });
  assert.ok(groupById(store.state, groupId).units.every((unit) => Math.round(unit.headingDeg) === 90));
});

test('a unit that was moved by hand takes its group out of its layout, a group that moves whole keeps it', async () => {
  const { store, does } = await smallStore();
  const { groupId, unitIds } = does('add_group', { ...TANKS, layout: 'line' });
  does('move_objects', { refs: [{ kind: 'group', id: groupId }], byBearingDeg: 0, byDistanceM: 100 });
  assert.equal(groupById(store.state, groupId).meta.formation, 'line');
  does('move_objects', { refs: [{ kind: 'unit', id: unitIds[1] }], byBearingDeg: 0, byDistanceM: 50 });
  assert.equal(groupById(store.state, groupId).meta.formation, null);
});
