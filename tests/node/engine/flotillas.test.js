/** The flotillas: what each is in a given year, and that the core takes them as they come out. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTables } from '../../../src/core/tables.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groupById } from '../../../src/core/views.js';
import { LEVELS, resolveTemplate, templateInput } from '../../../src/engine/templates.js';
import { handMadeTerrain, smallMission } from '../core/helpers.js';

const tables = loadTables(), terrain = handMadeTerrain(), { templates } = tables.flotillas;
const SEA = { x: -360000, y: 0 };
const sideOf = ({ family }) => (family === 'nato' ? 'blue' : 'red');
const typesOf = (id, year, level = 'normal') => {
  const template = templates.find((one) => one.id === id);
  return resolveTemplate(id, { year, level, side: sideOf(template) }, tables).units.map(({ type }) => type);
};

test('the carrier is that of the year: the Forrestal before 1990, then the Nimitz class', () => {
  const first = (year) => typesOf('nato-carrier-group', year)[0];
  assert.deepEqual([1972, 1989, 1990, 1993, 1996, 2005].map(first),
    ['Forrestal', 'Forrestal', 'CVN_72', 'CVN_73', 'Stennis', 'CVN_75']);
  assert.deepEqual(typesOf('nato-carrier-group', 2005),
    ['CVN_75', 'TICONDEROG', 'USS_Arleigh_Burke_IIa', 'USS_Arleigh_Burke_IIa', 'PERRY']);
  assert.deepEqual(typesOf('nato-carrier-group', 1960), ['Forrestal']);
  assert.deepEqual(typesOf('east-carrier-group', 1995), ['KUZNECOW', 'MOSCOW', 'NEUSTRASH', 'REZKY']);
  assert.deepEqual([...new Set(typesOf('east-patrol', 1970))], ['Type_021_1']);
});

test('each flotilla is put at each level, sails on, and its first ship leads', async () => {
  for (const template of templates) {
    for (const level of LEVELS) {
      const side = sideOf(template), resolved = resolveTemplate(template.id, { year: 1995, level, side, ...SEA, headingDeg: 180 }, tables),
        route = [{ pos: { x: SEA.x - 60000, y: 0 }, speedKmh: resolved.speedKmh }];
      const input = templateInput(resolved, { side, name: 'Fleet', route });
      const { state, groupIds, unitIds } = runOperation({ state: await smallMission(), terrain, tables }, 'place_template', input);
      const group = groupById(state, groupIds[0]);
      assert.deepEqual([group.category, groupIds.length, group.units.length], ['ship', 1, unitIds.length], `${template.id} ${level}`);
      assert.deepEqual([group.units[0].x, group.units[0].y], [resolved.units[0].x, resolved.units[0].y]);
      assert.equal(Math.round(group.route[1].speedKmh), template.speedKmh);
      assert.ok(template.levels[level].asks.fr && template.levels[level].asks.en);
    }
  }
});

test('the words of the flotillas keep the rules of the French ones', () => {
  const said = templates.flatMap(({ name, real, levels, layouts }) => [name.fr, real.fr, ...LEVELS.map((level) => levels[level].asks.fr),
    ...layouts.map((layout) => layout.name.fr)]);
  for (const text of said) assert.ok(!/['][a-z]|[^\u202f][;:!?]/.test(text), text);
});
