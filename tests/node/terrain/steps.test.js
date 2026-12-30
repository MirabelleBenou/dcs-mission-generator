import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { byPieces, inSteps } from '../../../src/terrain/steps.js';
import { openTerrain } from '../../../src/terrain/terrain.js';

test('a long work gives what it would give at once, and the page has its turn in the meantime', async () => {
  let turns = 0, sum = 0;
  const page = setInterval(() => turns++, 1);
  function* work() {
    for (let i = 0; i < 40; i++) {
      for (const until = performance.now() + 5; performance.now() < until;);
      sum += i;
      yield;
    }
    return 'done';
  }
  assert.equal(await inSteps(work()), 'done');
  clearInterval(page);
  assert.equal(sum, 780);
  assert.ok(turns >= 10, `${turns} turns in 200 ms`);
});

test('what goes wrong in a step is said to whoever waits for the work', async () => {
  function* work() {
    yield;
    throw new Error('broken');
  }
  await assert.rejects(inSteps(work()), /broken/);
});

test('each thing is done once, in its order, whatever their number', () => {
  for (const count of [0, 1, 16383, 16384, 16385, 100000]) {
    let next = 0;
    for (const _ of byPieces(count, (from, to) => {
      assert.equal(from, next);
      next = to;
    }));
    assert.equal(next, count);
  }
});

test('no step in the opening of our largest terrain holds the page for long', async () => {
  const folder = new URL('../../../data/terrain/', import.meta.url), files = readdirSync(folder).filter(name => name.endsWith('.mgt'));
  const all = files.map(name => new Uint8Array(readFileSync(new URL(name, folder)))), largest = all.sort((a, b) => b.length - a.length)[0];
  await openTerrain(largest);                                  // the first time, the program is still being compiled
  let longest = 0, last = performance.now();
  const page = setInterval(() => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
  });
  await openTerrain(largest);
  clearInterval(page);
  // here a step takes a tenth of it; the machines of the tests are busy
  assert.ok(longest < 250, `${Math.round(longest)} ms`);
});
