/** The list of the bases of a flight: a runway too short for it is said and refused to nobody, and none is proposed instead of another. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { groupById } from '../../../src/core/views.js';
import { baseText, basesFor, closestFit } from '../../../src/ui/bases.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { blank, tables } from '../engine/mission_kit.js';
import { syria } from '../engine/syria.js';

const texts = (code) => JSON.parse(readFileSync(`src/i18n/${code}.json`, 'utf8'));
const idOf = (name) => syria.airfields.find((a) => a.name === name).id;

function basesOf(type) {
  const store = createStore(blank(), { terrain: syria, tables });
  const flight = { side: 'blue', country: 'CJTF Blue', type, count: 2, player: true, start: 'parkingCold', airbaseId: idOf('Incirlik') };
  const { ok, groupId, error } = store.run('add_flight', flight);
  assert.ok(ok, JSON.stringify(error));
  return basesFor(store, groupById(store.state, groupId), 'both');
}

test('a short runway is said beside its base, in both languages, and the flight may still have it', () => {
  const minakh = basesOf('F-4E-45MC').find(({ name }) => name === 'Minakh');
  assert.deepEqual([minakh.why, minakh.short], [null, { lengthM: 1417, type: 'F-4E-45MC' }]);
  useLanguage('en', texts('en'));
  assert.match(baseText(minakh, 2), /^Minakh: .*, a runway of .*, short for F-4E/);
  useLanguage('fr', texts('fr'));
  assert.match(baseText(minakh, 2), /^Minakh.*, piste de .*, court pour un F-4E/);
  assert.equal(basesOf('Mi-24P').find(({ name }) => name === 'Minakh').short, undefined);
});

test('instead of a base that is refused, the closest that has the runway as well', () => {
  const bases = basesOf('F-4E-45MC').map((base) => (base.name === 'Aleppo' ? { ...base, why: 'full' } : base));
  const refused = bases.find(({ name }) => name === 'Aleppo'), other = closestFit(bases, refused);
  assert.ok(other && !other.short && other.name !== 'Minakh', other?.name);
});
