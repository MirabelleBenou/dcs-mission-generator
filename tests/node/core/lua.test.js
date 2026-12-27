import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  append,
  assign,
  asRead,
  fromJS,
  get,
  isTable,
  keys,
  list,
  newDoc,
  parseLua,
  relist,
  removeIn,
  renumber,
  sameValue,
  serialize,
  setIn,
  toJS,
} from '../../../src/core/lua.js';

const root = (text) => parseLua(`t = ${text}`).root;
const value = (text) => get(root(`{ v = ${text} }`), 'v');
const after = (text, change) => {
  const doc = parseLua(text);
  return serialize({ ...doc, root: change(doc.root) });
};
const refuses = (text, why, line = 1) =>
  assert.throws(
    () => parseLua(text),
    (error) => error.name === 'LuaError' && error.line === line && why.test(error.message),
  );

test('a text is read with its escapes, in either quotes, or in long brackets', () => {
  assert.equal(value(String.raw`"a \"quote\", a \\ and\na line\ttab"`), 'a "quote", a \\ and\na line\ttab');
  assert.equal(value(String.raw`'it\'s'`), "it's");
  assert.equal(value('"one\\\ntwo"'), 'one\ntwo');
  assert.equal(value('"one\\\r\ntwo"'), 'one\ntwo');
  assert.equal(value('[[\nfirst\r\nsecond]]'), 'first\nsecond');
  assert.equal(value('[==[ a ]] b ]=] c ]==]'), ' a ]] b ]=] c ');
  assert.equal(value(String.raw`"\65\066C"`), 'ABC');
});

test('bytes written as \\ddd come back as their character, and those that are none go back as they were', () => {
  assert.equal(value(String.raw`"\195\169\208\182"`), 'éж');
  const text = String.raw`t = { ["a"] = "x\255y\128", ["b"] = 1 }`;
  const written = after(text, (r) => setIn(r, ['c'], get(r, 'a')));
  assert.equal(get(parseLua(written).root, 'c'), get(parseLua(text).root, 'a'));
  assert.match(written, /\["c"\] = "x\\255y\\128"/);
});

test('numbers are read in every form Lua takes, and written with the shortest text that reads back the same', () => {
  const forms = {
    '1e-05': 1e-5,
    '-1.0041036076335e-07': -1.0041036076335e-7,
    '0x1F': 31,
    '.5': 0.5,
    '5.': 5,
    '- 7': -7,
    '1E+3': 1000,
    '-0': -0,
  };
  for (const [text, number] of Object.entries(forms)) assert.equal(value(text), number, text);
  for (const n of [0.1 + 0.2, 1e21, 5e-324, -631792.61475482, 2 ** 53]) {
    assert.equal(get(parseLua(after('t = {}', (r) => setIn(r, ['n'], n))).root, 'n'), n);
  }
});

test('a number key and a text key that look alike are two keys', () => {
  const table = root('{ [1] = "number", ["1"] = "text", name = 2, [-3] = 4 }');
  assert.equal(get(table, 1), 'number');
  assert.equal(get(table, '1'), 'text');
  assert.equal(get(table, 'name'), 2);
  assert.equal(get(table, -3), 4);
  assert.deepEqual(keys(table), [1, '1', 'name', -3]);
});

test('values without a key are numbered from 1, and either separator will do', () => {
  assert.deepEqual(toJS(root('{ 10, 20; 30, }')), [10, 20, 30]);
  assert.deepEqual(toJS(root('{ nil, 5 }')), { 2: 5 });
});

test('comments are not data, whatever they hold', () => {
  const table = root('{ -- a = 1,\n --[[ b = 2,\n } ]] c = 3, --[==[ ]] d ]==] e = "-- no comment" }');
  assert.deepEqual(toJS(table), { c: 3, e: '-- no comment' });
});

test('the last of two entries with one key wins, and nil is no entry', () => {
  assert.deepEqual(toJS(root('{ a = 1, b = 2, a = 3, c = nil, d = somebody }')), { a: 3, b: 2 });
});

test('a table can be a list of thousands or hold thousands of names', () => {
  const names = Array.from({ length: 5000 }, (_, i) => `k${i}`),
    table = root(`{ ${names.map((n, i) => `${n} = ${i}`).join(', ')} }`);
  assert.equal(get(table, 'k4321'), 4321);
  assert.equal(get(setIn(table, ['k4321'], -1), 'k4321'), -1);
});

test('what is not a table of data is refused, with its line', () => {
  refuses('t = {\n a = 1\n b = 2 }', /comma/, 3);
  refuses('t = { , }', /value/);
  refuses('t = { a = 1,, }', /value/);
  refuses('t = { a = "no end\n" }', /does not end/);
  refuses('t = { a = [[no end }', /does not end/);
  refuses('t = { a = os.execute("x") }', /comma/);
  refuses('t = { a = function() end }', /not data/);
  refuses('t = { a = 1 .. 2 }', /number|comma/);
  refuses('t = { a = 12abc }', /number/);
  refuses('t = { a = 1e999 }', /too large/);
  refuses('t = { a = "\\999" }', /255/);
  refuses('t = {} os.exit()', /follows/);
  refuses('t = 5', /table is missing/);
  refuses('', /name/);
  refuses('t = {', /./);
});

test('tables inside tables have a limit, so that a trap cannot freeze the page', () => {
  assert.ok(root(`${'{'.repeat(100)}${'}'.repeat(100)}`));
  refuses(`t = ${'{'.repeat(100000)}`, /too many tables/);
});

test('__proto__ is a key like any other', () => {
  const table = root('{ __proto__ = { polluted = true }, ["constructor"] = 1 }'),
    copy = toJS(table);
  assert.equal({}.polluted, undefined);
  assert.equal(copy.polluted, undefined);
  assert.deepEqual(Object.keys(copy), ['__proto__', 'constructor']);
  assert.ok(sameValue(fromJS(copy), table));
});

const TEXT = `t = 
{
	["a"] = 1e-05, -- a comment that stays
	["list"] = 
	{
		[1] = "one",
		[2] = "two",
		[3] = "three",
	}, -- end of ["list"]
	-- alone on its line
	["empty"] = {},
	["deep"] = 
	{
		["x"] = 0x10,
	}, -- end of ["deep"]
} -- end of t
`;

test('a text that nobody touched comes back as it was', () => {
  assert.equal(
    after(TEXT, (r) => r),
    TEXT,
  );
  assert.equal(
    after(TEXT, (r) => setIn(r, ['deep', 'x'], 16)),
    TEXT,
  );
  assert.equal(
    after(TEXT, (r) => setIn(setIn(r, ['a'], 5), ['a'], 1e-5)),
    TEXT,
  );
});

test('a change rewrites its own lines and no other', () => {
  assert.equal(
    after(TEXT, (r) => setIn(r, ['deep', 'x'], 17)),
    TEXT.replace('0x10', '17'),
  );
  assert.equal(
    after(TEXT, (r) => setIn(r, ['deep', 'y'], { z: true })),
    TEXT.replace('0x10,\n', '0x10,\n\t\t["y"] = \n\t\t{\n\t\t\t["z"] = true,\n\t\t}, -- end of ["y"]\n'),
  );
  assert.equal(
    after(TEXT, (r) => removeIn(r, ['a'])),
    TEXT.replace('\t["a"] = 1e-05, -- a comment that stays\n', ''),
  );
  assert.equal(
    after(TEXT, (r) => setIn(r, ['empty', 1], 'x')),
    TEXT.replace('["empty"] = {},', '["empty"] = \n\t{\n\t\t[1] = "x",\n\t}, -- end of ["empty"]'),
  );
});

test('a list that loses a value closes its hole', () => {
  const shorter = after(TEXT, (r) => setIn(r, ['list'], renumber(removeIn(get(r, 'list'), [2]))));
  assert.equal(shorter, TEXT.replace('[2] = "two"', '[2] = "three"').replace('\t\t[3] = "three",\n', ''));
  assert.deepEqual(list(renumber(root('{ [5] = "b", [2] = "a", x = 1 }'))), ['a', 'b']);
});

test('an entry can be added after one that has no comma, on one line or on several', () => {
  for (const text of ['t = { 1, 2 }', 't = {\n\t[1] = 1,\n\t[2] = 2 -- last\n}', 't = {1,2}', 't = { [1] = 1, [2] = 2 --[[ x ]] }']) {
    assert.deepEqual(toJS(parseLua(after(text, (r) => append(r, 3)[0])).root), [1, 2, 3], text);
  }
});

test('a table off the path is the same object', () => {
  const r = parseLua(TEXT).root,
    next = setIn(r, ['deep', 'x'], 1);
  assert.equal(get(next, 'list'), get(r, 'list'));
  assert.equal(asRead(next), r);
  assert.equal(setIn(r, ['a'], 1e-5), r);
  assert.equal(relist(get(r, 'list'), ['one', 'two', 'three']), get(r, 'list'));
  assert.deepEqual(toJS(assign(next, { a: undefined, b: 2 })), { list: ['one', 'two', 'three'], empty: {}, deep: { x: 1 }, b: 2 });
});

test('plain JavaScript goes in and comes out', () => {
  const plain = { list: [1, 'two', { three: true }], table: { 7: 'seven', name: 'x' } };
  const doc = newDoc('t', plain);
  assert.deepEqual(toJS(doc.root), plain);
  assert.ok(isTable(get(doc.root, 'list')));
  assert.equal(get(doc.root, 'table', 7), 'seven');
  assert.equal(serialize(doc), doc.text);
  for (const bad of [Infinity, NaN, () => 1, null]) assert.throws(() => setIn(doc.root, ['x'], bad), TypeError);
});

test('a list written without its keys keeps its places when one goes away or comes', () => {
  const doc = parseLua('a = { "x", "y", { ["b"] = 1 }, "z" }');
  const changes = [
    (root) => removeIn(root, [2]),
    (root) => removeIn(root, [1]),
    (root) => relist(root, list(root).slice(1)),
    (root) => setIn(removeIn(root, [2]), [2], 'new'),
    (root) => append(root, 'last')[0],
    (root) => setIn(removeIn(root, [2]), [3, 'b'], 5),
  ];
  for (const change of changes) {
    const root = change(doc.root),
      text = serialize({ ...doc, root });
    assert.ok(sameValue(parseLua(text).root, root), text);
  }
});
