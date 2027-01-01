import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { t, useLanguage } from '../../../src/ui/i18n.js';
import { toldTexts } from '../../../src/ui/life.js';

const root = new URL('../../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const texts = { fr: JSON.parse(read('src/i18n/fr.json')), en: JSON.parse(read('src/i18n/en.json')) };

test('both languages have the same keys, each with a text and the same parameters', () => {
  assert.deepEqual(Object.keys(texts.fr).sort(), Object.keys(texts.en).sort());
  const parameters = text => (text.match(/\{\w+\}/g) || []).sort();
  for (const [key, french] of Object.entries(texts.fr)) {
    assert.ok(french.trim() && texts.en[key].trim(), key);
    assert.deepEqual(parameters(french), parameters(texts.en[key]), key);
  }
});

test('French has its thin spaces and its curved apostrophes', () => {
  for (const [key, text] of Object.entries(texts.fr)) {
    assert.doesNotMatch(text, / [;:?!»]|« |[^\s\u00a0\u202f][?!»;]|'/, `${key}: ${text}`);
  }
});

test('a number that can be one has its singular', () => {
  const several = ['check.MANY_UNITS.wrong'];                 // hundreds of vehicles
  for (const [language, all] of Object.entries(texts)) {
    for (const [key, text] of Object.entries(all)) {
      if (/\.(one|other)$/.test(key) || several.includes(key)) continue;
      assert.doesNotMatch(text, /\{(points|count|good|maximum)\}\s\p{L}{4,}/u, `${language}: ${key}`);
    }
  }
});

test('every key written in the code has a text', () => {
  const files = readdirSync(new URL('src/', root), { recursive: true }).filter(name => name.endsWith('.js'));
  const known = key => key in texts.fr || `${key}.other` in texts.fr;
  for (const file of files) {
    for (const [, key] of read(`src/${file}`).matchAll(/(?<![\w$.])t\('([^']+)'/g)) assert.ok(known(key), `${file}: ${key}`);
  }
});

test('a text takes its parameters, its numbers and its plural from the language', () => {
  useLanguage('fr', { 'groups.one': '{n} groupe', 'groups.other': '{n} groupes de {name}', plain: 'Déjà {n} fois' });
  assert.equal(t('groups', { n: 1 }), '1 groupe');
  assert.equal(t('groups', { n: 0 }), '0 groupe');
  assert.equal(t('groups', { n: 1316, name: '{n} $& <b>' }), '1\u202f316 groupes de {n} $& <b>');
  assert.equal(t('plain', { n: 2 }), 'Déjà 2 fois');
  useLanguage('fr', texts.fr);
  assert.match(t('check.TOO_RECENT.wrong', { type: 'T-55', from: 1984 }), / 1984\.$/, 'a year is no quantity');
  assert.match(t('draw.DATE_OUT_OF_PERIOD', { year: 1999 }), /^1999 /);
  useLanguage('en', { 'groups.one': '{n} group', 'groups.other': '{n} groups' });
  assert.equal(t('groups', { n: 0 }), '0 groups');
  assert.equal(t('groups', { n: 1316 }), '1,316 groups');
});

test('what the life of a base could not do agrees with how many it put', () => {
  const said = (code, placed) => toldTexts([{ code, params: { base: 'Hama', ship: 'Tarawa', placed, wanted: 16 } }])[0];
  const words = { fr: { FEWER_AIRCRAFT: 'appareil', FEWER_BY_PAD: 'hélicoptère', DECK_FEWER: 'appareil' },
    en: { FEWER_AIRCRAFT: 'aircraft', FEWER_BY_PAD: 'helicopter', DECK_FEWER: 'aircraft' } };
  const plural = (language, word) => (word === 'aircraft' ? word : `${word}s`);
  for (const [language, codes] of Object.entries(words)) {
    useLanguage(language, texts[language]);
    const of = language === 'fr' ? 'sur' : 'out of';
    for (const [code, word] of Object.entries(codes)) {
      assert.ok(said(code, 1).includes(`: 1 ${word} ${of} 16`), said(code, 1));
      assert.ok(said(code, 3).includes(`: 3 ${plural(language, word)} ${of} 16`), said(code, 3));
    }
  }
});

test('a missing text is said in the console and shows its key', context => {
  const said = context.mock.method(console, 'error', () => {});
  assert.equal(t('nowhere'), 'nowhere');
  assert.equal(said.mock.callCount(), 1);
});

test('a year is never written as a quantity, whatever its text calls it', () => {
  /** What comes before a parameter that is a year. */
  const BEFORE_A_YEAR = /(?:\ben|\bdepuis|\bjusqu’en|à partir de|\bin|\bsince|\buntil|\bstarts in|\bto)\s\{(year|first|from|to|until)\}/giu;
  for (const [language, all] of Object.entries(texts)) {
    useLanguage(language, all);
    for (const key of ['order.tooEarly', 'order.tooEarly.text', 'order.tooEarly.move']) {
      assert.match(t(key, { year: 1961 }), /1961/, `${language}: ${key}`);
    }
    for (const [key, text] of Object.entries(all)) {
      for (const [, name] of text.matchAll(BEFORE_A_YEAR)) assert.match(t(key, { [name]: 1961, n: 2 }), /1961/, `${language}: ${key}`);
    }
  }
});
