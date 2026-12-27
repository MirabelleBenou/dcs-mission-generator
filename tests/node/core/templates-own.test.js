import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import {
  addUnit, asTemplate, copyOf, emptyTemplate, moveUnit, readTemplates, removeUnit, setPart, templateOfGroups, templatesFile, turnUnit,
} from '../../../src/core/templates-own.js';
import { groups } from '../../../src/core/views.js';
import { LEVELS, resolveTemplate, templateInput, workOut } from '../../../src/engine/templates.js';
import { tables } from './helpers.js';

const { templates } = tables.templates, year = 1985, named = { id: 'own-1', name: 'Mine' };
const blank = blankMission(tables, { theatre: 'Syria', date: '1985-06-01', startS: 28800 });
const ours = (id, options) => resolveTemplate(id, { year, side: 'red', ...options }, tables);
const place = (state, resolved, side = 'red', name = 'Site') => runOperation({ state, terrain: null, tables }, 'place_template',
  templateInput(resolved, { side, name })).state;
const refuses = (code, run) => assert.throws(run, error => error.code === code);
/** What stands on the map, without the names and the notes. */
const standing = state => groups(state).map(({ category, orders, units }) => ({ category, orders,
  units: units.map(({ type, x, y, headingDeg, skill }) => ({ type, x, y, headingDeg, skill })) }));

test('a copy of each of ours, at each level and in each layout, is placed exactly like the one it comes from', () => {
  for (const { id, layouts } of templates) {
    for (const { id: layout } of layouts) {
      for (const level of LEVELS) {
        const options = { level, layout, headingDeg: 40, x: -30000, y: 70000 }, original = ours(id, options);
        const copy = asTemplate(copyOf(ours(id, { level, layout }), named));
        const again = workOut(copy, { ...options, layout: 'A', year, side: 'red' }, tables);
        const [a, b] = [original, again].map(resolved => standing(place(blank, resolved)));
        const near = (p, q) => Math.abs(p - q) < 0.02 || Math.abs(Math.abs(p - q) - 360) < 0.02;
        assert.equal(a.length, b.length, id);
        a.forEach((group, i) => {
          assert.deepEqual([group.category, group.orders], [b[i].category, b[i].orders], id);
          group.units.forEach((unit, k) => {
            const twin = b[i].units[k];
            assert.ok(unit.type === twin.type && unit.skill === twin.skill, `${id} ${layout} ${level}`);
            assert.ok(near(unit.x, twin.x) && near(unit.y, twin.y) && near(unit.headingDeg, twin.headingDeg), `${id} ${layout} ${level}`);
          });
        });
        assert.equal(original.threatPoints, again.threatPoints);
      }
    }
  }
});

test('ours never change, whatever is done to a copy', () => {
  const before = JSON.stringify(tables.templates);
  let own = copyOf(ours('east-sa8'), named);
  own = removeUnit(turnUnit(moveUnit(own, 0, { ahead: 300, right: 40 }, tables), 1, 77), 2);
  assert.equal(own.units[0].ahead, 300);
  assert.equal(JSON.stringify(tables.templates), before);
});

test('each change gives another template, and leaves the one before as it was', () => {
  const own = copyOf(ours('east-tanks'), named), kept = structuredClone(own);
  const changes = [turnUnit(own, 0, 370), removeUnit(own, 0), setPart(own, 0, 'guard'),
    addUnit(own, { type: 'T-55', part: 'site' }, tables), moveUnit(own, 0, { ahead: 900, right: 0 }, tables)];
  for (const next of changes) assert.notDeepEqual(next, own);
  assert.deepEqual(own, kept);
  assert.equal(turnUnit(own, 0, 370).units[0].headingDeg, 10);
});

test('two units are 8 m apart at least, but what stands on a pad is on it', () => {
  let own = addUnit(emptyTemplate(named), { type: 'T-55', part: 'site' }, tables);
  own = addUnit(own, { type: 'T-55', part: 'site' }, tables);
  const { ahead, right } = own.units[0];
  refuses('TOO_TIGHT', () => moveUnit(own, 1, { ahead: ahead + 7.9, right }, tables));
  assert.equal(moveUnit(own, 1, { ahead: ahead + 8, right }, tables).units[1].ahead, ahead + 8);
  own = addUnit(own, { type: 'Invisible FARP', part: 'static' }, tables);
  assert.equal(moveUnit(own, 0, own.units[2], tables).units[0].ahead, own.units[2].ahead);
});

test('what is added finds room by itself, and joins the group that was said', () => {
  let own = emptyTemplate(named);
  for (let i = 0; i < 60; i++) own = addUnit(own, { type: 'Ural-375', part: i % 2 ? 'support' : 'site' }, tables, i - 1);
  own.units.forEach((a, i) => own.units.slice(0, i).forEach(b => assert.ok(Math.hypot(a.ahead - b.ahead, a.right - b.right) >= 15)));
  const resolved = workOut(asTemplate(own), { year, side: 'red' }, tables);
  assert.deepEqual(groups(place(blank, resolved)).map(({ units }) => units.length), [30, 30]);
});

test('a vehicle that was chosen stays the same, whatever the year and the country', () => {
  const own = asTemplate(addUnit(emptyTemplate(named), { type: 'T-72B', part: 'site' }, tables));
  assert.equal(workOut(own, { year: 1965, side: 'red', country: 'USSR' }, tables).units[0].type, 'T-72B');
  const { country, units } = workOut(own, { year: 1985, side: 'blue', country: 'USA' }, tables);
  assert.deepEqual([country, units[0].type], ['CJTF Blue', 'T-72B']);
  assert.equal(workOut(own, { year: 1985, side: 'red', country: 'USSR' }, tables).country, 'USSR');
});

test('the groups of a site on the map make a template that gives the same site back, wherever it is turned', () => {
  for (const id of ['east-sa6', 'east-depot', 'nato-hawk', 'east-farp', 'east-convoy']) {
    const state = place(blank, ours(id, { level: 'hard', headingDeg: 130, x: -30000, y: 70000 })), before = standing(state);
    const own = templateOfGroups(groups(state), named, tables), [first] = before[0].units;
    assert.equal(own.level, before.some(({ category }) => category === 'vehicle') ? 'hard' : 'normal');
    const { headingDeg, x, y } = first;
    const resolved = workOut(asTemplate(own), { level: own.level, year, side: 'red', headingDeg, x, y }, tables);
    const after = standing(place(blank, resolved));
    assert.deepEqual(after.map(({ category, units }) => [category, units.map(({ type }) => type)]),
      before.map(({ category, units }) => [category, units.map(({ type }) => type)]), id);
    after.forEach((group, i) => group.units.forEach((unit, k) => {
      const twin = before[i].units[k];
      assert.ok(Math.hypot(unit.x - twin.x, unit.y - twin.y) < 0.3, `${id}: ${unit.type}`);
    }));
  }
});

test('more groups than we have names for stay apart', () => {
  let state = blank;
  for (let i = 0; i < 7; i++) {
    state = runOperation({ state, terrain: null, tables }, 'add_group', { side: 'red', country: 'USSR',
      pos: { x: -30000 + 40 * i, y: 70000 }, units: [{ type: 'T-55', count: i + 1 }], layout: 'line' }).state;
  }
  const own = templateOfGroups(groups(state), named, tables), resolved = workOut(asTemplate(own), { year, side: 'red' }, tables);
  assert.deepEqual(groups(place(blank, resolved)).map(({ units }) => units.length).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7]);
});

test('a file gives back what was put in it', () => {
  const list = [copyOf(ours('east-sa6'), named), { ...copyOf(ours('nato-farp'), named), id: 'own-2', name: 'Élan « A »' }];
  assert.deepEqual(readTemplates(templatesFile(list), tables), list);
});

test('a file from elsewhere is read with care, and refused whole', () => {
  const good = copyOf(ours('east-sa6'), named), file = change => templatesFile([good, { ...good, id: 'own-2', ...change }]);
  for (const text of ['', '{', '[]', '{"format":"other","templates":[]}', '{"type":"FeatureCollection"}', 'null']) {
    refuses('NOT_TEMPLATES', () => readTemplates(text, tables));
  }
  const [unit] = good.units;
  for (const change of [{ id: 'east-sa6' }, { name: ' ' }, { level: 'x' }, { role: 'x' }, { units: [] }, { alarm: 7 }, { more: 1 },
    { units: [{ ...unit, ahead: 1e9 }] }, { units: [{ ...unit, part: '__proto__' }] }, { units: [{ ...unit, headingDeg: null }] }]) {
    refuses('BAD_TEMPLATE', () => readTemplates(file(change), tables));
  }
  refuses('UNKNOWN_TYPE', () => readTemplates(file({ units: [{ ...unit, type: 'from a mod' }] }), tables));
  refuses('UNKNOWN_TYPE', () => readTemplates(file({ units: [{ ...unit, part: 'static' }] }), tables));       // a launcher is no building
});
