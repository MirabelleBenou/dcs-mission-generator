/**
 * Real missions, which are not in this repository: MG_PRIVATE_MISSIONS names the folder that holds them. Nothing they contain may show, not
 * even in a
 * failure: a mission is called by its number.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { check } from '../../../src/core/checks.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { createStore } from '../../../src/core/store.js';
import { groups } from '../../../src/core/views.js';
import { readZip } from '../../../src/core/zip.js';
import { tables, textsOf } from './helpers.js';
import { randomOperation, stream } from './random.js';

const folder = process.env.MG_PRIVATE_MISSIONS,
  skip = !folder && 'MG_PRIVATE_MISSIONS is not set';
const files = folder
  ? fs
      .readdirSync(folder)
      .filter((name) => name.endsWith('.miz'))
      .sort()
  : [];
const load = (name) => new Uint8Array(fs.readFileSync(path.join(folder, name)));
const unpacked = (entry) => (entry.method === 8 ? inflateRawSync(entry.packed, { maxOutputLength: 2 ** 28 }) : Buffer.from(entry.packed));
const same = (a, b) => a !== undefined && b !== undefined && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const sameText = (before, after) => Object.keys(before).every((name) => before[name] === after[name]);
const seconds = (since) => (performance.now() - since) / 1000;

test('a real mission opened and saved holds the same files, to the byte', { skip }, async () => {
  assert.ok(files.length);
  for (const [i, name] of files.entries()) {
    const bytes = load(name),
      before = readZip(bytes),
      after = readZip(await saveMiz(await openMiz(bytes)));
    assert.equal(after.length, before.length, `mission ${i + 1}`);
    before.forEach((entry, k) =>
      assert.ok(entry.name === after[k].name && same(unpacked(entry), unpacked(after[k])), `mission ${i + 1}, file ${k + 1}`),
    );
  }
});

test('the biggest one opens in less than a second, and gives back a moved group in less than two', { skip }, async (t) => {
  const bytes = load(files.reduce((a, b) => (fs.statSync(path.join(folder, a)).size > fs.statSync(path.join(folder, b)).size ? a : b)));
  let since = performance.now();
  const store = createStore(await openMiz(bytes), { tables }),
    count = groups(store.state).length,
    opened = seconds(since);
  const group = groups(store.state).find((g) => g.category === 'vehicle' && g.route.length > 1);
  since = performance.now();
  assert.ok(store.run('move_objects', { refs: [{ kind: 'group', id: group.id }], byBearingDeg: 90, byDistanceM: 500 }).ok);
  check(store.state, { terrain: null, tables });
  await saveMiz(store.state);
  const saved = seconds(since);
  t.diagnostic(`${count} groups: opened in ${opened.toFixed(2)} s, one moved, checked and saved in ${saved.toFixed(2)} s`);
  assert.ok(opened < 1 && saved < 2);
});

test('random operations on real missions read back, and undoing all gives the first text', { skip }, async (t) => {
  for (const [i, name] of files.entries()) {
    const store = createStore(await openMiz(load(name)), { tables }),
      before = textsOf(store.state),
      random = stream(i + 1);
    let done = 0;
    for (let k = 0; k < 60; k++) done += store.run(...randomOperation(store.state, random)).ok;
    t.diagnostic(`mission ${i + 1}: ${done} operations out of 60`);
    const saved = await saveMiz(store.state).then(
      () => true,
      () => false,
    );
    assert.ok(saved, `mission ${i + 1} does not read back`);
    while (store.undo());
    assert.ok(sameText(before, textsOf(store.state)), `mission ${i + 1} does not come back`);
  }
});
