/** The page is for every squadron: no text of its own names an aircraft, as if it knew who reads. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { tables } from '../engine/mission_kit.js';

const { types } = tables.aircraft, flown = Object.keys(types).filter((type) => types[type].task);
/** 'Mi-24P' and 'F-16C_50' are also « Mi-24 » and « F-16 ». */
const names = new Set(flown.flatMap((type) => [type, types[type].name?.fr ?? types[type].name ?? type])
  .flatMap((name) => [name, name.match(/^[A-Z][A-Za-z]*-?\d+/)?.[0]]).filter(Boolean));
names.delete('Hawk');                                          // the texts speak of the missile, not of the trainer

for (const file of ['src/i18n/fr.json', 'src/i18n/en.json', 'README.md'])
  test(`no aircraft in ${file}`, () => {
    const text = readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
    const isIn = (name) => new RegExp(`(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`).test(text);
    assert.deepEqual([...names].filter(isIn), []);
  });
