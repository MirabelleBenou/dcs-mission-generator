import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get } from '../../../src/core/lua.js';
import { unpack } from '../../../src/core/zip.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { checkLua } from '../../../src/core/triggers/lua-check.js';
import { LINES_FILE, textOfUserScript } from '../../../src/core/triggers/user-scripts.js';
import { textsOf } from '../core/helpers.js';
import { reopened, storeWithTriggers, undoesToTheStart } from './helpers.js';

const pathOf = (name) => `l10n/DEFAULT/${name}`;
const names = (store) => store.run('list_triggers', {}).scripts.map(({ name }) => name);

test('a script goes in the .miz as it is, and comes out as it was', async () => {
  const { store, does } = await storeWithTriggers(),
    before = textsOf(store.state);
  const text = '-- é\r\nlocal a = [[x]]\n';
  does('add_file', { name: 'one.lua', text });
  does('add_file', { name: 'two (2).lua', text: 'b = 2' });
  const again = await reopened(store.state),
    entry = again.state.files.find(({ name }) => name === pathOf('one.lua'));
  assert.equal(new TextDecoder().decode(await unpack(entry, 1e6)), text);
  assert.deepEqual(names(again), ['one.lua', 'two (2).lua']);
  assert.ok(again.run('remove_file', { name: 'one.lua' }).ok);
  assert.deepEqual([names(again), again.state.files.some(({ name }) => name === pathOf('one.lua'))], [['two (2).lua'], false]);
  assert.ok(!Object.values(get(again.state.docs.mapResource.root).values).includes('one.lua'));
  again.run('remove_file', { name: 'two (2).lua' });
  assert.equal(textsOf(again.state).mapResource, before.mapResource);
  undoesToTheStart(store, before);
});

test('a script that DCS would refuse in silence is refused aloud, with the line', async () => {
  const { refuses } = await storeWithTriggers();
  const locals = (count) => Array.from({ length: count }, (_, i) => `local v${i} = ${i}`).join('\n');
  assert.equal(refuses('add_file', { name: 'a.lua', text: 'x = 1\nif x then\n' }, 'BAD_LUA').line, 3);
  assert.deepEqual(refuses('add_file', { name: 'a.lua', text: 'goto x' }, 'BAD_LUA').name, 'a.lua');
  const { limit, line } = refuses('add_file', { name: 'a.lua', text: locals(201) }, 'LUA_LIMIT');
  assert.deepEqual([limit, line], ['locals', 201]);
  assert.ok(checkLua(locals(200)).ok);
  assert.ok(checkLua(`do ${locals(150)} end do ${locals(150)} end`).ok, 'a local counts only in its block');
  assert.equal(
    checkLua(`${locals(61)}\nfunction f() return ${Array.from({ length: 61 }, (_, i) => `v${i}`).join('+')} end`).limit,
    'upvalues',
  );
  assert.equal(checkLua(`x = ${'('.repeat(5000)}`).limit, 'levels');
});

test('a script that asks for what a server keeps closed is taken, and it is said', async () => {
  const { does } = await storeWithTriggers();
  const { warnings } = does('add_file', {
    name: 'a.lua',
    text: 'local io = nil\nio.x()\nif os then\n  os.time()\nend\nt.lfs = require "x"',
  });
  assert.deepEqual(
    warnings.map(({ code, params: { libraries, line } }) => [code, libraries, line]),
    [['NEEDS_CLOSED_LIBRARY', ['os', 'require'], 3]],
  );
  assert.equal(does('add_file', { name: 'b.lua', text: 'x = "caf\ufffd"' }).warnings[0].code, 'NOT_UTF8');
  assert.deepEqual(
    does('list_triggers', {}).scripts.map(({ problems }) => problems.map(({ code }) => code)),
    [['NEEDS_CLOSED_LIBRARY'], ['NOT_UTF8']],
  );
});

test('the names: free, plain, and those of the mission stay its own', async () => {
  const { does, refuses } = await storeWithTriggers();
  does('add_file', { name: 'mist.lua', text: '' });
  assert.equal(refuses('add_file', { name: 'MIST.lua', text: '' }, 'NAME_TAKEN').free, 'MIST-1.lua');
  assert.equal(refuses('add_file', { name: 'script.lua', text: '' }, 'NAME_TAKEN').free, 'script-1.lua');
  for (const name of ['../x.lua', 'a/b.lua', 'x.txt', '.lua', 'x.lua\n', 'é.lua', 'C:x.lua'])
    refuses('add_file', { name, text: '' }, 'BAD_NAME');
  refuses('remove_file', { name: 'script.lua' }, 'NOT_FOUND');
  refuses('reorder_files', { names: ['script.lua'] }, 'NOT_FOUND');
  refuses('reorder_files', { names: [] }, 'BAD_VALUE');
  refuses('reorder_files', { names: ['mist.lua', 'mist.lua'] }, 'BAD_VALUE');
});

test('a script changes its text or its hour, and keeps its place; the lines typed on the screen load after all the others', async () => {
  const { store, does, refuses } = await storeWithTriggers(),
    before = textsOf(store.state);
  const order = () => store.run('list_triggers', {}).scripts.map(({ name, loadAt }) => `${name} ${loadAt}`);
  does('add_file', { name: 'a.lua', text: 'x = 1' });
  does('add_file', { name: 'b.lua', text: 'x = 2' });
  does('add_file', { name: LINES_FILE, text: 'x = 3', loadAt: 'afterLibraries' });
  does('add_file', { name: 'c.lua', text: 'x = 4', loadAt: 'afterLibraries' });
  assert.deepEqual(order(), ['a.lua start', 'b.lua start', 'c.lua afterLibraries', `${LINES_FILE} afterLibraries`]);
  does('set_file', { name: 'a.lua', text: 'x = 5' });
  assert.deepEqual([order()[0], textOfUserScript(store.state, 'a.lua')], ['a.lua start', 'x = 5']);
  refuses('set_file', { name: 'a.lua', text: 'x =' }, 'BAD_LUA');
  does('set_file', { name: 'a.lua', loadAt: 'afterLibraries' });
  assert.deepEqual(order(), ['b.lua start', 'a.lua afterLibraries', 'c.lua afterLibraries', `${LINES_FILE} afterLibraries`]);
  const again = await reopened(store.state);
  assert.deepEqual([names(again)[1], textOfUserScript(again.state, 'a.lua')], ['a.lua', 'x = 5']);
  undoesToTheStart(store, before);
});

test('a big script is packed in the .miz, and comes out whole', async () => {
  const { store, does } = await storeWithTriggers(),
    text = 'x = 1 -- a line that comes again and again\n'.repeat(100000);
  does('add_file', { name: 'big.lua', text });
  const bytes = await saveMiz(store.state);
  assert.ok(text.length > 4e6 && bytes.length < text.length / 20, `${bytes.length}`);
  assert.equal(textOfUserScript(await openMiz(bytes), 'big.lua'), text);
});
