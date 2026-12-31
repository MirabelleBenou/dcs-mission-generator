/** What stands on a ship is seen on its deck, not in its hull. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { runOperation } from '../../../../src/core/ops/registry.js';
import { Ground } from '../../../../src/ui/view3d/ground.js';
import { unitsOnTable } from '../../../../src/ui/view3d/units.js';
import { handMadeTerrain, smallMission, tables } from '../../core/helpers.js';

test('the four aircraft of a carrier stand on its deck, each in its place', async () => {
  const terrain = handMadeTerrain(), pos = { x: -340000, y: 0 };
  let state = await smallMission();
  const run = (name, input) => {
    const result = runOperation({ state, terrain, tables }, name, input);
    state = result.state;
    return result;
  };
  const { unitIds: [padId] } = run('add_ships', { side: 'blue', country: 'USA', pos, units: [{ type: 'Stennis' }] });
  const hornets = { side: 'blue', country: 'USA', type: 'FA-18C_hornet', count: 4, start: 'parkingCold', padId, player: false };
  const { groupId } = run('add_flight', hornets);
  const flat = new Ground({ heightOf: () => 0, quality: () => null }), seen = unitsOnTable(state, tables, pos, flat);
  const deck = seen.filter(one => one.group.id === groupId), ship = seen.find(one => one.id === padId);
  assert.equal(deck.length, 4);
  for (const one of deck) assert.ok(one.y - ship.y > 15 && one.y - ship.y < ship.shape.heightM, `${one.y - ship.y} m above the sea`);
  assert.equal(new Set(deck.map(one => `${Math.round(one.x)} ${Math.round(one.z)}`)).size, 4);
});
