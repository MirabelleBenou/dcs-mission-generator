/** A map whose relief was read on the F10 map of DCS: a close support says that the two forces may not see each other at the start. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { GENRES } from '../../../src/engine/genres.js';
import { orderWith, play, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

/** The same map, its heights known to some metres or, `null`, as well as those of the game. */
const withinM = (metres) => new Proxy(terrain, { get(map, key) {
  if (key === 'heightsWithinM') return metres;
  return typeof map[key] === 'function' ? map[key].bind(map) : map[key];
} });
const drawn = (genre, map) => {
  const { after, result } = play(orderWith({ genre, seed: 'V1' }), map);
  assert.ok(result.summary, JSON.stringify(result.refused));
  const [line] = check(after, { terrain: map, tables }).filter(({ code }) => code === 'FORCES_IN_SIGHT');
  return { said: result.refused.filter(({ code }) => code === 'MAY_NOT_SEE'), line };
};

test('on such a map a close support says it at the draw, and its check is one that nobody could look at', () => {
  const { said, line } = drawn('support', withinM(15));
  assert.deepEqual(said, [{ role: 'objective', code: 'MAY_NOT_SEE', params: { withinM: 15 } }]);
  assert.deepEqual([line.state, line.why, line.ok], ['notLooked', 'drawnHeights', false]);
});

test('the other genres have nothing to say of it, and no other map lists that check', () => {
  for (const genre of Object.keys(GENRES).filter((one) => one !== 'support')) {
    assert.deepEqual(drawn(genre, withinM(15)), { said: [], line: undefined }, genre);
  }
  assert.deepEqual(drawn('support', withinM(null)), { said: [], line: undefined });
});
