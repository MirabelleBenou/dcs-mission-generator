/** A hostile flotilla, or a mobile battery, that is under way: said at each level of what the players know, never « none is reported ». */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { loadTables } from '../../../src/core/tables.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { exportLayers } from '../../../src/export/layers.js';
import { handMadeTerrain, smallMission } from '../core/helpers.js';

const tables = loadTables(), terrain = handMadeTerrain();
const SHIPS = { add: 'add_ships', country: 'Russia', type: 'MOSCOW', label: /Croiseur Moskva/, x: -340000, y: 0 };
const BATTERY = { add: 'add_group', country: 'Russia', type: 'Tor 9A331', label: /SA-15/, x: 0, y: 0 };

async function underWay({ add, country, type, x, y }, { hidden } = {}) {
  let state = await smallMission();
  const run = (name, input) => {
    const result = runOperation({ state, terrain, tables }, name, input);
    state = result.state;
    return result;
  };
  const { groupId } = run(add, { side: 'red', country, pos: { x, y }, units: [{ type }] });
  run('set_route', { groupId, points: [{ pos: { x, y: y + 20000 }, speedKmh: 33 }] });
  if (hidden) run('set_group', { groupId, hiddenOnMap: true });
  return state;
}
const enemyText = (state, intel) => writeBriefing(state, { lang: 'fr', intel, terrain }).sections
  .find(({ id }) => id === 'enemy').lines.map(({ text }) => text).join('\n');
const QUIET = /Aucune défense/;

for (const thing of [SHIPS, BATTERY]) {
  const knots = thing === SHIPS ? /Cap 090° à 18\s?nœuds/ : /Cap 090° à 33\s?km\/h/;
  for (const intel of ['known', 'exact'])
    test(`${thing.type} under way is told at « ${intel} »`, async () => {
      const text = enemyText(await underWay(thing), intel);
      assert.match(text, thing.label);
      assert.match(text, /Portée/);
      assert.match(text, knots);
      assert.doesNotMatch(text, QUIET);
    });

  test(`nothing of ${thing.type} under way is told at « none »`, async () => {
    const state = await underWay(thing), text = enemyText(state, 'none');
    assert.doesNotMatch(text, thing.label);
    assert.doesNotMatch(text, QUIET);
    assert.doesNotMatch(text, /Cap \d/);
    assert.match(text, /n’est pas renseigné/);
    assert.doesNotMatch(JSON.stringify(exportLayers(state, { terrain, intel: 'none' })), thing.label);
  });

  test(`a hidden ${thing.type} under way stays hidden at « known »`, async () => {
    const state = await underWay(thing, { hidden: true });
    assert.doesNotMatch(enemyText(state, 'known'), thing.label);
    assert.doesNotMatch(enemyText(state, 'known'), /Cap \d/);
    assert.doesNotMatch(JSON.stringify(exportLayers(state, { terrain, intel: 'known' })), thing.label);
  });
}
