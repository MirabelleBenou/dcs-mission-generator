import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupById, zones } from '../../../src/core/views.js';
import { LAYOUT_NAMES } from '../../../src/core/layout.js';
import { get, list } from '../../../src/core/lua.js';
import { indexOf } from '../../../src/core/walk.js';
import { smallStore } from './helpers.js';

const group = (id) => ({ kind: 'group', id });
const round = ({ x, y }) => [Math.round(x), Math.round(y)];

test('a group turns on its first unit, all of a piece', async () => {
  const { store, does } = await smallStore();
  const before = groupById(store.state, 4);
  does('rotate_objects', { refs: [group(4)], byDeg: 90 });
  const { units, route, x, y } = groupById(store.state, 4);
  assert.deepEqual([x, y, route[0].x, route[0].y], [-20000, 60000, -20000, 60000]);
  assert.deepEqual(round(units[1]), [-20020, 59970]);
  units.forEach((unit, i) => assert.ok(Math.abs(unit.headingDeg - ((before.units[i].headingDeg + 90) % 360)) < 1e-3));
  does('rotate_objects', { refs: [group(4)], headingDeg: 0 });
  assert.deepEqual(round(groupById(store.state, 4).units[1]), [-20030, 60020]);
});

test('things can face a point, or turn together around their middle', async () => {
  const { store, does } = await smallStore();
  does('rotate_objects', { refs: [group(6)], faceTo: { x: -24000, y: 0 } });
  assert.equal(groupById(store.state, 6).headingDeg, 270);
  does('rotate_objects', { refs: [group(6), { kind: 'zone', id: 1 }], byDeg: 180, pivot: 'together' });
  assert.deepEqual(round(groupById(store.state, 6)), [-20000, 60000]);
  assert.deepEqual(round(zones(store.state)[0]), [-24000, 62000]);
});

test('one unit turns alone', async () => {
  const { store, does } = await smallStore();
  does('rotate_objects', { refs: [{ kind: 'unit', id: 42 }], headingDeg: 270 });
  const { units } = groupById(store.state, 4);
  assert.deepEqual([units[1].headingDeg, units[1].x, Math.round(units[0].headingDeg)], [270, -20030, 0]);
});

test('every heading that is written is in [0, 2π)', async () => {
  const { store, does } = await smallStore();
  for (const headingDeg of [-90, 720, 359.9999999999, -1e-12]) {
    does('rotate_objects', { refs: [group(4)], headingDeg });
    const { table } = indexOf(store.state.docs.mission.root).groups.get(4);
    for (const unit of list(get(table, 'units'))) assert.ok(get(unit, 'heading') >= 0 && get(unit, 'heading') < 2 * Math.PI);
  }
});

test('each layout keeps the first unit and the spacing, and has no two units in one place', async () => {
  const { store, does } = await smallStore();
  const { groupId } = does('add_group', { side: 'red', country: 'USSR', pos: { x: 0, y: 0 }, units: [{ type: 'T-55', count: 9 }] });
  for (const layout of LAYOUT_NAMES) {
    does('arrange_units', { groupId, layout, spacingM: 30, headingDeg: 40 });
    const { units, meta } = groupById(store.state, groupId);
    assert.deepEqual([round(units[0]), meta.formation, meta.spacingM], [[0, 0], layout, 30]);
    const gaps = units.flatMap((a, i) => units.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y)));
    assert.ok(Math.min(...gaps) > 29.9, `${layout}: ${Math.min(...gaps)}`);
    assert.ok(units.every((u) => u.headingDeg === 40));
  }
});
