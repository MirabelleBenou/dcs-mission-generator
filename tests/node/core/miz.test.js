import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { draftMiz, openMiz, saveMiz } from '../../../src/core/miz.js';
import { packedEntry, readZip, storedEntry, writeZip } from '../../../src/core/zip.js';
import { blankMission } from '../../../src/core/blank.js';
import { get, setIn } from '../../../src/core/lua.js';
import { withMeta, withRoot } from '../../../src/core/state.js';
import { airbaseSides, briefing, clock, countriesOfSides, groups, weather } from '../../../src/core/views.js';
import { bytesOf, missionFiles, mizOf, smallMission, tables, textsOf } from './helpers.js';

const refusedWith = (code) => (error) => error.name === 'Refusal' && error.code === code;
/** What an archive holds, read by the zlib of Node and not by us. */
const contents = (bytes) =>
  Object.fromEntries(
    readZip(bytes).map((e) => [e.name, (e.method === 8 ? inflateRawSync(e.packed) : Buffer.from(e.packed)).toString('utf8')]),
  );

test('a mission opened and saved without a change holds the same files, byte for byte, in the same order', async () => {
  const files = missionFiles({ 'l10n/DEFAULT/sound.ogg': '\x00\x01 not a sound', 'KNEEBOARD/IMAGES/é.png': 'picture' });
  const saved = await saveMiz(await openMiz(await mizOf(files)));
  assert.deepEqual(contents(saved), files);
  assert.deepEqual(Object.keys(contents(saved)), Object.keys(files));
});

test('one changed document changes one file; the others keep even their packed bytes', async () => {
  const before = await mizOf(missionFiles()),
    state = await openMiz(before);
  const changed = withRoot(state, 'mission', setIn(state.docs.mission.root, ['start_time'], 3600));
  const old = readZip(before),
    now = readZip(await saveMiz(changed));
  assert.deepEqual(
    now.map((e) => e.name),
    old.map((e) => e.name),
  );
  assert.deepEqual(
    now.filter((e, i) => Buffer.compare(e.packed, old[i].packed) !== 0).map((e) => e.name),
    ['mission'],
  );
  assert.equal(contents(await saveMiz(changed)).mission, missionFiles().mission.replace('["start_time"] = 28800', '["start_time"] = 3600'));
});

test('the same state always gives the same bytes', async () => {
  const state = blankMission(tables);
  assert.deepEqual(await saveMiz(state), await saveMiz(state));
});

test('the copy that the page keeps has the bytes of the mission', async () => {
  const state = blankMission(tables),
    later = withMeta(state, { objective: { target: 1 } });
  assert.deepEqual(await draftMiz(state), await saveMiz(state));
  assert.deepEqual(await draftMiz(later), await saveMiz(later));
});

test('a text that is not UTF-8 goes back as it came, and can still be changed', async () => {
  const text = missionFiles().mission.replace('"Convoy"', '"Conv\u00f6y"'),
    bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
  const files = Object.entries(missionFiles()).filter(([name]) => name !== 'mission');
  const miz = writeZip([
    await packedEntry('mission', bytes),
    ...(await Promise.all(files.map(([name, t]) => packedEntry(name, bytesOf(t))))),
  ]);
  const state = await openMiz(miz);
  assert.ok(groups(state).some((g) => g.name === 'Conv\u00f6y'));
  const saved = await saveMiz(withRoot(state, 'mission', setIn(state.docs.mission.root, ['start_time'], 3600)));
  const [entry] = readZip(saved),
    expected = Buffer.from(text.replace('["start_time"] = 28800', '["start_time"] = 3600'), 'latin1');
  assert.equal(Buffer.compare(inflateRawSync(entry.packed), expected), 0);
});

test('our own notes travel in the mission, and lose what no longer exists', async () => {
  const state = await smallMission();
  const target = {
    id: 1,
    kind: 'bridge',
    x: 1,
    y: 2,
    headingDeg: 3,
    lengthM: 45,
    widthM: 12,
    airfieldId: null,
    zoneId: 2,
    source: 'placed',
  };
  const noted = withMeta(state, {
    groups: { 3: { touched: true }, 999: { source: 'placed' } },
    targets: [target],
    objective: { target: 1 },
  });
  const { meta } = await openMiz(await saveMiz(noted));
  assert.deepEqual(meta.groups, { 3: { touched: true } });
  assert.deepEqual(meta.targets, [target]);
  assert.deepEqual(meta.objective, { target: 1 });
});

test('notes that are not ours, or broken, are put aside without a word against the mission', async () => {
  for (const notes of [
    '{',
    '[]',
    '{"format":"other"}',
    '{"format":"dcs-mission-generator-v1","groups":{"3":{"unknown":1}},"targets":[]}',
  ]) {
    const state = await smallMission({ 'mission_generator.json': notes });
    assert.deepEqual(state.meta.groups, {});
    assert.equal(contents(await saveMiz(state))['mission_generator.json'], notes);
  }
});

test('a file that is no mission is refused with a reason', async () => {
  await assert.rejects(openMiz(bytesOf('hello')), refusedWith('NOT_A_ZIP'));
  await assert.rejects(openMiz(new Uint8Array(0)), refusedWith('NOT_A_ZIP'));
  await assert.rejects(openMiz(await mizOf({ theatre: 'Syria' })), refusedWith('NOT_A_MIZ'));
  await assert.rejects(
    smallMission({ mission: 'mission = {\n a = \n}' }),
    (e) => e.code === 'UNREADABLE_LUA' && e.params.line === 3 && e.params.file === 'mission',
  );
  await assert.rejects(smallMission({ mission: 'other = {}' }), refusedWith('UNREADABLE_LUA'));
});

test('a damaged or hostile archive is refused, and never fills the memory', async () => {
  const good = await mizOf(missionFiles());
  await assert.rejects(openMiz(good.slice(0, good.length - 40)), refusedWith('NOT_A_ZIP'));
  await assert.rejects(openMiz(good.slice(300)), refusedWith('DAMAGED'));
  const flipped = good.slice();
  flipped[60 + 5 + 30] ^= 0xff;
  await assert.rejects(openMiz(flipped), refusedWith('DAMAGED'));

  const mission = await packedEntry('mission', bytesOf('mission = {}'));
  const bomb = await packedEntry('mission', new Uint8Array(5e6));
  await assert.rejects(openMiz(writeZip([{ ...bomb, size: 12, crc: mission.crc }])), refusedWith('DAMAGED'));
  await assert.rejects(openMiz(writeZip([{ ...bomb, size: 0xfffffff0 }])), refusedWith('TOO_LARGE'));
  await assert.rejects(openMiz(writeZip([{ ...mission, method: 12 }])), refusedWith('UNSUPPORTED'));
  await assert.rejects(openMiz(writeZip([{ ...mission, flags: 1 }])), refusedWith('UNSUPPORTED'));
  await assert.rejects(openMiz(writeZip([mission, mission])), refusedWith('DAMAGED'));
  for (const name of ['../x', '/etc/x', 'a/../../x', 'C:/x', 'a\\..\\x', 'a\nb']) {
    const entry = { ...mission, name, nameBytes: bytesOf(name) };
    assert.throws(() => readZip(writeZip([mission, entry])), refusedWith('UNSAFE_NAME'), name);
    assert.throws(() => storedEntry(name, bytesOf('')), refusedWith('UNSAFE_NAME'), name);
  }
});

test('a state that would not read back the same is not given out', async () => {
  const state = await smallMission();
  // a lone surrogate has no form in a file
  const broken = withRoot(state, 'mission', setIn(state.docs.mission.root, ['x'], '\ud800'));
  await assert.rejects(saveMiz(broken), refusedWith('REREAD_DIFFERS'));
});

test('a blank mission has all that DCS reads, and nothing on it', async () => {
  const state = blankMission(tables),
    again = await openMiz(await saveMiz(state)),
    { root } = again.docs.mission;
  assert.deepEqual(textsOf(again), textsOf(state));
  assert.equal(again.theatre, 'Syria');
  assert.equal(get(root, 'version'), 23);
  assert.deepEqual(groups(again), []);
  assert.deepEqual(clock(again), { date: '1985-06-01', startS: 28800 });
  assert.equal(weather(again).dynamic, false);
  assert.deepEqual(new Set(Object.values(briefing(again))), new Set(['']));
  assert.deepEqual(new Set(Object.values(airbaseSides(again))), new Set(['neutrals']));
  const sides = countriesOfSides(again),
    all = Object.values(sides).flat();
  assert.equal(new Set(all).size, all.length);
  assert.equal(all.length, Object.keys(tables.countries.countries).length);
  for (const key of ['currentKey', 'start_time', 'coalition', 'weather', 'triggers', 'trigrules', 'trig', 'goals', 'result', 'maxDictId']) {
    assert.notEqual(get(root, key), undefined, key);
  }
});

test('a mission can only start on a map we know', () => {
  assert.throws(() => blankMission(tables, { theatre: 'Atlantis' }), refusedWith('UNKNOWN_THEATRE'));
});
