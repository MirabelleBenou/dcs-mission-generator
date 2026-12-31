/** A ship with a single platform, the escort that is offered, and the years of those that serve the others. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { check } from '../../../src/core/checks.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { escortTypes } from '../../../src/core/ops/support.js';
import { supportInput } from '../../../src/core/support-place.js';
import { PATROL_TYPES } from '../../../src/core/patrols.js';
import { groupById } from '../../../src/core/views.js';
import { handMadeTerrain, smallMission, tables } from './helpers.js';

const terrain = handMadeTerrain();
const SEA = { x: -340000, y: 0 };

async function aMission() {
  const box = { state: await smallMission() };
  box.does = (name, input) => {
    const result = runOperation({ state: box.state, tables, terrain }, name, input);
    box.state = result.state;
    return result;
  };
  box.puts = (wanted) => box.does('add_support', supportInput({ state: box.state, tables, terrain }, wanted));
  return box;
}

test('a frigate takes no more helicopters than it holds', async () => {
  const box = await aMission();
  const { unitIds: [padId] } = box.does('add_ships', { side: 'blue', country: 'USA', pos: SEA, units: [{ type: 'PERRY' }] });
  const flight = { side: 'blue', country: 'USA', type: 'UH-1H', player: true, start: 'parkingCold', padId,
    route: [{ pos: { x: -330000, y: 30000 } }] };
  assert.throws(() => box.does('add_flight', { ...flight, count: 4 }), { code: 'NO_ROOM_ON_PAD' });
  box.does('add_flight', { ...flight, count: 2 });
  assert.throws(() => box.does('add_flight', { ...flight, count: 1 }), { code: 'NO_ROOM_ON_PAD' });
});

test('the escort of a tanker is a fighter of the air patrols, of its year', async () => {
  const box = await aMission(), at = (x, y) => ({ x, y });
  const { groupId } = box.puts({ side: 'blue', kind: 'tanker', from: at(50000, 100000), to: at(50000, 160000) });
  const tanker = groupById(box.state, groupId), patrols = Object.values(PATROL_TYPES.nato).flat();
  for (const country of [tanker.country, 'CJTF Blue', 'USA']) {
    const [first] = escortTypes({ state: box.state, tables }, { side: 'blue', country });
    assert.ok(patrols.includes(first.type), `${country}: ${first.type}`);
  }
});

test('the years of a radar aircraft are known', async () => {
  const box = await aMission(), at = (x, y) => ({ x, y });
  box.puts({ side: 'blue', kind: 'awacs', from: at(50000, 100000), to: at(50000, 160000) });
  const found = check(box.state, { terrain, tables }).find(({ code }) => code === 'TOO_RECENT');
  assert.ok(!JSON.stringify(found.params).includes('E-3A'), JSON.stringify(found));
});
