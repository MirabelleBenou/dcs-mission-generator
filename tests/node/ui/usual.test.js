/** What was flown last on the device: what comes back, and what a device that keeps nothing does. */
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { freshOrder } from '../../../src/ui/panels/asked.js';
import { keepUsual, noteUsual, usual, withUsual } from '../../../src/ui/panels/usual.js';

const kept = new Map();
const device = { getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => kept.set(key, text) };
beforeEach(() => {
  kept.clear();
  globalThis.localStorage = device;
  keepUsual({ flight: undefined, side: undefined, period: undefined, kind: undefined });
});

const VIGGEN = { type: 'AJS37', count: 3, role: 'strike' };
const chosen = { ...freshOrder(), side: 'red', period: 'modern', flights: [{ ...VIGGEN, airfieldId: 7, placed: 4 }] };

test('the first time nothing is there; then what was chosen last comes back, and not where it left from', () => {
  assert.deepEqual(usual(), {});
  noteUsual(freshOrder(), chosen);
  const { side, period, kind, flights } = withUsual(null, freshOrder());
  assert.deepEqual([side, period, kind, flights], ['red', 'modern', null, [{ ...VIGGEN, airfieldId: null }]]);
});

test('who covered the last time finds the enemy fighters ticked, as when it is chosen', () => {
  noteUsual(freshOrder(), { ...chosen, flights: [{ type: 'AJS37', count: 2, role: 'cap' }] });
  assert.equal(withUsual(null, freshOrder()).fighters, true);
});

test('an order that says it already keeps its own, and what nobody touched is not noted', () => {
  noteUsual(freshOrder(), chosen);
  const opened = { ...freshOrder(), side: 'blue', period: 'coldWar', flights: [{ type: 'UH-1H', count: 4, airfieldId: null }] };
  assert.deepEqual(withUsual(null, opened), opened);
  noteUsual(opened, { ...opened, difficulty: 'hard' });
  assert.deepEqual(usual(), { flight: VIGGEN, side: 'red', period: 'modern' });
  noteUsual(opened, { ...opened, flights: [{ type: 'UH-1H', count: 2 }] });
  assert.deepEqual(usual(), { flight: { type: 'UH-1H', count: 2 }, side: 'red', period: 'modern' }, 'without the role of the other one');
});

test('what cannot be read counts for nothing', () => {
  for (const text of ['{', 'null', '[]', '{"flight":{"type":"X-wing","count":2},"side":"green","period":3}']) {
    kept.set('usual_v1', text);
    assert.deepEqual(usual(), {}, text);
  }
});

test('a device that keeps nothing remembers as long as the page', () => {
  const refuse = () => { throw new Error('denied'); };
  globalThis.localStorage = { getItem: refuse, setItem: refuse };
  noteUsual(freshOrder(), chosen);
  assert.equal(usual().flight.type, 'AJS37');
});
