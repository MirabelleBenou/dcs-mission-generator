/**
 * Our files next to the page and the models of the formats of DCS Mission Plan, `formats/` of its repository, copied as they are in
 * tests/fixtures/formats with the commit that they come from. The models have no example of everything: a key that none of them has must be
 * named by the page. What is ours alone is listed here, and the readers pass over it.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { exportLayers } from '../../../src/export/layers.js';
import { exportPackage, exportPackages } from '../../../src/export/packages.js';
import { exportWork } from '../../../src/export/work.js';
import { HOME, Mission, randomMission, strike } from './missions.js';

const read = (name) => fs.readFileSync(new URL(`../../fixtures/formats/${name}`, import.meta.url), 'utf8');
const model = (name) => JSON.parse(read(`${name}.json`));
/** The words that the page writes as code. */
const NAMED = new Set([...read('README.md').matchAll(/`([\w.]+)`/g)].flatMap(([, words]) => words.split('.')));
const opened = ({ keys, ...file }) => {
  const parsed = Object.entries(keys).map(([key, text]) => [key, JSON.parse(text)]);
  return { ...file, keys: Object.fromEntries(parsed) };
};

/** Tables whose keys are numbers, names or the business of DCS: a model cannot have them all. */
const FREE = /\.(points|times|radios|channels|pylons|AddPropAircraft|addPropIn|callsign|csRaw|settings|task|payloadIn)$/;
const OURS = ['team'];

/** The paths of the keys of a value: `flights[].units[].type`; the places of a free table are all `*`. */
function pathsOf(value, at = '', found = new Set()) {
  if (Array.isArray(value)) value.forEach((inside) => pathsOf(inside, `${at}[]`, found));
  else if (value && typeof value === 'object') {
    for (const [key, inside] of Object.entries(value)) {
      const path = FREE.test(at) || /^\d+$/.test(key) ? `${at}.*` : at ? `${at}.${key}` : key;
      found.add(path);
      if (!OURS.includes(path) && !/\.(task|callsign|csRaw|settings|payload|payloadIn)$/.test(path)) pathsOf(inside, path, found);
    }
  }
  return found;
}

const missions = () => [strike(), ...Array.from({ length: 25 }, (_, n) => randomMission(n))].map(({ state }) => state);
const LEVELS = ['known', 'exact', 'none'];

function assertKnown(file, known, what) {
  const isNamed = (path) => path.endsWith('*') || NAMED.has(path.split('.').at(-1)),
    isKnown = (path) => known.has(path) || OURS.includes(path) || isNamed(path);
  assert.deepEqual([...pathsOf(file)].filter((path) => !isKnown(path)), [], what);
}

const known = {
  package: pathsOf(model('flight-package-v2')),
  layers: pathsOf(model('layers-v1')),
  work: pathsOf(opened(model('work-v1'))),
};

test('every key of our files is one that Mission Plan knows', () => {
  for (const [n, state] of missions().entries()) {
    for (const intel of LEVELS) {
      const options = { intel, seed: 's', createdAt: '2026-01-02T03:04:05.000Z', version: 'MG-V1.2.3' },
        { file } = exportPackage(state, options),
        work = opened(exportWork(state, options).file),
        { route_layers_v1: layers, ...keys } = work.keys;
      if (file) assertKnown(file, known.package, `package ${n} ${intel}`);
      for (const one of [layers, exportLayers(state, options).file]) assertKnown(one, known.layers, `layers ${n} ${intel}`);
      assertKnown({ ...work, keys }, known.work, `work ${n} ${intel}`);
      assert.equal(work.version, 'MG-V1.2.3');
    }
  }
});

test('a key that nobody knows is found', () => {
  const { file } = exportPackage(strike().state);
  file.flights[0].units[0].seatbelt = true;
  assert.throws(() => assertKnown(file, known.package, 'package'), /seatbelt/);
});

test('one package has every flight, the same as the packages of one flight', () => {
  for (const state of missions()) {
    const { files } = exportPackages(state),
      { file } = exportPackage(state);
    if (!files.length) assert.equal(file, null);
    else assert.deepEqual(file, { ...files[0].file, flights: files.flatMap((one) => one.file.flights) });
  }
});

test('the first point takes off in the package, and is a plain one in the copy of the work file', () => {
  const { state } = strike(),
    { flights } = opened(exportWork(state).file).keys.flight_set_v1;
  for (const [i, packed] of exportPackage(state).file.flights.entries()) {
    const kept = flights[i].route.points[1],
      left = packed.route.points[1];
    assert.deepEqual([kept.type, kept.action, 'airdromeId' in kept], ['Turning Point', 'Turning Point', false]);
    assert.deepEqual([left.type, left.airdromeId], ['TakeOffParking', 38]);
    assert.deepEqual({ ...packed.route.points, 1: kept }, flights[i].route.points);
  }
});

test('the hours that were set go with the route, that of the target under its label, and no other', () => {
  const timesOf = (state, options) => exportPackage(state, options).file.flights.map(({ route }) => route.times);
  const over = { t: '05:47:00', fixed: 'locked', label: 'TGT' };
  for (const intel of LEVELS) {
    const [times] = timesOf(strike().state, { intel });
    assert.deepEqual(Object.values(times), [over], intel);
  }
  for (const state of missions()) {
    const { flight_set_v1: set, route_set_v1: planned } = opened(exportWork(state).file).keys;
    for (const [i, { route }] of (exportPackage(state).file?.flights ?? []).entries()) {
      const times = route.times ?? {},
        labels = Object.values(times).filter(({ label }) => label);
      assert.ok(Object.keys(times).every((key) => key !== '1' && key in route.points));
      assert.ok(Object.values(times).every(({ t, fixed }) => /^\d\d:\d\d:\d\d$/.test(t) && fixed === 'locked'));
      assert.ok(labels.length < 2);
      assert.deepEqual(set.flights[i].route.times, route.times, 'the copy of the work file');
      const { points = [] } = planned.routes.find(({ rid }) => rid === set.flights[i].routeLink?.rid) ?? {};
      for (const [at, { t, tLock }] of points.entries()) assert.deepEqual([t, tLock], [times[at + 1]?.t, times[at + 1] && true]);
    }
  }
});

test('an hour that the author holds goes too, but for a point that is told elsewhere', () => {
  const m = new Mission(),
    site = { x: 150000, y: 50000 };
  m.flight('blue', 'HIND 1', 'Mi-24P', 1, [HOME, { x: 140000, y: 50000, etaS: 900, isHeld: true }, { ...site, etaS: 1200, isHeld: true },
    { x: 160000, y: 50000, etaS: 1500 }], { base: 38 });
  m.vehicles('red', { x: site.x + 100, y: site.y }, ['T-55']);
  const heldIn = (intel) => Object.keys(exportPackage(m.state, { intel }).file.flights[0].route.times);
  assert.deepEqual(heldIn('exact'), ['2', '3']);
  assert.deepEqual(heldIn('known'), ['2']);
});

test('the frequency of a flight is a number: HQ takes nothing else', () => {
  for (const state of missions())
    for (const { groupFrequency } of exportPackage(state).file?.flights ?? [])
      assert.ok(groupFrequency === null || Number.isFinite(groupFrequency));
});
