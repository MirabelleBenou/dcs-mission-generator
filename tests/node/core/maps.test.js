/** The maps of the briefing: beside the pictures of the file, one for each side, replaced or taken away without a trace. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { get, isTable, keys, list, setIn } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { withRoot } from '../../../src/core/state.js';
import { createStore } from '../../../src/core/store.js';
import { unpack } from '../../../src/core/zip.js';
import { BLUE_DOT, RED_DOT } from './dots.js';
import { changedLines, smallStore, tables, textsOf } from './helpers.js';

const FILE = 'l10n/DEFAULT/mission_generator_map_blue.png';
const picturesOf = ({ docs }, letter) => list(get(docs.mission.root, `pictureFileName${letter}`));
const fileOf = (state, key) => get(state.docs.mapResource.root, key);
const filesOf = (state) => state.files.filter(({ name }) => name.endsWith('.png'));
const give = (store, maps) => assert.ok(store.run('set_briefing_maps', maps).ok);

test('a side sees its map through a key that names its file, and the file is the picture', async () => {
  const { store } = await smallStore(),
    before = store.state;
  give(store, { blue: BLUE_DOT, red: RED_DOT });
  const { state } = createStore(await openMiz(await saveMiz(store.state)), { tables });
  for (const [letter, side, dot] of [['B', 'blue', BLUE_DOT], ['R', 'red', RED_DOT]]) {
    const key = picturesOf(state, letter).at(-1),
      name = `mission_generator_map_${side}.png`;
    assert.match(key, /^ResKey_ImageBriefing_\d+$/);
    assert.equal(fileOf(state, key), name);
    const entry = state.files.find((one) => one.name === `l10n/DEFAULT/${name}`);
    assert.equal(Buffer.from(await unpack(entry, Infinity)).toString('base64'), dot);
  }
  store.undo();
  assert.equal(store.state, before);
});

test('another map takes the place of ours, the same one changes nothing, and none leaves nothing', async () => {
  const { store } = await smallStore(),
    [mission, files] = [textsOf(store.state).mission, store.state.files];
  give(store, { blue: BLUE_DOT });
  const again = createStore(await openMiz(await saveMiz(store.state)), { tables }),
    { state } = again;
  give(again, { blue: BLUE_DOT, red: null });
  assert.equal(again.state, state);
  give(again, { blue: RED_DOT });
  assert.deepEqual([filesOf(again.state).length, picturesOf(again.state, 'B')], [1, picturesOf(state, 'B')], 'the same key');
  give(again, { blue: null });
  assert.deepEqual(again.state.files.map(({ name }) => name).toSorted(), files.map(({ name }) => name).toSorted());
  const { gone, come } = changedLines(mission, textsOf(again.state).mission);
  assert.ok([...gone, ...come].every((line) => line.startsWith('["maxDictId"]')), 'only the count of the texts');
});

test('an old mission has one picture, not a list: it keeps it, before ours', async () => {
  const { store } = await smallStore(),
    { root } = store.state.docs.mission;
  for (const [old, kept] of [['ResKey_ImageBriefing_7', ['ResKey_ImageBriefing_7']], ['', []]]) {
    const theirs = createStore(withRoot(store.state, 'mission', setIn(root, ['pictureFileNameB'], old)), { tables });
    give(theirs, { blue: BLUE_DOT });
    const pictures = picturesOf(theirs.state, 'B');
    assert.deepEqual([pictures.slice(0, -1), pictures.length], [kept, kept.length + 1]);
  }
});

test('what is not a PNG is refused', async () => {
  const { store } = await smallStore();
  for (const png of ['', 'R0lGODlhAQABAAAAACw=', `${RED_DOT}AAA`, `${RED_DOT.slice(0, -1)}`, `${RED_DOT.slice(0, 40)}"`])
    assert.equal(store.run('set_briefing_maps', { red: png }).error?.code, 'BAD_VALUE', png);
});

const folder = process.env.MG_PRIVATE_MISSIONS,
  skip = !folder && 'MG_PRIVATE_MISSIONS is not set';

test('in a real mission, the pictures of the file stay, and once ours is gone they are the very same', { skip }, async () => {
  let withPictures = 0;
  for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.miz'))) {
    const store = createStore(await openMiz(new Uint8Array(fs.readFileSync(path.join(folder, name)))), { tables }),
      before = store.state,
      theirs = picturesOf(before, 'B');
    withPictures += theirs.length > 0;
    give(store, { blue: BLUE_DOT });
    const key = picturesOf(store.state, 'B').at(-1);
    assert.deepEqual(picturesOf(store.state, 'B'), [...theirs, key]);
    assert.ok(isTable(get(before.docs.mission.root, 'pictureFileNameB')), 'the list that we write is the one of the editor');
    for (const other of theirs) assert.equal(other.replace(/\d+$/, ''), key.replace(/\d+$/, ''), 'our keys are named as its own');
    const files = (state) => new Set(state.files);
    assert.deepEqual([...files(store.state).difference(files(before))].map((entry) => entry.name), [FILE]);
    give(store, { blue: null });
    assert.deepEqual([...files(before).symmetricDifference(files(store.state))], []);
    const listed = ({ docs }) => keys(docs.mapResource.root).map((one) => [one, get(docs.mapResource.root, one)]);
    assert.deepEqual(listed(store.state), listed(before));
    const { gone, come } = changedLines(textsOf(before).mission, textsOf(store.state).mission);
    assert.ok(gone.length <= 1 && [...gone, ...come].every((line) => line.startsWith('["maxDictId"]')));
  }
  assert.ok(withPictures > 0);
});
