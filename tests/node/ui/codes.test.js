/** The core, the generator and the exports say codes; the screen has a sentence for each. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { TARGET_KINDS } from '../../../src/core/contacts.js';
import { JOBS } from '../../../src/core/jobs.js';
import { optionsFor } from '../../../src/core/options.js';
import { taskParams } from '../../../src/core/ops/jobs.js';
import { listOperations } from '../../../src/core/ops/registry.js';
import { WEAPON_KINDS } from '../../../src/core/weapons.js';
import { draw } from '../../../src/engine/draw.js';
import { OBJECTIVE_KINDS } from '../../../src/engine/kinds.js';
import { REASONS, REFUSALS, UNSPENT } from '../../../src/engine/why.js';
import { flatland } from '../engine/flatland.js';
import { EVERYTHING, blank, orderWith } from '../engine/mission_kit.js';
import { FAMILIES } from '../../../src/ui/panels/equipment/jobs.js';
import { smallMission, tables } from '../core/helpers.js';

const root = new URL('../../../src/', import.meta.url);
const texts = Object.keys(JSON.parse(readFileSync(new URL('i18n/fr.json', root), 'utf8')));
const has = key => texts.some(text => text === key || text.startsWith(`${key}.`));
const allHave = (codes, keysOf) => assert.deepEqual([...new Set(codes)].filter(code => !keysOf(code).some(has)), []);

const codesOf = (folder, pattern, wanted = () => true) => readdirSync(new URL(folder, root), { recursive: true })
  .filter(name => name.endsWith('.js') && wanted(name))
  .flatMap(name => [...readFileSync(new URL(`${folder}${name}`, root), 'utf8').matchAll(pattern)].map(([, code]) => code));

/** Mistakes of a caller, which no user can make; OPERATION_FAILED carries the refusal of an operation, and that one is said. */
const CALLER = ['UNKNOWN_OPERATION', 'MISSING_FIELD', 'UNKNOWN_FIELD', 'NESTED_BATCH', 'NOT_IN_A_BATCH', 'RADIUS_WITHOUT_CENTER',
  'OPERATION_FAILED'];
/** A task keeps them as they are: no field sets them. */
const NOT_SHOWN = ['priority', 'carrier'];
/** No screen has them yet: the sentences for what they refuse come with it. */
const later = name => /trigger|file/.test(name);
const others = codes => codes.filter(code => !CALLER.includes(code));

test('what an operation refuses is said', () => {
  const refused = listOperations().filter(({ name }) => !later(name)).flatMap(({ refuses }) => refuses.map(({ code }) => code));
  assert.ok(refused.length > 100);
  allHave(others(refused), code => [`refusal.${code}`]);
});

test('what the core notes in passing is said', () => {
  const noted = codesOf('core/', /(?:code: |say\(|new Refusal\()'([A-Z_]+)'/g, name => !/trigger/.test(name));
  allHave(others(noted), code => [`refusal.${code}`, `warning.${code}`, `check.${code}`, `order.role.${code}`]);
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
  allHave(UNSPENT, code => [`unspent.${code}`]);
});

test('every role that the generator can name has its words', () => {
  // what its sources write: the role of a refusal, the slot of a group, what the purse buys; that of `add_flight` is another word
  const written = codesOf('engine/',
    /(?:(?<!player: \w+, )role: |slot: |nothing\(|orRefuse\(|said\([^']*, |\.(?:add|addSecond|cover)\()['`]([a-zA-Z]+)/g);
  assert.ok(new Set(written).size > 10);
  // and what it says over many orders
  const said = OBJECTIVE_KINDS.flatMap(kind => ['easy', 'hard'].flatMap(difficulty => ['A', 'B'].flatMap(seed => {
    const players = { flights: [{ type: 'Mi-24P', count: 1 }] };
    const order = orderWith({ seed, difficulty, objective: { kind }, extras: EVERYTHING, players });
    return draw(order, { terrain: flatland, state: blank(), tables }).refused.map(({ role }) => role);
  })));
  assert.ok(said.length > 0);
  allHave([...written, ...said], role => [`draw.role.${role}`]);
});

test('what an export leaves out is said', () => {
  allHave(codesOf('export/', /code: '([A-Z_]+)'/g), code => [`told.${code}`]);
});

test('all that a group can be told has its words: tasks, options and their values, weapons, kinds of targets', () => {
  const jobs = Object.keys(JOBS), shown = Object.values(taskParams()).flatMap(({ properties }) => Object.keys(properties));
  allHave(jobs, job => [`job.${job}`]);
  assert.deepEqual(jobs.filter(job => !texts.includes(`job.${job}.ask`)), []);
  assert.deepEqual(Object.values(FAMILIES).flat().sort(), [...jobs].sort());              // each is in the list, once
  allHave(shown.filter(name => !NOT_SHOWN.includes(name)), name => [`task.${name}`]);
  allHave(WEAPON_KINDS, kind => [`task.weapon.${kind}`]);
  allHave(TARGET_KINDS, kind => [`contact.${kind}`]);
  const options = ['plane', 'helicopter', 'vehicle', 'ship'].flatMap(optionsFor);
  allHave(options.map(({ option }) => option), option => [`conduct.${option}`]);
  allHave(options.flatMap(({ option, values = [] }) => values.map(value => `${option}.${value}`)), key => [`conduct.${key}`]);
});

test('every role that a type can have, and every use of a loadout, has its words', () => {
  allHave(Object.values(tables.aircraft.types).flatMap(info => info.tasks ?? []), task => [`flight.task.${task.replaceAll(' ', '')}`]);
  allHave(Object.values(tables.loadouts.types).flat().flatMap(({ roles }) => roles), role => [`load.role.${role}`]);
});
