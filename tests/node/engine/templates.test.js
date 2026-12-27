import assert from 'node:assert/strict';
import { test } from 'node:test';
import { typeInfo } from '../../../src/core/tables.js';
import { groups } from '../../../src/core/views.js';
import { LEVELS, inUse, resolveTemplate, templateInput, typeInYear } from '../../../src/engine/templates.js';
import { flatland } from './flatland.js';
import { apply, blank, tables } from './mission_kit.js';

const { templates, sites } = tables.templates;
const YEARS = [1961, 1968, 1975, 1985, 1991, 2005, 2024];
const PADS = new Set(['Invisible FARP']);

function* everyState() {
  for (const template of [...templates, ...sites]) {
    for (const year of YEARS.filter((y) => inUse(template, y))) {
      for (const layout of template.layouts) {
        const levels = LEVELS.map((level) => resolveTemplate(template.id, { level, layout: layout.id, year, side: 'red' }, tables));
        yield { template, year, layout: layout.id, levels };
      }
    }
  }
}

test('every template gives known types, in service that year, at least 8 m apart', () => {
  for (const { template, year, levels } of everyState()) {
    levels.forEach(({ units }) => units.forEach((u, i) => {
      const parkedHelicopter = u.category === 'static' && typeInfo(tables, 'helicopter', u.type);
      assert.ok(typeInfo(tables, u.category, u.type) || parkedHelicopter, `${template.id}: ${u.type} is unknown`);
      const service = tables.serviceYears.vehicles[u.type];
      if (u.category === 'vehicle') assert.ok(service && service[0] <= year, `${template.id}: ${u.type} in ${year}`);
      units.slice(0, i).filter((o) => !PADS.has(o.type) && !PADS.has(u.type))
        .forEach((o) => assert.ok(Math.hypot(o.x - u.x, o.y - u.y) >= 7.9, `${template.id}: ${u.type} on ${o.type}`));
    }));
  }
});

test('a harder level holds the easier one, and never costs less', () => {
  for (const { template, levels } of everyState()) {
    const places = levels.map(({ units }) => new Set(units.map((u) => `${u.type} ${u.x} ${u.y}`)));
    assert.ok([...places[0]].every((p) => places[1].has(p)) && [...places[1]].every((p) => places[2].has(p)), template.id);
    assert.ok(levels[0].threatPoints <= levels[1].threatPoints && levels[1].threatPoints <= levels[2].threatPoints, template.id);
  }
});

test('names and sentences exist in both languages', () => {
  const texts = templates.flatMap((t) => [t.name, t.real, ...t.layouts.map((l) => l.name), ...LEVELS.map((l) => t.levels[l].asks)]);
  [...texts, ...sites.map((s) => s.name)].forEach((text) => assert.ok(text.fr && text.en, JSON.stringify(text)));
});

test('every layout says where its spacing comes from', () => {
  [...templates, ...sites].forEach((t) => t.layouts.forEach((l) => {
    assert.ok(l.spacingFrom.length && l.spacingFrom.every((s) => ['measured', 'read', 'assumed'].includes(s)), t.id);
  }));
});

test('a group turns with its heading: forward goes where it looks, right to its right', () => {
  const at = (headingDeg) => resolveTemplate('east-sa6', { level: 'easy', year: 1985, side: 'red', headingDeg, x: 1000, y: 2000 }, tables);
  const [north, east] = [at(0), at(90)];
  north.units.forEach((u, i) => {
    assert.ok(Math.abs(east.units[i].x - (1000 - (u.y - 2000))) < 0.02 && Math.abs(east.units[i].y - (2000 + (u.x - 1000))) < 0.02);
    assert.equal(east.units[i].headingDeg, (u.headingDeg + 90) % 360);
  });
});

test('a column comes front first', () => {
  const { units } = resolveTemplate('east-convoy', { level: 'hard', year: 1985, side: 'red' }, tables);
  units.slice(1).forEach((u, i) => assert.ok(u.x < units[i].x));
});

test('the year chooses the equipment', () => {
  const tankOf = (year) => resolveTemplate('east-tanks', { level: 'easy', year, side: 'red' }, tables).units[0].type;
  assert.deepEqual([1970, 1980, 1990].map(tankOf), ['T-55', 'T62M', 'T-72B']);
  assert.equal(typeInYear('SA-18 Igla manpad', 1970, [], tables), null);
  assert.equal(typeInYear('Vulcan', 2005, [], tables), 'M1097 Avenger');
});

test('a country without a type gets its equivalent; without any, the group goes to the joint task force of its side', () => {
  const owned = (country) => new Set(tables.countries.countries[country].vehicles.map((i) => tables.countries.vehicles[i]));
  const everyone = Object.keys(tables.countries.countries);
  const postOf = (country) => resolveTemplate('east-command-post', { year: 1985, side: 'red', country }, tables);
  const results = everyone.map((country) => ({ country, got: postOf(country) }));
  results.forEach(({ country, got }) => {
    if (got.country !== country) assert.equal(got.country, 'CJTF Red');
    else got.units.filter((u) => u.category === 'vehicle').forEach((u) => assert.ok(owned(country).has(u.type), `${country} ${u.type}`));
  });
  assert.ok(results.some(({ country, got }) => got.country === country) && results.some(({ country, got }) => got.country !== country));
});

test('a template placed by hand goes through the core: every one, at every level', () => {
  const anywhere = { ...flatland, ground: () => 'free' };
  for (const { template, year, levels } of everyState()) {
    if (year !== 1985) continue;
    levels.forEach((resolved) => {
      const op = { op: 'place_template', input: templateInput(resolved, { side: 'red', name: 'Hand' }) };
      const placed = groups(apply(blank(), [op], anywhere));
      assert.equal(placed.reduce((sum, g) => sum + g.units.length, 0), resolved.units.length, template.id);
      assert.equal(placed.reduce((sum, g) => sum + g.meta.threatPoints, 0), resolved.threatPoints, template.id);
    });
  }
});

test('an unknown template is an error', () => {
  assert.throws(() => resolveTemplate('nothing', { year: 1985, side: 'red' }, tables), /unknown template/);
});
