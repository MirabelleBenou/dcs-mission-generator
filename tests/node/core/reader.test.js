import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { blankMission } from '../../../src/core/blank.js';
import { get, isTable, keys, serialize } from '../../../src/core/lua.js';
import { createStore } from '../../../src/core/store.js';
import { WORKS } from './cases.js';
import { handMadeTerrain, smallStore, tables } from './helpers.js';

const DUMP = fileURLToPath(new URL('../../fixtures/dump.lua', import.meta.url));
const lua = ['lua5.1', 'luajit', 'lua', 'lua5.3', 'lua5.4', 'texlua'].find((name) => !spawnSync(name, ['-v']).error);

const escaped = (value) => String(value).replace(/[\x00-\x1f\x7f\\]/g, (c) => `\\${String(c.charCodeAt(0)).padStart(3, '0')}`);

/** The same lines as dump.lua, from our tree. */
function linesOf(value, at = '', found = new Map()) {
  if (!isTable(value)) return found.set(at, value);
  found.set(at, 'table');
  for (const key of keys(value)) linesOf(get(value, key), `${at}/${typeof key === 'number' ? '#' : ''}${escaped(key)}`, found);
  return found;
}

function readByLua(doc) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-')),
    file = path.join(folder, 'table.lua');
  try {
    fs.writeFileSync(file, serialize(doc));
    const lines = execFileSync(lua, [DUMP, file, doc.name], { maxBuffer: 2 ** 28 })
      .toString('utf8')
      .split('\n')
      .filter(Boolean);
    return new Map(
      lines
        .map((line) => line.split('\t'))
        .map(([at, type, value]) => [
          at,
          type === 'number' ? Number(value) : type === 'boolean' ? value === 'true' : type === 'table' ? 'table' : value,
        ]),
    );
  } finally {
    fs.rmSync(folder, { recursive: true });
  }
}

function requireSame({ docs }) {
  for (const doc of Object.values(docs)) {
    const ours = linesOf(doc.root),
      theirs = readByLua(doc);
    assert.equal(theirs.size, ours.size, doc.name);
    for (const [at, value] of ours)
      assert.equal(theirs.get(at), typeof value === 'string' && value !== 'table' ? escaped(value) : value, at);
  }
}

test('a real Lua reads a blank mission as we do', { skip: !lua && 'no Lua here' }, () => {
  requireSame(blankMission(tables));
});

test('a real Lua reads as we do a mission where every operation has been at work', { skip: !lua && 'no Lua here' }, async () => {
  const terrain = handMadeTerrain(),
    { store } = await smallStore({ terrain }),
    fresh = createStore(blankMission(tables), { terrain, tables });
  const done = Object.entries(WORKS)
    .filter(([op]) => op !== 'new_mission')
    .map(([op, input]) => store.run(op, input).ok);
  assert.ok(done.filter(Boolean).length > 20);
  requireSame(store.state);
  for (const op of ['add_group', 'add_flight', 'add_static', 'place_template', 'add_zone', 'add_target', 'set_weather', 'set_briefing'])
    assert.ok(fresh.run(op, WORKS[op]).ok, op);
  requireSame(fresh.state);
});
