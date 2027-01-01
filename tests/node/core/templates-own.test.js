import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { check } from '../../../src/core/checks.js';
import { findGroup } from '../../../src/core/edit.js';
import { removeIn, setIn } from '../../../src/core/lua.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { withRoot } from '../../../src/core/state.js';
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

/** The map with a building, as another mission could hold it: of a type that is not in our tables, in the words of DCS. */
function withBuilding(fields) {
  const depot = { side: 'red', country: 'USSR', type: 'Warehouse', pos: { x: -30000, y: 70000 }, headingDeg: 30 };
  const { state, groupId } = runOperation({ state: blank, terrain: null, tables }, 'add_static', depot);
  const at = [...findGroup(state, groupId).path, 'units', 1], bare = ['shape_name', 'rate']
    .reduce((now, field) => removeIn(now, [...at, field]), state.docs.mission.root);
  const root = Object.entries(fields).reduce((now, [field, value]) => setIn(now, [...at, field], value), bare);
  return withRoot(state, 'mission', root);
}

test('a building that our tables do not know is put again as its mission says, once its template was in a file too', () => {
  for (const look of [{ category: 'Fortifications', shape_name: 'a_shape', rate: 100 },
    { category: 'Infantry', rate: 1, livery_id: 'winter' },
    { category: 'Cargos', shape_name: 'a_crate', rate: 100, mass: 1200, canCargo: true },
    { category: 'Effects', effectPreset: 2, effectTransparency: 0.5 }]) {
    const state = withBuilding({ type: 'Not in our tables', ...look }), [before] = groups(state);
    const own = templateOfGroups([before], named, tables), { templates: [read], broken } = readTemplates(templatesFile([own]), tables);
    assert.deepEqual([read, broken], [own, []]);
    const { headingDeg, x, y } = before, resolved = workOut(asTemplate(read), { year, side: 'blue', headingDeg, x, y }, tables);
    const after = place(blank, resolved, 'blue'), [{ units: [unit] }] = groups(after);
    assert.deepEqual([unit.type, unit.x, unit.y, Math.round(unit.headingDeg)], ['Not in our tables', x, y, 30]);
    assert.deepEqual(unit.look, look);
    assert.equal(check(after, { terrain: null, tables }).find(({ code }) => code === 'UNKNOWN_TYPE').state, 'good');
  }
  // of what we know, the tables say how it looks
  assert.equal('look' in templateOfGroups(groups(withBuilding({ shape_name: 'other' })), named, tables).units[0], false);
});

test('what could not be placed is refused as soon as it is made, with the reason', () => {
  const [building] = groups(withBuilding({})), group = (units, orders = {}) => ({ ...building, category: 'vehicle', orders, units });
  const vehicle = { ...building.units[0], type: 'T-55', look: null, skill: 'Average' };
  const make = groups => templateOfGroups(groups, named, tables);
  refuses('UNKNOWN_TYPE', () => make([group([{ ...vehicle, type: 'from a mod' }])]));
  refuses('UNKNOWN_SHAPE', () => make([{ ...building, units: [{ ...building.units[0], type: 'from a mod', look: null }] }]));
  refuses('TOO_WIDE', () => make([group([vehicle, { ...vehicle, x: vehicle.x + 8000 }])]));
  refuses('GROUP_FULL', () => make([group(Array(100).fill(vehicle))]));
  refuses('GROUP_FULL', () => make(Array(401).fill(building)));
  // DCS takes any time for a dispersal; we have a longest one
  assert.equal(make([group([vehicle], { dispersalS: 86400.5 })]).dispersalS, 3600);
});

test('a group of a template never has more vehicles than DCS takes', () => {
  const [unit] = copyOf(ours('east-tanks'), named).units, row = (count, part) => Array(count).fill({ ...unit, part });
  const own = { ...emptyTemplate(named), units: [...row(99, 'site'), ...row(99, 'guard')] };
  refuses('GROUP_FULL', () => addUnit(own, { type: 'T-55', part: 'site' }, tables));
  refuses('GROUP_FULL', () => setPart(own, 0, 'guard'));
  assert.equal(addUnit(own, { type: 'T-55', part: 'support' }, tables).units.length, 199);
  assert.equal(readTemplates(templatesFile([own, { ...own, moving: true }]), tables).broken[0].reason.code, 'GROUP_FULL');
});

test('a file gives back what was put in it', () => {
  const list = [copyOf(ours('east-sa6'), named), { ...copyOf(ours('nato-farp'), named), id: 'own-2', name: 'Élan « A »' }];
  assert.deepEqual(readTemplates(templatesFile(list), tables), { templates: list, broken: [] });
});

test('a file from elsewhere is read with care: what is spoilt in it is left out and named, the rest is there', () => {
  for (const text of ['', '{', '[]', '{"format":"other","templates":[]}', '{"type":"FeatureCollection"}', 'null']) {
    refuses('NOT_TEMPLATES', () => readTemplates(text, tables));
  }
  const good = copyOf(ours('east-sa6'), named), [unit] = good.units, last = { ...good, id: 'own-3', name: 'Last' };
  const left = change => {
    const { templates, broken } = readTemplates(templatesFile([good, { ...good, id: 'own-2', name: 'Odd', ...change }, last]), tables);
    assert.deepEqual(templates, [good, last]);
    return broken.map(({ name, reason: { code } }) => [name, code]);
  };
  for (const change of [{ id: 'east-sa6' }, { level: 'x' }, { role: 'x' }, { units: [] }, { alarm: 7 }, { more: 1 },
    { units: [{ ...unit, ahead: 1e9 }] }, { units: [{ ...unit, part: '__proto__' }] }, { units: [{ ...unit, headingDeg: null }] },
    { units: [{ ...unit, part: 'static', look: { shape_name: 'x' } }] }, { units: [{ ...unit, look: { category: 'x', unitId: 1 } }] }]) {
    assert.deepEqual(left(change), [['Odd', 'BAD_TEMPLATE']]);
  }
  for (const name of [' ', null, 7]) assert.deepEqual(left({ name }), [['#2', 'BAD_TEMPLATE']]);
  assert.deepEqual(left({ units: [{ ...unit, type: 'from a mod' }] }), [['Odd', 'UNKNOWN_TYPE']]);
  assert.deepEqual(left({ units: [{ ...unit, part: 'static' }] }), [['Odd', 'UNKNOWN_SHAPE']]);       // a launcher is no building
  assert.deepEqual(readTemplates(JSON.stringify({ format: JSON.parse(templatesFile([good])).format, templates: [null] }), tables).broken
    .map(({ name }) => name), ['#1']);
});

// ---- ensembles, on the same shelf and in the same file

const unit = (type, ahead, right) => ({ type, ahead, right, headingDeg: 90 });
const ensemble = { id: 'own-9', kind: 'ensemble', name: 'Camp', side: 'red',
  groups: [{ category: 'vehicle', name: 'Garde', site: 0, of: 'own', units: [unit('T-55', 0, 0), unit('T-55', 0, 40)],
    route: [{ ahead: 500, right: 0, speedKmh: 20, formation: 'On Road' }], orders: { alarm: 2 } },
  { category: 'static', name: 'Tente', site: 1, of: 'own', units: [unit('FARP Tent', 60, 0)] }],
  zones: [{ ahead: 0, right: 0, name: 'Entrée', radiusM: 200 }], drawings: [] };

test('a file with only templates keeps the format that the pages of before can open; with an ensemble it has the next one', () => {
  const own = copyOf(ours('east-sa8'), named), formatOf = list => JSON.parse(templatesFile(list)).format;
  assert.equal(formatOf([own]), 'dcs-mission-generator-templates-v1');
  assert.equal(formatOf([own, ensemble]), 'dcs-mission-generator-templates-v2');
  assert.deepEqual(readTemplates(templatesFile([own]), tables), { templates: [own], broken: [] });
  assert.deepEqual(readTemplates(templatesFile([own, ensemble]), tables), { templates: [own, ensemble], broken: [] });
});

test('a file of the first format, as a page of before wrote it, is still read', () => {
  const text = JSON.stringify({ format: 'dcs-mission-generator-templates-v1', templates: [{ id: 'own-old', name: 'Ancien', from: 'east-sa8',
    role: 'samShort', level: 'hard', alarm: 2, dispersalS: 0, moving: false, units: [
      { type: 'Osa 9A33 ln', part: 'site', ahead: 0, right: 0, headingDeg: 0 },
      { type: 'FARP Tent', part: 'static', ahead: 40, right: 0, headingDeg: 0 }] }] });
  const { templates: [old], broken } = readTemplates(text, tables);
  assert.deepEqual([old.name, old.units.length, broken], ['Ancien', 2, []]);
  assert.equal(groups(place(blank, workOut(asTemplate(old), { year, side: 'red' }, tables))).length, 2);
});

test('an ensemble that could not be placed is left out of its file, with the reason', () => {
  const [group, tent] = ensemble.groups, broken = [
    [{ ...ensemble, groups: [{ ...group, units: [unit('Char de 2050', 0, 0)] }] }, 'UNKNOWN_TYPE'],
    [{ ...ensemble, groups: [{ ...tent, units: [unit('Tente de 2050', 0, 0)] }] }, 'UNKNOWN_SHAPE'],
    [{ ...ensemble, groups: [{ ...group, script: 'os.exit()' }] }, 'BAD_TEMPLATE'],
    [{ ...ensemble, groups: [{ ...tent, units: [unit('FARP Tent', 0, 0), unit('FARP Tent', 0, 30)] }] }, 'BAD_TEMPLATE'],
    [{ ...ensemble, groups: [], zones: [] }, 'EMPTY_ENSEMBLE'],
    [{ ...ensemble, groups: Array(5).fill({ ...group, units: Array(99).fill(unit('T-55', 0, 0)) }) }, 'ENSEMBLE_FULL'],
  ];
  const read = readTemplates(JSON.stringify({ format: 'dcs-mission-generator-templates-v2',
    templates: [...broken.map(([one]) => one), ensemble] }), tables);
  assert.deepEqual(read.templates, [ensemble]);
  assert.deepEqual(read.broken.map(({ reason }) => reason.code), broken.map(([, code]) => code));
});

test('in the lists, an ensemble shows all of its units, whatever group they are in', () => {
  const shown = asTemplate(ensemble), { units } = workOut(shown, { year, side: 'red' }, tables);
  assert.deepEqual([shown.role, shown.ensemble, units.map(({ category }) => category)],
    ['ensemble', ensemble, ['vehicle', 'vehicle', 'static']]);
});
