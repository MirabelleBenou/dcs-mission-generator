/** What the tests of the core share: the small mission of tests/fixtures/mission, a terrain made by hand, and a store on both. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadTables } from '../../../src/core/tables.js';
import { openMiz } from '../../../src/core/miz.js';
import { packedEntry, storedEntry, writeZip } from '../../../src/core/zip.js';
import { createStore } from '../../../src/core/store.js';
import { serialize } from '../../../src/core/lua.js';

export const tables = loadTables();

const FOLDER = new URL('../../fixtures/mission/', import.meta.url);
const FILES = {
  mission: 'mission.lua',
  options: 'options.lua',
  warehouses: 'warehouses.lua',
  'l10n/DEFAULT/dictionary': 'l10n/DEFAULT/dictionary.lua',
  'l10n/DEFAULT/mapResource': 'l10n/DEFAULT/mapResource.lua',
  'l10n/DEFAULT/script.lua': 'l10n/DEFAULT/script.lua',
};

export const bytesOf = (text) => new TextEncoder().encode(text);

/** The files of the small mission, as text; `changes` replaces some, null takes one away. */
export function missionFiles(changes = {}) {
  const files = Object.fromEntries(Object.entries(FILES).map(([name, file]) => [name, fs.readFileSync(new URL(file, FOLDER), 'utf8')]));
  return Object.fromEntries(Object.entries({ theatre: 'Syria', ...files, ...changes }).filter(([, text]) => text !== null));
}

/** The bytes of a .miz that holds these files. */
export async function mizOf(files) {
  const pack = ([name, text]) => (name === 'theatre' ? storedEntry(name, bytesOf(text)) : packedEntry(name, bytesOf(text)));
  return writeZip(await Promise.all(Object.entries(files).map(pack)));
}

/** The small mission, opened. */
export async function smallMission(changes) {
  return openMiz(await mizOf(missionFiles(changes)));
}

/** Makes infantry of the reserve and of the convoy of the small mission: nobody else waits for a helicopter. */
export const ON_FOOT = [51, 31, 32, 33].map((unitId) => ['set_unit', { unitId, type: 'Infantry AK' }]);

/** The text of every document of a state. */
export function textsOf({ docs }) {
  return Object.fromEntries(Object.entries(docs).map(([name, doc]) => [name, doc && serialize(doc)]));
}

/** The lines that one text has and the other has not. */
export function changedLines(before, after) {
  const count = (text) => text.split('\n').reduce((m, line) => m.set(line, (m.get(line) ?? 0) + 1), new Map());
  const [a, b] = [count(before), count(after)];
  const only = (m, other) => [...m].flatMap(([line, n]) => Array(Math.max(0, n - (other.get(line) ?? 0))).fill(line.trim()));
  return { gone: only(a, b), come: only(b, a) };
}

const LAKE = { x: [-13000, -11000], y: [52000, 53000] };
const WOOD = { x: [-26000, -25000], y: [60000, 66000] };
/** A glade in the wood, wide enough for a pad and for nothing beside it. */
const GLADE = { x: [-25540, -25460], y: [62960, 63040] };
const inside = (box, { x, y }) => x >= box.x[0] && x <= box.x[1] && y >= box.y[0] && y <= box.y[1];

/**
 * A flat land with a lake, a wood, a hill, two airfields, and one road along x = -10000 that winds (half as long again as the straight
 * line); south of x = -300000 the sea, east of y = 400000
 * nothing.
 */
export function handMadeTerrain() {
  const nearest = ({ x, y }, maxM) => (Math.abs(x + 10000) <= maxM ? { x: -10000, y, distanceM: Math.abs(x + 10000) } : null);
  const stand = (id, x, y, takes, size) => {
    const holds = { plane: takes.includes('plane'), helicopter: takes.includes('helicopter') };
    return { id, name: String(id + 3), x, y, ...holds, sheltered: false, lengthM: size, widthM: size, heightM: size / 2 };
  };
  return {
    theatre: 'Syria',
    ground(point) {
      if (point.y > 400000) return 'outside';
      if (point.x < -300000 || inside(LAKE, point)) return 'water';
      if (inside(WOOD, point) && !inside(GLADE, point)) return 'forest';
      return Math.hypot(point.x - 221470, point.y + 33250) < 800 ? 'airfield' : 'free';
    },
    slopeDeg: ({ x, y }) => (Math.hypot(x - 90000, y - 90000) < 500 ? 40 : 2),
    roads: {
      nearest,
      path: (a, b) =>
        nearest(a, 200) && nearest(b, 200) ? { points: [a, b], lengthM: 1.5 * Math.hypot(a.x - b.x, a.y - b.y), offRoadM: [0, 0] } : null,
    },
    airfields: [
      {
        id: 16,
        name: 'North field',
        x: 221470,
        y: -33250,
        runways: [{ ends: ['09', '27'], headingDeg: 90, lengthM: 3000, widthM: 45 }],
        stands: [
          stand(7, 221469.5, -33253.5, ['plane'], 30),
          stand(8, 221520.5, -33260.5, ['plane'], 30),
          stand(9, 221570, -33260, ['plane'], 30),
          stand(10, 221620, -33260, ['plane'], 12),
          stand(11, 221670, -33260, ['helicopter'], 30),
          stand(12, 221720, -33260, ['plane', 'helicopter'], 30),
        ],
      },
      {
        id: 14,
        name: 'East field',
        x: 9000,
        y: 74000,
        runways: [],
        stands: [stand(1, 9000, 74100, ['helicopter'], 30), stand(2, 9000, 74200, ['helicopter'], 30)],
      },
    ],
  };
}

/** A store on the small mission, and what the tests ask of one operation. */
export async function smallStore({ terrain = null, changes } = {}) {
  const store = createStore(await smallMission(changes), { terrain, tables });
  return {
    store,
    /** Runs an operation that must work. */
    does(op, input) {
      const result = store.run(op, input);
      assert.ok(result.ok, `${op}: ${JSON.stringify(result.error)}`);
      return result;
    },
    /** Runs an operation that must be refused with this code, and must change nothing. */
    refuses(op, input, code) {
      const before = store.state,
        result = store.run(op, input);
      assert.equal(result.ok, false, `${op} was not refused`);
      assert.equal(result.error.code, code, JSON.stringify(result.error));
      assert.equal(store.state, before);
      return result.error.params;
    },
  };
}

/** Undoes everything: the texts must be those of the start, to the byte. */
export function undoesAll(store, before) {
  while (store.undo());
  sameTexts(textsOf(store.state), before);
}

/** Two sets of texts are the same, to the byte; if not, says the first line that differs, and not the whole of a mission. */
export function sameTexts(actual, expected) {
  assert.deepEqual(Object.keys(actual), Object.keys(expected));
  for (const [name, text] of Object.entries(expected)) {
    if (actual[name] === text) continue;
    const lines = String(actual[name]).split('\n'),
      at = String(text)
        .split('\n')
        .findIndex((line, i) => line !== lines[i]);
    assert.fail(`${name}, line ${at + 1}: ${JSON.stringify(lines[at])}, not ${JSON.stringify(String(text).split('\n')[at])}`);
  }
}
