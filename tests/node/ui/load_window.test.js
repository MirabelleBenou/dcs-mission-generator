/** The window of a loadout, without its page: what a choice does elsewhere, which station is opposite, how the buttons stand in a width. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadoutsOf, requirePylons, stationsOf, weaponInfo, withWeapons } from '../../../src/core/loadouts.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { cellsIn } from '../../../src/ui/panels/equipment/craft.js';
import { outcomeOf, twinOf, unknownIn, weaponsFor, wrongWith } from '../../../src/ui/panels/equipment/pylons.js';
import { mirrorOf } from '../../../src/ui/panels/equipment/views.js';
import { listName, pointName } from '../../../src/ui/panels/equipment/weapon_names.js';
import { tables } from '../core/helpers.js';

useLanguage('fr', JSON.parse(readFileSync(new URL('../../../src/i18n/fr.json', import.meta.url), 'utf8')));
const named = (type, station, words) => stationsOf(tables, type).find(one => one.station === station).weapons
  .find(clsid => words.test(weaponInfo(tables, clsid).name));

test('whatever is chosen, on any station of any type, the editor of DCS would have it', () => {
  let taken = 0;
  for (const type of Object.keys(tables.pylons.types)) {
    const stations = stationsOf(tables, type), pylons = loadoutsOf(tables, type).at(-1)?.pylons ?? {};
    for (const { station, weapons } of stations) {
      const twin = twinOf(stations, station);
      for (const clsid of ['', ...weapons.filter((_, i) => i % 7 === 0)]) {
        const outcome = outcomeOf({ type, pylons, station, clsid, twin });
        assert.ok(outcome, `${type} ${station} ${clsid}`);
        assert.doesNotThrow(() => requirePylons(tables, type, outcome.pylons), `${type} ${station} ${clsid}`);
        assert.equal(outcome.pylons[station] ?? '', clsid);
        for (const name of outcome.left) assert.ok(pylons[name] && !outcome.pylons[name]);
        taken += 1;
      }
    }
  }
  assert.ok(taken > 3000, String(taken));
});

test('one door for one gun: the second takes the first off, and does not go to both', () => {
  const [left, right] = ['7', '8'].map(station => named('Mi-24P', station, /Kord/));
  const first = outcomeOf({ type: 'Mi-24P', pylons: {}, station: '7', clsid: left, twin: '8' });
  assert.deepEqual([first.pylons, first.isTwinned], [{ 7: left }, false]);
  const second = outcomeOf({ type: 'Mi-24P', pylons: first.pylons, station: '8', clsid: right, twin: null });
  assert.deepEqual([second.pylons, second.left, second.come], [{ 8: right }, ['7'], []]);
  assert.deepEqual(second.because, { 7: '8' });
});

test('what a weapon needs on another station comes with it, and leaves with it', () => {
  const [[station, set, other]] = tables.pylons.types['F-14B'].needs, clsid = tables.pylons.weapons[tables.pylons.sets[set][0]][0];
  const armed = withWeapons(tables, 'F-14B', {}, { [station]: clsid });
  assert.deepEqual([armed.come, armed.pylons], [[other], { [station]: clsid, [other]: clsid }]);
  assert.deepEqual(withWeapons(tables, 'F-14B', armed.pylons, { [station]: '' }),
    { pylons: {}, left: [other], come: [], because: { [other]: station } });
});

test('a weapon that no table knows, in a file, does not keep the others from being changed, and stays', () => {
  const clsid = named('F-16C_50', '3', /^Mk-82 - /);
  const outcome = outcomeOf({ type: 'F-16C_50', pylons: { 4: '{unknown}' }, station: '3', clsid, twin: '7' });
  assert.deepEqual([outcome.pylons, outcome.left, outcome.isTwinned], [{ 3: clsid, 4: '{unknown}', 7: clsid }, [], true]);
  assert.deepEqual(outcome.because, {});
});

test('whatever is chosen on another station, a weapon that no table knows stays; only its own station replaces it', () => {
  for (const type of ['F-16C_50', 'F-4E-45MC', 'Mi-24P', 'F-14B']) {
    const stations = stationsOf(tables, type), hasTwin = stations.find(({ station }) => twinOf(stations, station));
    const held = (hasTwin ?? stations[2]).station;
    const pylons = { [held]: '{unknown}' };
    for (const { station } of stations) {
      const outcomes = weaponsFor({ type, pylons, station, twin: null }).map(({ outcome }) => outcome);
      // the rails of a Tomcat go together: some stations have nothing to offer beside what nobody knows
      assert.ok(type === 'F-14B' || outcomes.some(Boolean), `${type} ${station}`);
      if (station === held) assert.ok(outcomes.every((one) => one?.pylons[held] !== '{unknown}'), type);
      else assert.ok(outcomes.every((one) => !one || (one.pylons[held] === '{unknown}' && !one.left.includes(held))), `${type} ${station}`);
    }
    assert.deepEqual([wrongWith(type, pylons), unknownIn(type, pylons)], [null, [held]]);
    if (!hasTwin) continue;
    // the station in front does not take it away either
    const front = twinOf(stations, held), [{ clsid }] = weaponsFor({ type, pylons, station: front, twin: held });
    assert.equal(outcomeOf({ type, pylons, station: front, clsid, twin: held }).pylons[held], '{unknown}', type);
    assert.equal(outcomeOf({ type, pylons, station: front, clsid: '', twin: held }).pylons[held], '{unknown}', type);
  }
});

test('the core takes a weapon that it does not know from an aircraft of the flight that has it, and from nobody else', () => {
  const type = 'F-16C_50', known = named(type, '3', /^Mk-82 - /);
  const requires = (pylons, there) => () => requirePylons(tables, type, pylons, there);
  assert.doesNotThrow(requires({ 3: known, 4: '{unknown}' }, [{}, { 4: '{unknown}' }]));
  for (const there of [[], [{ 6: '{unknown}' }]]) assert.throws(requires({ 4: '{unknown}' }, there), { code: 'WEAPON_REFUSED' });
});

test('a station that is emptied empties the opposite one when both carried the same, and only then', () => {
  const [bomb, tank] = [/^Mk-82 - /, /370 gal/].map(words => named('F-16C_50', '4', words));
  const empty = pylons => outcomeOf({ type: 'F-16C_50', pylons, station: '4', clsid: '', twin: '6' }).pylons;
  assert.deepEqual([empty({ 4: tank, 6: tank }), empty({ 4: tank, 6: bomb })], [{}, { 6: bomb }]);
});

test('the opposite station is the one at the same height, as far from the middle', () => {
  const view = { drawing: '', width: 100, height: 50, stations: { 1: { x: 91, y: 30 }, 2: { x: 70, y: 32 }, 3: { x: 50, y: 40 },
    4: { x: 30.5, y: 32 }, 5: { x: 9, y: 30.4 }, 6: { x: 12, y: 12 } } };
  assert.deepEqual(['1', '2', '3', '4', '5', '6', '9'].map(station => mirrorOf(view, station)), ['5', '4', null, '2', '1', null, null]);
});

test('names from 96 px, else a sign for a finger, whatever the number of stations', () => {
  assert.deepEqual([[366, 13], [366, 6], [818, 13], [818, 6]].map(([width, count]) => cellsIn(width, count)).map(({ rows, isNamed }) =>
    [rows, isNamed]), [[2, false], [2, true], [2, true], [1, true]]);
  for (let count = 1; count <= 19; count++) assert.ok(cellsIn(340, count).cellPx >= 44 && cellsIn(340, count).cellPx <= 340, String(count));
});

test('the name of a weapon begins with the weapon, and is short on a button', () => {
  const shrike = named('F-4E-45MC', '3', /Adapter\) AGM-45A/), kord = named('Mi-24P', '7', /Kord/);
  assert.match(listName(shrike), /^AGM-45A/);
  assert.match(listName(kord), /\((gauche|droite)\)$/);
  for (const type of ['F-4E-45MC', 'F-16C_50', 'Mi-24P', 'FA-18C_hornet', 'AH-64D_BLK_II']) {
    for (const { station } of stationsOf(tables, type)) {
      for (const { clsid } of weaponsFor({ type, pylons: {}, station, twin: null })) {
        assert.ok(pointName(clsid) && pointName(clsid).length <= 34, `${type} ${station} ${pointName(clsid)}`);
      }
    }
  }
});
