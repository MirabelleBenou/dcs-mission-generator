/** What the device remembers: what comes back, and what a device that keeps nothing does. */
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { freshOrder } from '../../../src/ui/panels/asked.js';
import { typeChoices } from '../../../src/ui/panels/order_card.js';
import { keepUsual, noteTypes, noteUsual, recentTypes, usual, withUsual } from '../../../src/ui/panels/usual.js';

const kept = new Map();
const device = { getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => kept.set(key, text) };
beforeEach(() => {
  kept.clear();
  globalThis.localStorage = device;
  keepUsual({ genre: undefined, side: undefined, period: undefined, sessionMin: undefined, recent: undefined });
});

const said = ({ genre, side, period, sessionMin }) => [genre, side, period, sessionMin];
const chosen = { genre: 'support', side: 'red', period: 'modern', sessionMin: 120 };

test('the very first order can be drawn as it is; then what was chosen last comes back, but never the aircraft', () => {
  const first = withUsual(freshOrder());
  assert.deepEqual([usual(), said(first), first.flights[0].type], [{}, ['strike', 'blue', 'coldWar', 90], null]);
  noteUsual(first, { ...first, ...chosen, flights: [{ type: 'AJS37', count: 3 }] });
  const next = withUsual(freshOrder());
  assert.deepEqual([said(next), next.flights], [['support', 'red', 'modern', 120], freshOrder().flights]);
});

test('an order that says it already keeps its own, and what nobody touched is not noted', () => {
  noteUsual(withUsual(freshOrder()), { ...withUsual(freshOrder()), ...chosen });
  const opened = { ...freshOrder(), genre: 'strike', side: 'blue', period: 'coldWar', sessionMin: 60 };
  assert.deepEqual(withUsual(opened), opened);
  noteUsual(opened, { ...opened, difficulty: 'hard' });
  assert.deepEqual(usual(), chosen);
  noteUsual(opened, { ...opened, side: 'red', genre: 'airDefence' });
  assert.deepEqual(usual(), { ...chosen, genre: 'airDefence' });
});

test('the last five aircraft used come first, the last one at the top, and each once', () => {
  noteTypes([]);
  assert.deepEqual(recentTypes(), []);
  for (const type of ['UH-1H', 'AJS37', 'F-14B', 'Mi-24P', 'AJS37', 'Su-25']) noteTypes([type]);
  assert.deepEqual(recentTypes(), ['Su-25', 'AJS37', 'Mi-24P', 'F-14B', 'UH-1H']);
  noteTypes(['JF-17', 'F-14B']);
  assert.deepEqual(recentTypes(), ['JF-17', 'F-14B', 'Su-25', 'AJS37', 'Mi-24P']);
  assert.deepEqual(typeChoices().map(({ options }) => options.length > 5), [false, true, true]);
});

test('what cannot be read counts for nothing', () => {
  for (const text of ['{', 'null', '[]', '{"recent":["X-wing"],"side":"green","period":3,"sessionMin":7,"genre":"race"}']) {
    kept.set('usual_v1', text);
    assert.deepEqual(usual(), {}, text);
  }
});

test('a device that keeps nothing remembers as long as the page', () => {
  const refuse = () => { throw new Error('denied'); };
  globalThis.localStorage = { getItem: refuse, setItem: refuse };
  noteTypes(['AJS37']);
  assert.deepEqual(usual().recent, ['AJS37']);
});
