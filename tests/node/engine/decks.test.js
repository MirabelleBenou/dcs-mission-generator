/** A carrier that the author has put is a base of its side, for the planes that go on a deck; the draw puts none. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { deckId } from '../../../src/engine/decks.js';
import { THEATRE, blank, orderWith, play, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

/** Off the coast, where the sea is open to the north: the eastern Mediterranean, the Baltic, the Black Sea, the Gulf of Oman. */
const SEA = { Syria: { x: 20000, y: -60000 }, GermanyCW: { x: 60000, y: -378000 }, Caucasus: { x: -150000, y: 370000 },
  PersianGulf: { x: -107000, y: 66000 } }[THEATRE];
const carrier = { side: 'blue', country: 'USA', pos: SEA, units: [{ type: 'Stennis' }], route: [{ pos: { x: SEA.x + 40000, y: SEA.y } }] };
const atSea = () => {
  const { state, unitIds: [ship] } = runOperation({ state: blank(), terrain, tables }, 'add_ships', carrier);
  return { state, ship };
};
const flightsOf = (state) => groups(state).filter(({ players }) => players > 0);
const orderFor = (type, seed, more = {}) => orderWith({ genre: 'strike', seed, players: { flights: [{ type, count: 2, ...more }] } });

test('a Hornet leaves from the carrier and comes back to it, at the next draw too', () => {
  const { state, ship } = atSea();
  const { after, result } = play(orderFor('FA-18C_hornet', 'deck1'), terrain, state);
  assert.ok(result.summary, JSON.stringify(result.refused));
  const [flight] = flightsOf(after);
  assert.deepEqual([flight.route[0].padUnitId, flight.route.at(-1).padUnitId, flight.route.at(-1).type], [ship, ship, 'land']);
  assert.equal(result.summary.base.airfieldId, deckId(ship));
  const again = play(orderFor('FA-18C_hornet', 'deck2'), terrain, after);
  assert.deepEqual(flightsOf(again.after).map(({ route }) => route[0].padUnitId), [ship]);
});

test('a carrier that is chosen for a flight is its base; one that its type cannot use is not one', () => {
  const { state, ship } = atSea();
  const chosen = play(orderFor('FA-18C_hornet', 'deck3', { airfieldId: deckId(ship) }), terrain, state);
  assert.equal(flightsOf(chosen.after)[0].route[0].padUnitId, ship);
  for (const type of ['F-16C_50', 'Mi-24P']) {
    const { after } = play(orderFor(type, `deck-${type}`), terrain, state);
    flightsOf(after).forEach(({ route }) => assert.notEqual(route[0].padUnitId, ship, type));
  }
});

test('the draw puts no ship of its own', () => {
  const { after } = play(orderFor('FA-18C_hornet', 'deck4'), terrain, blank());
  assert.ok(!groups(after).some(({ category }) => category === 'ship'));
});
