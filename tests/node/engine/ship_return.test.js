/** A flight that comes back to a ship under way is told where that will be: its point follows when somebody sends the flight later. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groups } from '../../../src/core/views.js';
import { deckId } from '../../../src/engine/decks.js';
import { apply, blank, inSlot, orderWith, play, tables } from './mission_kit.js';
import { syria } from './syria.js';

const SEA = { x: 20000, y: -60000 }, SHIP_KMH = 30;
const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Where a ship that goes straight on, and stops at the end of its way, is at an hour. */
function shipAt({ route: [from, to] }, atS) {
  const share = Math.min(1, atS * to.speedKmh / 3.6 / metres(from, to));
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
}

test('sent half an hour later, helicopters find their ship where it is then, and keep their time over the objective', () => {
  const made = runOperation({ state: blank(), terrain: syria, tables }, 'add_ships', { side: 'blue', country: 'USA', pos: SEA,
    units: [{ type: 'LHA_Tarawa' }], route: [{ pos: { x: SEA.x + 40000, y: SEA.y }, speedKmh: SHIP_KMH }] });
  const order = orderWith({ seed: 'sea', players: { flights: [{ type: 'UH-1H', count: 4, airfieldId: deckId(made.unitIds[0]) }] } });
  const { after } = play(order, syria, made.state), [{ id }] = inSlot(after, 'flight1');
  const sent = (input) => apply(after, [{ op: 'set_start', input: { groupId: id, start: 'parkingCold', ...input } }], syria);
  const pointsIn = (state) => {
    const { route } = groups(state).find((g) => g.id === id), ship = groups(state).find((g) => g.category === 'ship');
    const [over, back] = ['OBJ', 'SHIP'].map((name) => route.find((p) => p.name === name));
    assert.ok(metres(back, shipAt(ship, back.etaS)) < 50, `${Math.round(metres(back, shipAt(ship, back.etaS)))} m from it`);
    return { overS: over.etaS, backS: back.etaS };
  };
  const [then, later] = [after, sent({ startS: 1800 })].map(pointsIn);
  assert.ok(Math.abs(later.overS - then.overS - 1800) < 2);
  // the ship has gone on: the way back is a little longer or shorter, and the fifteen minutes over the objective are all there
  assert.ok(Math.abs((later.backS - later.overS) - (then.backS - then.overS)) < 120, `${later.backS - later.overS}`);
  assert.deepEqual(pointsIn(sent({ start: 'parkingHot' })), then, 'started hot, nothing moves');
});
