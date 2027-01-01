import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadTables } from '../../../../src/core/tables.js';
import { emptyTemplate } from '../../../../src/core/templates-own.js';
import { everyEnsemble } from '../../../../src/engine/ensembles.js';
import { everyTemplate, inUse } from '../../../../src/engine/templates.js';
import { useLanguage } from '../../../../src/ui/i18n.js';
import { filtered, rolesOf, templatesOf } from '../../../../src/ui/panels/templates/filters.js';
import { footprintOf } from '../../../../src/ui/panels/templates/footprint.js';

const tables = loadTables(), any = { period: 'year', year: 1985, role: '', text: '' };
useLanguage('fr', JSON.parse(readFileSync(new URL('../../../../src/i18n/fr.json', import.meta.url), 'utf8')));

const mine = { ...emptyTemplate({ id: 'own-1', name: 'Dépôt à moi' }),
  units: [{ type: 'T-55', part: 'site', ahead: 0, right: 0, headingDeg: 0 },
    { type: 'Warehouse', part: 'static', ahead: 40, right: 0, headingDeg: 0 }] };
const idsOf = (family, wanted) => filtered(templatesOf(family, tables, [mine]), { ...any, ...wanted }, tables).map(({ id }) => id);

test('each template is of one side, and in the list of a year when it was in service', () => {
  const all = [...everyTemplate(tables), ...everyEnsemble(tables)];
  const listed = [...templatesOf('east', tables, []), ...templatesOf('nato', tables, [])];
  assert.deepEqual(new Set(listed), new Set(all));
  for (const year of [1961, 1985, 2024]) {
    const shown = [...idsOf('east', { year }), ...idsOf('nato', { year })];
    assert.deepEqual(shown.toSorted(), all.filter(template => inUse(template, year)).map(({ id }) => id).toSorted());
  }
});

test('each period and each role leaves something, and nothing of another one', () => {
  for (const family of ['east', 'nato']) {
    for (const period of ['coldWar', 'modern']) assert.ok(idsOf(family, { period }).length);
    for (const role of rolesOf(templatesOf(family, tables, []))) {
      const found = filtered(templatesOf(family, tables, []), { ...any, period: 'coldWar', role }, tables)
        .concat(filtered(templatesOf(family, tables, []), { ...any, period: 'modern', role }, tables));
      assert.ok(found.length && found.every(template => template.role === role), `${family} ${role}`);
    }
  }
});

test('a search needs all its words, in any case and without accents, in the name, the role or the vehicles', () => {
  assert.ok(idsOf('east', { text: 'sa-8' }).includes('east-sa8'));
  assert.ok(idsOf('east', { text: ' T-72  ' }).length);
  assert.deepEqual(idsOf('own', { text: 'depot' }), ['own-1']);
  assert.deepEqual(idsOf('own', { text: 'DÉPÔT t-55' }), ['own-1']);
  assert.deepEqual(idsOf('own', { text: 'depot leopard' }), []);
});

test('the year of the mission takes nothing away from those of the user', () => {
  assert.deepEqual(idsOf('own', { year: 1950 }), ['own-1']);
});

test('a footprint has the length and the width of the vehicle, its front to the top', () => {
  const { points } = footprintOf(tables, 'vehicle', 'T-72B');
  const sizeOf = i => Math.max(...points.map(point => point[i])) - Math.min(...points.map(point => point[i]));
  const [width, length] = [sizeOf(0), sizeOf(1)];
  assert.ok(width > 3 && width < 4.5 && length > 6 && length < 11, `${width} by ${length}`);
});
