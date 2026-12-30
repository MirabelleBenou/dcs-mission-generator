/** The page is for every squadron: no text of its own names an aircraft, or takes who reads for a pilot. */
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

/** The page speaks to who makes the mission, and that is not always a pilot. The briefing speaks to the players: it is not here. */
const word = (text) => new RegExp(`(?<!\\p{L})(${text})(?!\\p{L})`, 'iu');
const PILOT = {
  'src/i18n/fr.json': [
    word('(ton|ta|tes) (appareil|avion|hélico|hélicoptère|vol|camp|base|route|équipage|escorte|rôle|cockpit|ailier)s?'),
    word('tu (voles|pilotes|décolles|atterris|attaques)'), word('avec toi|t’accompagn\\p{L}*|des pilotes|de pilotes?')],
  'src/i18n/en.json': [
    word('your (own )?(aircraft|plane|helicopter|flight|side|base|airfield|route|way|crew|escort|role|cockpit|wingman)s?'),
    word('you (fly|flew|take off|land|attack)'), word('(fly|flies|flew|comes?|came) with you')],
};
PILOT['README.md'] = PILOT['src/i18n/en.json'];

for (const [file, wordings] of Object.entries(PILOT))
  test(`nobody is taken for a pilot in ${file}`, () => {
    const lines = readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8').split('\n');
    assert.deepEqual(lines.filter((line) => wordings.some((wording) => wording.test(line))), []);
  });
