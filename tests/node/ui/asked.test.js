/** What the form asks of the generator. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GENRES } from '../../../src/engine/genres.js';
import { draw } from '../../../src/engine/draw.js';
import { engineOrder, freshOrder, orderFor } from '../../../src/ui/panels/asked.js';
import { roleOptions, tooRecent } from '../../../src/ui/panels/roles.js';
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

// ---- a mission of several flights

const flights = (...list) => ({ ...freshOrder(), seed: 'JOINT', flights: list });
const askedOf = (form) => engineOrder(form, blank()).players.flights;
const HIND = { type: 'Mi-24P', count: 4 };

test('what nobody chose for a flight is not in the order: one flight is asked for as it was before', () => {
  assert.deepEqual(askedOf(flights({ ...HIND, airfieldId: null })), [HIND]);
  assert.deepEqual(askedOf(flights({ ...HIND, airfieldId: null, role: undefined, crew: undefined })), [HIND]);
});

test('each flight says its role and who flies it', () => {
  const list = [{ type: 'Mirage-F1CE', count: 2, role: 'cap', crew: 'ai' },
    { type: 'F-4E-45MC', count: 2, airfieldId: 7, role: 'sead' }, HIND];
  assert.deepEqual(askedOf(flights(...list)), list);
});

test('a role that the type cannot have in that year is left to the generator, and comes back with the year', () => {
  const late = flights({ type: 'Ka-50', count: 2, role: 'strike' });
  assert.deepEqual(askedOf(late), [{ type: 'Ka-50', count: 2 }]);
  assert.deepEqual(askedOf({ ...late, period: 'modern' }), [{ type: 'Ka-50', count: 2, role: 'strike' }]);
});

test('a role is refused with its reason', () => {
  const why = (type, year) => Object.fromEntries(roleOptions(type, year, tables).filter((option) => option.why)
    .map(({ role, why: { code, params } }) => [role, params.year ?? code]));
  assert.deepEqual(why('F-4E-45MC', 1985), {});
  assert.deepEqual(why('Mirage-F1CE', 1985), { sead: 'NO_WEAPON' });
  assert.deepEqual(why('UH-1H', 1985), { sead: 'NO_WEAPON', cap: 'NO_TASK', escort: 'NO_TASK' });
  assert.deepEqual(why('F-16C_50', 1983), { strike: 1984, support: 1984, sead: 1984, cap: 1984, escort: 1984 });
  assert.deepEqual([tooRecent('F-16C_50', 1985, tables), tooRecent('F-4E-45MC', 1985, tables)], [1991, null]);
});

test('an order with roles is one that the generator takes', () => {
  const { summary, refused } = drawn(flights({ type: 'F-4E-45MC', count: 2, role: 'sead' }, HIND));
  assert.ok(summary, JSON.stringify(refused));
});
