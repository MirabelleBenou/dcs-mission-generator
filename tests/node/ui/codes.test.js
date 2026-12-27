/** The core, the generator and the exports say codes; the screen has a sentence for each. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { listOperations } from '../../../src/core/ops/registry.js';
import { REASONS, REFUSALS } from '../../../src/engine/why.js';
import { smallMission, tables } from '../core/helpers.js';

const root = new URL('../../../src/', import.meta.url);
const texts = Object.keys(JSON.parse(readFileSync(new URL('i18n/fr.json', root), 'utf8')));
const has = key => texts.some(text => text === key || text.startsWith(`${key}.`));
const allHave = (codes, keysOf) => assert.deepEqual([...new Set(codes)].filter(code => !keysOf(code).some(has)), []);

const codesOf = (folder, pattern, wanted = () => true) => readdirSync(new URL(folder, root), { recursive: true })
  .filter(name => name.endsWith('.js') && wanted(name))
  .flatMap(name => [...readFileSync(new URL(`${folder}${name}`, root), 'utf8').matchAll(pattern)].map(([, code]) => code));

/** Mistakes of a caller, which no user can make; OPERATION_FAILED carries the refusal of an operation, and that one is said. */
const CALLER = ['MISSING_FIELD', 'UNKNOWN_FIELD', 'NESTED_BATCH', 'NOT_IN_A_BATCH', 'RADIUS_WITHOUT_CENTER', 'OPERATION_FAILED'];
/** No screen has them yet: the sentences for what they refuse come with it. */
const later = name => /trigger|file|payload|task/.test(name);
const refusedLater = listOperations().filter(({ name }) => later(name)).flatMap(({ refuses }) => refuses.map(({ code }) => code));
const others = codes => codes.filter(code => !CALLER.includes(code));

test('what an operation refuses is said', () => {
  const refused = listOperations().filter(({ name }) => !later(name)).flatMap(({ refuses }) => refuses.map(({ code }) => code));
  assert.ok(refused.length > 100);
  allHave(others(refused), code => [`refusal.${code}`]);
});

test('what the core notes in passing is said', () => {
  const noted = codesOf('core/', /(?:code: |say\()'([A-Z_]+)'/g, name => !name.startsWith('triggers/'))
    .filter(code => !refusedLater.includes(code));
  allHave(others(noted), code => [`refusal.${code}`, `warning.${code}`, `check.${code}`]);
});

test('each check has its name, and says what is wrong', async () => {
  const codes = check(await smallMission(), { terrain: null, tables }).map(({ code }) => code);
  assert.ok(codes.length > 10);
  allHave(codes, code => [`check.${code}`]);
  allHave(codes, code => [`check.${code}.wrong`]);
});

test('the generator gives its reasons and its refusals in sentences', () => {
  allHave(Object.keys(REASONS), code => [`why.${code}`]);
  allHave(REFUSALS, code => [`draw.${code}`]);
});

test('what an export leaves out is said', () => {
  allHave(codesOf('export/', /code: '([A-Z_]+)'/g), code => [`told.${code}`]);
});
