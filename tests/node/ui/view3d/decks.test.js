/** What stands on a ship is seen on its deck, not in its hull. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { runOperation } from '../../../../src/core/ops/registry.js';
import { Ground } from '../../../../src/ui/view3d/ground.js';
import { footOf, unitsOnTable } from '../../../../src/ui/view3d/units.js';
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

/** A mission with a ship at sea, what is run on it, and what the view shows of it. */
async function atSea(type) {
  const terrain = handMadeTerrain(), pos = { x: -340000, y: 0 }, known = new WeakMap();
  let state = await smallMission();
  const run = (name, input) => {
    const result = runOperation({ state, terrain, tables }, name, input);
    state = result.state;
    return result;
  };
  const { unitIds: [padId] } = run('add_ships', { side: 'blue', country: 'USA', pos, units: [{ type }] });
  const flat = new Ground({ heightOf: () => 0, quality: () => null });
  return { run, padId, shown: () => unitsOnTable(state, tables, pos, flat, known) };
}

test('two flights on one ship have places of their own, those where DCS is expected to put them, and none hangs over the sea', async () => {
  const { run, padId, shown } = await atSea('Stennis'), ids = [], { plane } = tables.decks.plans.find(one => one.types[0] === 'Stennis');
  const flight = { side: 'blue', country: 'USA', type: 'FA-18C_hornet', count: 4, start: 'parkingCold', padId, player: false };
  for (let i = 1; i <= 4; i++) {
    ids.push(run('add_flight', { ...flight, start: i > 1 ? 'runway' : flight.start }).groupId);
    const seen = shown(), deck = seen.filter(one => ids.includes(one.group.id)), { x, z, shape } = seen.find(one => one.id === padId);
    assert.equal(deck.length, 4 * i);
    assert.equal(new Set(deck.map(one => `${Math.round(one.x)} ${Math.round(one.z)}`)).size, 4 * i, `${i} flights`);
    // the first flight is parked, the places of its planes are known; the others leave from the catapults, and nobody knows where
    const parked = deck.filter(({ group }) => group.route[0].type === 'parkingCold');
    for (const [k, one] of parked.entries()) {
      const [, ahead, right] = plane[k], from = Math.hypot(one.x - x, one.z - z);
      assert.ok(Math.abs(from - Math.hypot(ahead, right)) < 0.01, `${plane[k][0]}: ${from}`);
    }
    for (const [k, one] of deck.entries()) {
      const near = deck.slice(k + 1).filter(other => !(parked.includes(one) && parked.includes(other))
        && Math.hypot(one.x - other.x, one.z - other.z) <= 20);
      assert.deepEqual(near.map(({ id }) => id), [], `${i} flights: ${one.id}`);
      assert.ok(Math.hypot(one.x - x, one.z - z) < 0.45 * 2 * shape.radiusM, `${one.id} is over the sea`);
    }
  }
  run('delete_objects', { refs: [{ kind: 'group', id: ids.shift() }], evenIfReferenced: true });
  assert.equal(new Set(shown().filter(one => ids.includes(one.group.id)).map(({ x, z }) => `${Math.round(x)} ${Math.round(z)}`)).size, 12);
});

test('a relief that is stretched leaves the aircraft on the deck, and lifts what stands on the ground', async () => {
  const { run, padId, shown } = await atSea('Stennis');
  const hornets = { side: 'blue', country: 'USA', type: 'FA-18C_hornet', count: 2, start: 'parkingCold', padId, player: false };
  const { groupId } = run('add_flight', hornets), seen = shown(), ship = seen.find(one => one.id === padId);
  for (const one of seen.filter(({ group }) => group.id === groupId)) {
    assert.ok(one.deckM > 15);
    for (const stretch of [1, 1.5, 2]) assert.ok(Math.abs(footOf(one, stretch) - footOf(ship, stretch) - one.deckM) < 0.001, `${stretch}`);
  }
  assert.equal(footOf({ y: 120, deckM: 0 }, 2), 240);
});
