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
import { groups, weather } from '../../../src/core/views.js';
import { readZip } from '../../../src/core/zip.js';
import { changedLines, tables, textsOf } from './helpers.js';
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
const sizeOf = (name) => fs.statSync(path.join(folder, name)).size;
const biggest = () => files.reduce((a, b) => (sizeOf(a) > sizeOf(b) ? a : b));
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

const MOST_S = 5; // whatever else the machine is doing: the real times are said, not judged
const ms = (s) => Math.round(1000 * s);

test('the biggest one opens, and gives back a moved group, without a long wait', { skip }, async (t) => {
  const bytes = load(biggest());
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
  t.diagnostic(`${count} groups: opened in ${ms(opened)} ms, one moved, checked and saved in ${ms(saved)} ms`);
  assert.ok(opened < MOST_S && saved < MOST_S);
});

test('sixty groups are put in the biggest one in less time than it takes to open it', { skip }, async (t) => {
  let since = performance.now();
  const store = createStore(await openMiz(load(biggest())), { tables }),
    near = groups(store.state).find((g) => g.category === 'vehicle' && g.side !== 'neutrals'),
    opened = seconds(since);
  const { side, country, x, y } = near,
    { type } = near.units[0],
    puts = Array.from({ length: 60 }, (_, i) => ({ side, country, pos: { x: x + 50 * i, y }, units: [{ type, count: 4 }] }));
  const taken = [];
  for (let k = 0; k < 7; k++) {
    since = performance.now();
    assert.ok(store.run('apply_batch', { label: 'x', operations: puts.map((input) => ({ op: 'add_group', input })) }).ok);
    taken.push(seconds(since));
    store.undo();
  }
  t.diagnostic(`${groups(store.state).length} groups opened in ${ms(opened)} ms, sixty more: ${taken.map(ms).join(', ')} ms`);
  assert.ok(Math.min(...taken) < opened);
});

test('naming the points of real missions changes their names and nothing else', { skip }, async () => {
  for (const [i, name] of files.entries()) {
    const store = createStore(await openMiz(load(name)), { tables }),
      before = textsOf(store.state).mission;
    const points = groups(store.state)
      .filter((g) => g.category !== 'static')
      .flatMap((g) => g.route.map((_, index) => ({ groupId: g.id, index })));
    const operations = points.map((point) => ({ op: 'set_waypoint', input: { ...point, name: 'zz' } }));
    assert.ok(store.run('apply_batch', { label: 'x', operations }).ok, `mission ${i + 1}`);
    const { gone, come } = changedLines(before, textsOf(store.state).mission);
    assert.ok(
      come.length > 0 && come.every((line) => line === '["name"] = "zz",') && gone.every((line) => line.startsWith('["name"] = ')),
      `mission ${i + 1}`,
    );
  }
});

test('the weather of a real mission changes only where somebody touches it', { skip }, async () => {
  for (const [i, name] of files.entries()) {
    const store = createStore(await openMiz(load(name)), { tables }),
      before = textsOf(store.state).mission,
      { dynamic, ...now } = weather(store.state);
    const again = { turbulence: now.turbulence, temperatureC: now.temperatureC, ...(!dynamic && { winds: now.winds }) };
    assert.ok(store.run('set_weather', again).ok, `mission ${i + 1}`);
    assert.ok(textsOf(store.state).mission === before, `mission ${i + 1}: the same weather again changes the file`);
    assert.ok(store.run('set_weather', { temperatureC: now.temperatureC + 1 }).ok);
    const { gone, come } = changedLines(before, textsOf(store.state).mission);
    assert.deepEqual([gone.length, come.length], [1, 1], `mission ${i + 1}`);
  }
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
