/** What the form asks of the generator. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GENRES } from '../../../src/engine/genres.js';
import { draw } from '../../../src/engine/draw.js';
import { engineOrder, freshOrder, orderFor } from '../../../src/ui/panels/asked.js';
import { apply, blank, tables } from '../engine/mission_kit.js';
import { flatland } from '../engine/flatland.js';

const drawn = (form, state = blank()) => draw(engineOrder(form, state), { terrain: flatland, state, tables });

test('nothing has to be filled in: each genre draws with what the form starts from', () => {
  Object.keys(GENRES).forEach((genre) => {
    const { summary, refused } = drawn({ ...freshOrder(), genre, seed: 'START' });
    assert.equal(summary?.genre, genre, JSON.stringify(refused));
  });
});

test('in close support the friendly forces are not asked for twice', () => {
  const asked = (genre) => engineOrder({ ...freshOrder(), genre, friendly: true }, blank()).extras.friendly;
  assert.deepEqual([asked('support'), asked('strike')], [false, true]);
});

test('a mission of the first version, whose order has no genre, is a strike', () => {
  const { operations } = drawn({ ...freshOrder(), seed: 'OLD' });
  const state = apply(blank(), operations, flatland);
  const { genre, ...form } = state.meta.generator.order.form;
  assert.equal(genre, 'strike');
  const old = { ...state, meta: { ...state.meta, generator: { ...state.meta.generator, order: { ...state.meta.generator.order, form } } } };
  assert.equal(orderFor(old, { ...freshOrder(), genre: 'support' }).genre, 'strike');
});
