import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankMission } from '../../../../src/core/blank.js';
import { createStore } from '../../../../src/core/store.js';
import { loadTables } from '../../../../src/core/tables.js';
import { countryFor } from '../../../../src/ui/countries.js';
import { placeLabels } from '../../../../src/ui/map/labels.js';
import { placesAround, placesAtStart, placesOnRoute } from '../../../../src/export/way_names.js';
import { symbolKind } from '../../../../src/ui/map/look.js';
import { fold, thingsOf, threatRange } from '../../../../src/ui/map/things.js';

const tables = loadTables();
const thing = (key, side, rank) => ({ key, side, rank });
const vehicles = (...types) => ({ category: 'vehicle', units: types.map(type => ({ type })) });
const folded = leads => leads.map(({ thing: { key }, under }) => [key, ...under.map(item => item.key)]);

test('things that cover each other fold under the most important, by side', () => {
  const placed = [
    { thing: thing('depot', 'red', 10), x: 0, y: 0 }, { thing: thing('site', 'red', 60), x: 12, y: 0 },
    { thing: thing('blue', 'blue', 30), x: 6, y: 0 }, { thing: thing('far', 'red', 10), x: 60, y: 0 },
  ];
  assert.deepEqual(folded(fold(placed, 26, new Set())), [['site', 'depot'], ['blue'], ['far']]);
  assert.deepEqual(folded(fold(placed, 26, new Set(['depot']))), [['site'], ['blue'], ['depot'], ['far']], 'what is chosen stays apart');
  assert.equal(fold(placed, 0, new Set()).length, 4, 'from close, nothing folds');
});

test('folding looks across the borders of its cells, and loses nobody', () => {
  const placed = Array.from({ length: 1300 }, (_, i) => ({ thing: thing(String(i), 'red', i % 7), x: (i * 37) % 900, y: (i * 61) % 700 }));
  const leads = fold(placed, 26, new Set());
  assert.equal(leads.reduce((sum, { under }) => sum + 1 + under.length, 0), placed.length);
  for (const a of leads) for (const b of leads) assert.ok(a === b || Math.hypot(a.x - b.x, a.y - b.y) >= 26);
});

test('a group takes the symbol of what makes it what it is', () => {
  const kind = (...types) => symbolKind(vehicles(...types), tables);
  assert.equal(kind('Kub 1S91 str', 'Kub 2P25 ln', 'Ural-375', 'Ural-375', 'Ural-375'), 'sam');
  assert.equal(kind('T-72B', 'T-72B', 'T-72B', 'T-72B', 'Strela-10M3'), 'tank');
  assert.equal(kind('Ural-375', 'Ural-375'), 'logistics');
  assert.equal(kind('a type of a mod'), 'logistics');
  assert.equal(symbolKind({ category: 'plane', task: 'CAP', units: [] }, tables), 'fighter');
});

test('a circle is as wide as the longest weapon, on the ground only', () => {
  assert.equal(threatRange(vehicles('Osa 9A33 ln', 'ZU-23 Emplacement'), tables), tables.threatWeights.units['Osa 9A33 ln'].rangeM);
  assert.equal(threatRange(vehicles('T-72B'), tables), 0);
  assert.equal(threatRange({ category: 'static', units: [{ type: 'Osa 9A33 ln' }] }, tables), 0);
});

test('what did not change is the same object, so nothing of it is drawn again', () => {
  const store = createStore(blankMission(tables), { tables });
  const put = x => store.run('add_group', { side: 'red', country: 'USSR', pos: { x, y: 0 }, units: [{ type: 'T-55' }] }).groupId;
  const [first, second] = [put(0), put(5000)], before = thingsOf(store.state, tables);
  store.run('move_objects', { refs: [{ kind: 'group', id: second }], to: { x: 6000, y: 0 } });
  const after = thingsOf(store.state, tables);
  assert.equal(after[0], before[0]);
  assert.notEqual(after[1], before[1]);
  store.run('set_objective', { groupId: first });
  assert.equal(thingsOf(store.state, tables)[0].objective, true);
});

test('a new group goes to a country that is there and owns the type', () => {
  const store = createStore(blankMission(tables), { tables });
  const country = types => countryFor(store.state, tables, { side: 'red', category: 'vehicle', types });
  const usual = country(['T-55']);
  assert.ok(usual);
  store.run('add_group', { side: 'red', country: 'Syria', pos: { x: 0, y: 0 }, units: [{ type: 'T-55' }] });
  assert.equal(country(['T-55']), 'Syria');
  assert.equal(country(['M-1 Abrams']) === 'Syria', false);
});

test('a label takes the first place that is free, and one that is needed is always there', () => {
  const spots = (x, y, ...aligns) => aligns.map(align => ({ x, y, align, text: 'SA-8' }));
  const labels = [
    { key: 'a', spots: spots(100, 100, 'right', 'left') }, { key: 'b', spots: spots(110, 104, 'right', 'left') },
    { key: 'c', spots: spots(112, 102, 'right') }, { key: 'd', spots: spots(112, 102, 'right'), needed: true },
  ];
  const placed = placeLabels(labels, [], { x: 400, y: 300 });
  assert.deepEqual([...placed].map(([key, { align }]) => [key, align]), [['a', 'right'], ['b', 'left'], ['d', 'right']]);
  assert.equal(placeLabels([{ key: 'out', spots: spots(395, 100, 'right') }], [], { x: 400, y: 300 }).size, 0);
});

test('the badge « +3 » of a symbol covers what it draws, below the symbol too: no letter goes there', () => {
  const symbol = [85, 85, 115, 115], badge = { key: 'base', needed: true, spots: [{ x: 100, y: 100, text: '+3', align: 'corner' }] };
  // it is drawn from 3 to 19 px under the middle of the symbol, and this letter is 24 px high
  const letter = { key: 'way', spots: [{ x: 100, y: 128, text: 'D', align: 'centre' }, { x: 100, y: 134, text: 'D', align: 'centre' }] };
  assert.equal(placeLabels([badge, letter], [symbol], { x: 400, y: 300 }).get('way').y, 134);
});

test('the name of a flight goes on the longest leg that no other flight takes', () => {
  const at = (x, y) => ({ x, y }), route = [at(0, 0), at(300, 0), at(300, 100)];
  assert.deepEqual(placesOnRoute(route, [])[0], at(150, 0));
  assert.deepEqual(placesOnRoute(route, [[at(0, 5), at(280, 5)]])[0], at(300, 50));
  assert.equal(placesOnRoute(route, [route]).length, 10, 'when they go together all the way, anywhere will do');
  assert.deepEqual(placesOnRoute([at(0, 0)], []), []);
});

test('the letter of a flight goes near the start of its way, a little farther each time, and past a corner', () => {
  const at = (x, y) => ({ x, y });
  const places = placesAtStart([at(0, 0), at(50, 0), at(50, 40)]);
  assert.deepEqual(places, [at(26, 0), at(35, 0), at(44, 0), at(50, 3), at(50, 12), at(50, 21), at(50, 30), at(50, 39)]);
  assert.deepEqual(placesAtStart([at(0, 0), at(20, 0)]), []);
  // a way without room for it: around its start, never on it
  const around = placesAround([at(100, 50), at(120, 50)]).map(({ x, y }) => Math.round(Math.hypot(x - 100, y - 50)));
  assert.deepEqual([around.length, Math.min(...around), Math.max(...around)], [24, 28, 60]);
});
