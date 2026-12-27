/** The file itself: bytes of another encoding, what other tools leave in a zip, limits, and the other languages of a mission. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { decode, encode } from '../../../src/core/encoding.js';
import { get, parseLua, serialize, setIn } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { createStore } from '../../../src/core/store.js';
import { groupById } from '../../../src/core/views.js';
import { packedEntry, readArchive, readZip, storedEntry, writeZip } from '../../../src/core/zip.js';
import { stream } from './random.js';
import { bytesOf, missionFiles, mizOf, smallStore, tables } from './helpers.js';

const refusedWith = (code) => (error) => error.code === code;
const bytesIn = (miz, name) => {
  const { method, packed } = readZip(miz).find((entry) => entry.name === name);
  return method === 8 ? inflateRawSync(packed) : Buffer.from(packed);
};
const textIn = (miz, name) => bytesIn(miz, name).toString('utf8');
const TANKS = { side: 'red', country: 'USSR', pos: { x: 1000, y: 2000 }, units: [{ type: 'T-55' }] };

// ---------------------------------------------------------------- bytes that are not UTF-8

/** The small mission with a name in Latin-1 beside another in UTF-8, as two tools could leave it. */
async function twoEncodings() {
  const { mission } = missionFiles(),
    [before, after] = mission.replace('"Reserve"', '"Réserve"').split('"Convoy"'),
    bytes = Buffer.concat([Buffer.from(before), Buffer.from('"Convöy"', 'latin1'), Buffer.from(after)]);
  const files = Object.entries(missionFiles()).filter(([name]) => name !== 'mission');
  const others = files.map(([name, text]) => (name === 'theatre' ? storedEntry(name, bytesOf(text)) : packedEntry(name, bytesOf(text))));
  return { bytes, state: await openMiz(writeZip([await packedEntry('mission', bytes), ...(await Promise.all(others))])) };
}

test('a mission with bytes of another encoding goes back as it came, and can still be changed', async () => {
  const { bytes, state } = await twoEncodings(),
    store = createStore(state, { tables });
  assert.equal(groupById(state, 5).name, 'Réserve');
  assert.ok(store.run('set_date_time', { startS: 3600 }).ok);
  const expected = Buffer.from(bytes.toString('latin1').replace('["start_time"] = 28800', '["start_time"] = 3600'), 'latin1');
  assert.equal(Buffer.compare(bytesIn(await saveMiz(store.state), 'mission'), expected), 0);
  assert.ok(store.run('describe_mission', {}).warnings.some(({ code }) => code === 'NOT_UTF8'));
});

test('such a mission takes plain letters, and refuses the others instead of mixing two encodings', async () => {
  const { state } = await twoEncodings(),
    store = createStore(state, { tables });
  const no = store.run('add_group', { ...TANKS, name: 'Équipe' });
  assert.deepEqual(no.error, { code: 'NOT_UTF8', params: { doc: 'mission', text: 'Équipe' } });
  assert.equal(store.run('set_group', { groupId: 4, name: 'Cible n° 1' }).error.code, 'NOT_UTF8');
  assert.equal(store.state, state);
  assert.ok(store.run('add_group', { ...TANKS, name: 'Team' }).ok);
  // a name that is there can be said, and copied with its bytes
  assert.ok(store.run('move_objects', { refs: [{ kind: 'group', name: 'Réserve' }], byBearingDeg: 0, byDistanceM: 10 }).ok);
  assert.ok(store.run('duplicate_objects', { refs: [{ kind: 'group', id: 3 }], to: { x: 0, y: 0 } }).ok);
  const bytes = bytesIn(await saveMiz(store.state), 'mission');
  assert.ok(bytes.includes(Buffer.from('Convöy', 'latin1')));
  assert.ok(bytes.includes(Buffer.from('Conv\\246y-1', 'latin1')), 'the byte of the copy, as Lua writes it');
  // the dictionary is in UTF-8: the briefing takes any letter
  assert.ok(store.run('set_briefing', { situation: 'Été' }).ok);
});

test('any bytes at all are read and written back the same', () => {
  const random = stream(7);
  for (let run = 0; run < 300; run++) {
    const pieces = Array.from({ length: 1 + Math.floor(random() * 30) }, () =>
      random() < 0.5
        ? Buffer.from(['é', 'a', '\u{1F681}', '—', 'Я', '\u0000'][Math.floor(random() * 6)])
        : Buffer.of(Math.floor(random() * 256)),
    );
    const bytes = new Uint8Array(Buffer.concat(pieces));
    assert.deepEqual(encode(decode(bytes).text), bytes);
  }
  assert.deepEqual(decode(Uint8Array.of(0xed, 0xa0, 0x80, 0xc0, 0xaf, 0xf5, 0x41)).utf8, false);
});

// ---------------------------------------------------------------- the zip

const extra = (id, ...data) => Uint8Array.of(id, 0, data.length, 0, ...data);

test('a mission that nobody changed is the same file, to the byte', async () => {
  const miz = await mizOf(missionFiles());
  assert.deepEqual(await saveMiz(await openMiz(miz)), miz);
  const store = createStore(await openMiz(miz), { tables });
  store.run('add_group', TANKS);
  store.undo();
  assert.deepEqual(await saveMiz(store.state), miz);
});

test('what another tool left in the zip stays there when the mission changes', async () => {
  const entries = readZip(await mizOf(missionFiles())).map((entry) =>
    entry.name === 'options'
      ? { ...entry, madeBy: 0x314, internal: 1, extra: extra(0x99, 1, 2), localExtra: extra(0x99, 3), comment: bytesOf('mine') }
      : entry,
  );
  const store = createStore(await openMiz(writeZip(entries, bytesOf('made by hand'))), { tables });
  store.run('add_group', TANKS);
  const { comment, entries: saved } = readArchive(await saveMiz(store.state)),
    options = saved.find(({ name }) => name === 'options');
  assert.equal(Buffer.from(comment).toString(), 'made by hand');
  assert.deepEqual([options.madeBy, options.internal, Buffer.from(options.comment).toString()], [0x314, 1, 'mine']);
  assert.deepEqual(
    [[...options.extra], [...options.localExtra]],
    [
      [0x99, 0, 2, 0, 1, 2],
      [0x99, 0, 1, 0, 3],
    ],
  );
});

test('the sizes that zip64 says again are not kept, for ours would not agree with them', async () => {
  const [entry] = readZip(writeZip([{ ...storedEntry('a', bytesOf('x')), localExtra: Uint8Array.of(...extra(1, 9, 9), ...extra(5, 7)) }]));
  assert.deepEqual([...entry.localExtra], [5, 0, 1, 0, 7]);
});

test('of two files with one name the first counts, and it is said', async () => {
  const files = readZip(await mizOf(missionFiles())),
    second = storedEntry('options', bytesOf('options = { ["second"] = 1 }'));
  const state = await openMiz(writeZip([...files, second])),
    store = createStore(state, { tables });
  assert.equal(get(state.docs.options.root, 'second'), undefined);
  assert.deepEqual(store.run('describe_mission', {}).warnings.find(({ code }) => code === 'FILE_TWICE').params, { name: 'options' });
  assert.equal(readZip(await saveMiz(state)).filter(({ name }) => name === 'options').length, 1);
});

test('an empty file beside the mission, or a semicolon after a table, is no reason to refuse it', async () => {
  const { warehouses } = missionFiles();
  const miz = await mizOf(missionFiles({ options: '', 'l10n/DEFAULT/mapResource': '\n', warehouses: `${warehouses};\n` })),
    store = createStore(await openMiz(miz), { tables });
  assert.deepEqual([store.state.docs.options, store.state.docs.mapResource], [null, null]);
  store.run('set_airbase', { airbaseId: 44, side: 'red' });
  const saved = await saveMiz(store.state);
  assert.deepEqual([textIn(saved, 'options'), textIn(saved, 'l10n/DEFAULT/mapResource')], ['', '\n']);
  assert.ok(textIn(saved, 'warehouses').endsWith(';\n'));
  // the list of the files is made when something needs it
  assert.ok(store.run('add_file', { name: 'a.lua', text: 'x = 1' }).ok);
  assert.ok(textIn(await saveMiz(store.state), 'l10n/DEFAULT/mapResource').includes('a.lua'));
  await assert.rejects(openMiz(await mizOf(missionFiles({ mission: ' ' }))), refusedWith('UNREADABLE_LUA'));
});

test('a file that we add is packed; the notes that must be read at once are not', async () => {
  const { store, does } = await smallStore();
  does('add_file', { name: 'long.lua', text: '-- x\n'.repeat(2000) });
  does('add_file', { name: 'short.lua', text: 'x = 1' });
  const saved = await saveMiz(store.state),
    methodOf = (name) => readZip(saved).find((entry) => entry.name === name).method;
  assert.deepEqual([methodOf('l10n/DEFAULT/long.lua'), methodOf('l10n/DEFAULT/short.lua')], [8, 0]);
  assert.equal(methodOf('mission_generator_triggers.json'), 0);
  const again = createStore(await openMiz(saved), { tables });
  assert.equal(textIn(saved, 'l10n/DEFAULT/long.lua').length, 10000);
  assert.deepEqual(
    again.run('list_triggers', {}).scripts.map(({ name, problems }) => [name, problems]),
    [
      ['long.lua', []],
      ['short.lua', []],
    ],
  );
});

test('a script that needs a closed library says so after the mission was saved and opened again', async () => {
  const { store, does } = await smallStore();
  does('add_file', { name: 'long.lua', text: `os.exit()\n${'-- x\n'.repeat(2000)}` });
  const again = createStore(await openMiz(await saveMiz(store.state)), { tables });
  assert.equal(again.run('list_triggers', {}).scripts[0].problems[0].code, 'NEEDS_CLOSED_LIBRARY');
});

// ---------------------------------------------------------------- limits

test('a mission is refused by the size of all it holds, before anything is unpacked', async () => {
  const [mission] = readZip(await mizOf({ mission: 'mission = {}' })),
    big = (i) => ({ ...storedEntry(`l10n/DEFAULT/${i}.lua`, bytesOf('')), size: 100 * 2 ** 20 });
  await assert.rejects(openMiz(writeZip([mission, ...[1, 2, 3, 4, 5, 6].map(big)])), refusedWith('TOO_LARGE'));
});

test('a text of nothing but tables is refused before it fills the memory', () => {
  const budget = { tables: 1000 };
  parseLua(`a = {${'{},'.repeat(400)}}`, budget);
  assert.equal(budget.tables, 599);
  assert.throws(() => parseLua(`b = {${'{},'.repeat(600)}}`, budget), refusedWith('TOO_LARGE'));
});

// ---------------------------------------------------------------- the other languages

const FRENCH = 'l10n/FR/dictionary',
  GERMAN = 'l10n/DE/dictionary';

/** The small mission with other languages: `change` makes the text of a dictionary from that of `DEFAULT`. */
async function withLanguages(languages) {
  const { 'l10n/DEFAULT/dictionary': dictionary } = missionFiles();
  return smallStore({ changes: Object.fromEntries(Object.entries(languages).map(([name, change]) => [name, change(dictionary)])) });
}

test('the briefing changes in the languages where nobody had translated it, and says which ones now tell something else', async () => {
  const { store, does } = await withLanguages({ [FRENCH]: (text) => text, [GERMAN]: (text) => text.replace(/"Small"/, '"Klein"') });
  const { warnings } = does('set_briefing', { title: 'Two bridges' });
  assert.deepEqual(
    warnings.map(({ code, params }) => [code, params]),
    [['OTHER_LANGUAGE', { language: 'DE', field: 'title' }]],
  );
  const saved = await saveMiz(store.state);
  assert.ok(textIn(saved, FRENCH).includes('"Two bridges"') && !textIn(saved, GERMAN).includes('"Two bridges"'));
  // again, after the mission was opened anew
  const again = createStore(await openMiz(saved), { tables });
  assert.equal(again.run('set_briefing', { title: 'Three bridges' }).warnings.length, 1);
  assert.ok(textIn(await saveMiz(again.state), FRENCH).includes('"Three bridges"'));
  while (store.undo());
  assert.deepEqual(await saveMiz(store.state), store.state.archive.bytes);
});

test('a language that has not the text needs nothing; one that cannot be read is said, not refused', async () => {
  const { does } = await withLanguages({ [FRENCH]: () => 'dictionary = {}', [GERMAN]: () => 'no Lua at all' });
  assert.deepEqual(
    does('set_briefing', { title: 'Two bridges' }).warnings.map(({ params }) => params.language),
    ['DE'],
  );
});

test('changing a table that ends with a semicolon keeps it', () => {
  const doc = parseLua('a = { ["b"] = 1, } ;\n');
  assert.equal(serialize({ ...doc, root: setIn(doc.root, ['b'], 2) }), 'a = { ["b"] = 2, } ;\n');
});
