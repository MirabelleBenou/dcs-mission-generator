/** An armed ship of the other side is a threat like a site on the ground, for every reader. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { loadTables } from '../../../src/core/tables.js';
import { groupById } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { exportLayers } from '../../../src/export/layers.js';
import { threatRange } from '../../../src/ui/map/things.js';
import { handMadeTerrain, smallMission } from '../core/helpers.js';

const tables = loadTables(), terrain = handMadeTerrain();

async function withCruiser() {
  let state = await smallMission();
  const run = (name, input) => {
    const result = runOperation({ state, terrain, tables }, name, input);
    state = result.state;
    return result;
  };
  const { groupId } = run('add_ships', { side: 'red', country: 'Russia', pos: { x: -340000, y: 0 }, units: [{ type: 'MOSCOW' }] });
  return { state, groupId };
}
const enemyText = (state, intel) => writeBriefing(state, { lang: 'fr', intel, terrain }).sections
  .find(({ id }) => id === 'enemy').lines.map(({ text }) => text).join('\n');

test('the checks know the ships', async () => {
  const { state } = await withCruiser();
  const unknown = check(state, { terrain, tables }).filter(({ params }) => params.types?.includes('MOSCOW')).map(({ code }) => code);
  assert.deepEqual(unknown, []);
});

test('the map draws the reach of an armed ship', async () => {
  const { state, groupId } = await withCruiser();
  assert.equal(threatRange(groupById(state, groupId), tables), tables.ships.types.MOSCOW.rangeM);
});

test('the briefing tells the ship as it tells a site', async () => {
  const { state } = await withCruiser();
  assert.match(enemyText(state, 'exact'), /Navire Croiseur Moskva.*Portée/);
  assert.match(enemyText(state, 'known'), /Croiseur Moskva/);
  assert.doesNotMatch(enemyText(state, 'none'), /Moskva/);
});

test('the layers of Mission Plan name the ship', async () => {
  const { state } = await withCruiser();
  assert.match(JSON.stringify(exportLayers(state, { terrain, intel: 'exact' })), /Croiseur Moskva/);
});
