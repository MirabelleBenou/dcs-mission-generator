import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { emptyTemplate } from '../../../../src/core/templates-own.js';
import { areKept, forgetOwn, keepOwn, newOwn, ownTemplates, takeIn, templateById } from '../../../../src/ui/panels/templates/shelf.js';

const KEY = 'templates_v1';
let isFull = false;

/** What the page has under `localStorage`. */
function storage() {
  const kept = new Map();
  return { getItem: key => kept.get(key) ?? null, setItem: (key, value) => {
    if (isFull) throw new Error('full');
    kept.set(key, value);
  } };
}

beforeEach(() => {
  isFull = false;
  globalThis.localStorage = storage();
});

const make = (name, type = 'T-55') => ({ ...emptyTemplate(newOwn(name)),
  units: [{ type, part: 'site', ahead: 0, right: 0, headingDeg: 0 }] });

test('a template is kept, changed in its place, and forgotten', () => {
  const first = make('A'), second = make('B');
  for (const own of [first, second, { ...first, name: 'C' }]) keepOwn(own);
  assert.ok(areKept());
  assert.deepEqual(ownTemplates().map(({ name }) => name), ['B', 'C']);
  assert.equal(templateById(first.id).name, 'C');
  forgetOwn(first.id);
  assert.equal(templateById(first.id), null);
  assert.equal(templateById('east-sa8').id, 'east-sa8');
});

test('two templates never have the same name nor the same id', () => {
  keepOwn(make('A'));
  const other = newOwn('A');
  assert.notEqual(other.name, 'A');
  assert.notEqual(other.id, ownTemplates()[0].id);
});

test('a file adds what is not there yet, and takes the place of nothing', () => {
  const mine = make('A');
  keepOwn(mine);
  const added = takeIn([mine, { ...mine, units: make('A', 'T-72B').units }]);
  assert.equal(added.length, 1);
  assert.notEqual(added[0].id, mine.id);
  assert.deepEqual(ownTemplates().map(({ units }) => units[0].type), ['T-72B', 'T-55']);
  assert.deepEqual(takeIn(added), []);
});

test('what this version cannot read stays on the device, out of sight', () => {
  const later = { id: 'own-later', shape: 'unknown' };
  localStorage.setItem(KEY, JSON.stringify([later]));
  assert.deepEqual(ownTemplates(), []);
  keepOwn(make('A'));
  assert.deepEqual(JSON.parse(localStorage.getItem(KEY))[0], later);
  assert.equal(ownTemplates().length, 1);
});

test('a device that keeps nothing says so, and the template lasts as long as the page', () => {
  isFull = true;
  const own = make('A');
  keepOwn(own);
  assert.equal(areKept(), false);
  assert.equal(ownTemplates()[0].id, own.id);
  isFull = false;
  keepOwn(own);
  assert.equal(areKept(), true);
  assert.equal(JSON.parse(localStorage.getItem(KEY)).length, 1);
});
