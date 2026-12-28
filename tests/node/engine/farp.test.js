/** Helicopters whose airfields are all too far: a forward pad is proposed, never placed unasked, and behaves as any other base. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { flatland } from './flatland.js';
import { apply, blank, inSlot, orderWith, play } from './mission_kit.js';

const HINDS = { type: 'Mi-24P', count: 4 };
const HUEYS = { type: 'UH-1H', count: 2 };
const PHANTOMS = { type: 'F-4E-45MC', count: 2, role: 'cap' };
/** All that we hold is in the south, and what is asked in the north. */
const far = apply(blank(), flatland.airfields.map((a) => (
  { op: 'set_airbase', input: { airbaseId: a.id, side: a.name === 'South' ? 'blue' : 'red' } })), flatland);
const order = (players, changes) => orderWith({ sessionMin: 90, objective: { near: { x: 60000, y: 20000 } }, ...changes,
  players: { flights: [HINDS, HUEYS], ...players } });
const codes = ({ refused }) => refused.map((r) => r.code);
const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('a forward pad is proposed when no airfield is near enough, for helicopters alone, and nothing is placed', () => {
  const { after, result } = play(order(), flatland, far);
  assert.deepEqual(codes(result).slice(0, 2), ['TOO_FAR_FOR_SESSION', 'FARP_POSSIBLE']);
  assert.deepEqual(inSlot(after, 'farp'), []);
  assert.ok(!codes(play(order({ flights: [PHANTOMS] }), flatland, far).result).includes('FARP_POSSIBLE'));
  const near = play(order({ farp: true }), flatland);
  assert.deepEqual([inSlot(near.after, 'farp'), codes(near.result)], [[], []], 'where an airfield will do, ticking it changes nothing');
});

test('ticked, it stands behind our lines with its trucks: the first flight on it, the next beside it, everybody home in time', () => {
  for (const genre of ['strike', 'support', 'interdiction', 'airDefence']) for (const sessionMin of [60, 90]) {
    const { after, result } = play(order({ farp: true }, { genre, sessionMin }), flatland, far);
    assert.deepEqual(codes(result).filter((code) => /^(TOO_FAR|FARP|NO_PLACE)/.test(code)), []);
    const [pad, trucks] = inSlot(after, 'farp').sort((a, b) => a.units.length - b.units.length);
    assert.equal(pad.units[0].type, 'FARP');
    assert.ok(trucks.units.length >= 3 && metres(pad, trucks) < 150);
    const { x, y } = result.summary.objective;
    assert.ok(metres(pad, { x, y }) > 25000 && metres(pad, { x, y }) < 60000, `${Math.round(metres(pad, { x, y }))} m`);
    const [hinds, hueys] = ['flight1', 'flight2'].map((slot) => inSlot(after, slot)[0]);
    assert.deepEqual([hinds.route[0], hinds.route.at(-1)].map((p) => p.padUnitId), [pad.units[0].id, pad.units[0].id]);
    assert.ok(hueys.route[0].type === 'groundCold' && metres(hueys, pad) < 500);
  }
});

test('the next draw takes it away with the flights; one that is locked on it keeps it, and one that was equipped moves to the next', () => {
  const { after } = play(order({ farp: true }), flatland, far);
  const [hinds] = inSlot(after, 'flight1');
  const pads = (state) => groups(state).filter((g) => g.units[0].type === 'FARP');
  assert.equal(pads(play(order({ farp: true }, { seed: 'other' }), flatland, after).after).length, 1);
  const again = (input) => play(order({ farp: true, flights: [{ groupId: hinds.id }] }, { seed: 'other' }), flatland,
    apply(after, [{ op: 'set_group', input: { groupId: hinds.id, ...input } }], flatland)).after;
  const standsOn = (state) => pads(state).find((g) => g.units[0].id === groups(state).find((g2) => g2.id === hinds.id).route[0].padUnitId);
  assert.equal(standsOn(again({ locked: true })).name, 'FARP-01');
  const moved = again({ name: 'Hammer' });
  assert.equal(pads(moved).length, 1);
  assert.ok(standsOn(moved) && metres(standsOn(moved), pads(after)[0]) > 100);
});
