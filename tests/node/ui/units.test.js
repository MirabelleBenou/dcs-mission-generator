import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { useLanguage } from '../../../src/ui/i18n.js';
import { distanceText, heightField, heightText, speedField, speedText, useUnits, wayText } from '../../../src/ui/units.js';

const texts = code => JSON.parse(readFileSync(new URL(`../../../src/i18n/${code}.json`, import.meta.url), 'utf8'));
const plain = text => text.replace(/\u00a0/g, ' ');
useLanguage('fr', texts('fr'));
afterEach(() => {
  useLanguage('fr', texts('fr'));
  useUnits({ distance: 'km', altitude: 'm' });
});

test('distances, heights and speeds are written in the units that the user chose', () => {
  const written = () => [distanceText(43000), distanceText(2500), distanceText(400), heightText(1200), speedText(220)].map(plain);
  assert.deepEqual(written(), ['43 km', '2,5 km', '400 m', '1 200 m', '220 km/h']);
  useUnits({ distance: 'nm', altitude: 'ft' });
  assert.deepEqual(written(), ['23 NM', '1,3 NM', '0,2 NM', '3 937 ft', '119 kt']);
  useLanguage('en', texts('en'));
  assert.deepEqual(written(), ['23 NM', '1.3 NM', '0.2 NM', '3,937 ft', '119 kt']);
});

test('what is too short for miles is written as a height, never as zero', () => {
  useUnits({ distance: 'nm', altitude: 'ft' });
  assert.equal(distanceText(45), '148 ft');
  useUnits({ distance: 'nm', altitude: 'm' });
  assert.equal(distanceText(45), '45 m');
});

test('a field shows a whole number in the unit, and gives back what the mission keeps', () => {
  assert.deepEqual([heightField().unit, heightField().shown(1000.4), heightField().kept(1000)], ['m', 1000, 1000]);
  useUnits({ distance: 'nm', altitude: 'ft' });
  assert.deepEqual([heightField().unit, heightField().shown(1000)], ['ft', 3281]);
  assert.ok(Math.abs(heightField().kept(3000) - 914.4) < 1e-6);
  assert.deepEqual([speedField().unit, speedField().shown(220), Math.round(speedField().kept(100) * 10) / 10], ['kt', 119, 185.2]);
});

test('how far a hand went keeps its decimal, and its bearing three digits', () => {
  const from = { x: 1000, y: 2000 }, ways = [[0, 2000], [-15300, 0], [340, -30], [0, 0.4]];
  const written = () => ways.map(([x, y]) => plain(wayText(from, { x: from.x + x, y: from.y + y })));
  assert.deepEqual(written(), ['2,0 km au 090°', '15,3 km au 180°', '341 m au 355°', '']);
  useUnits({ distance: 'nm', altitude: 'ft' });
  assert.deepEqual(written(), ['1,1 NM au 090°', '8,3 NM au 180°', '0,2 NM au 355°', '']);
  useLanguage('en', texts('en'));
  assert.equal(plain(wayText(from, { x: 3000, y: 2010 })), '1.1 NM at 000°');
});
