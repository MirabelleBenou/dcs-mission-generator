import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadTables } from '../../../src/core/tables.js';
import { canSuppress, cruiseKmh, rangeOf, threatBudget, threatPoints } from '../../../src/engine/budget.js';
import { chooseForce } from '../../../src/engine/force.js';
import { createRandom } from '../../../src/engine/random.js';
import { resolverFor } from '../../../src/engine/templates.js';

const tables = loadTables();
const flight = (type, count) => ({ type, count });

test('the budget is the weight of the aircraft times the difficulty', () => {
  assert.equal(threatBudget([flight('Mi-24P', 4)], {}, 'normal', tables), 12);
  assert.equal(threatBudget([flight('Mi-24P', 4)], {}, 'easy', tables), 8);
  assert.equal(threatBudget([flight('F-4E-45MC', 2), flight('Mi-24P', 4)], {}, 'hard', tables), 28);
});

test('the aircraft we weigh are those that a player can fly', () => {
  const flyable = Object.entries(tables.aircraft.types).filter(([, info]) => info.task).map(([type, info]) => [type, info.helicopter]);
  const weighed = Object.entries(tables.threatWeights.aircraft).map(([type, facts]) => [type, facts.category === 'helicopter']);
  assert.deepEqual(new Map(weighed), new Map(flyable));
});

test('without a flight, the expected players make the budget', () => {
  assert.equal(threatBudget([], { expected: 6, kind: 'helicopter' }, 'normal', tables), 18);
  assert.equal(threatBudget([], { expected: 6, kind: 'plane' }, 'normal', tables), 27);
});

test('the slowest flight sets the pace, and only some types can take on a radar site', () => {
  assert.equal(cruiseKmh([flight('F-4E-45MC', 2), flight('Mi-24P', 2)], {}, tables), 220);
  assert.equal(canSuppress([flight('Mi-24P', 4)], {}, tables), false);
  assert.equal(canSuppress([flight('Mi-24P', 4), flight('F-4E-45MC', 2)], {}, tables), true);
});

test('points and range come from the weapons, not from the trucks', () => {
  const truck = [{ type: 'Ural-375' }];
  assert.equal(threatPoints(truck, 'hard', tables), 0);
  assert.equal(rangeOf(truck, tables), 0);
  assert.equal(rangeOf([{ type: 'Kub 1S91 str' }], tables), 0, 'a radar alone fires nothing');
  assert.equal(rangeOf([{ type: 'Kub 1S91 str' }, { type: 'Kub 2P25 ln' }], tables), 25000);
});

test('the enemy never spends more than it has, and draws no long range site', () => {
  for (const side of ['red', 'blue']) {
    for (const period of ['coldWar', 'modern']) {
      for (const difficulty of ['easy', 'normal', 'hard']) {
        for (let left = 0; left <= 60; left++) {
          const year = period === 'modern' ? 2008 : 1985;
          const family = side === 'red' ? 'east' : 'nato';
          const means = { side, family, period, year, difficulty, tables, resolve: resolverFor({ year, side }, tables) };
          const extras = { fighters: true, patrols: true };
          const nothingThere = { units: 0, covering: [], filled: new Set() };
          const need = { kind: 'depot', left, aircraft: 1 + left % 32, canSuppress: true, extras, ...nothingThere };
          const force = chooseForce(createRandom('force', left), need, means);
          const spent = force.groups.flatMap((g) => [g, ...(g.guard || [])]).reduce((sum, g) => sum + g.points, 0) + force.fighters * 2;
          assert.ok(spent <= left, `${side} ${period} ${difficulty}: ${spent} of ${left}`);
          assert.ok(force.groups.every((g) => !/sa2|sa10|patriot/.test(g.templateId)));
          const sites = force.groups.filter((g) => g.slot === 'medium' || g.slot === 'short');
          if (difficulty === 'easy') assert.deepEqual(sites, [], 'no radar site when it is easy');
        }
      }
    }
  }
});
