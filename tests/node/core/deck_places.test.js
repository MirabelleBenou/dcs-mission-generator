/** The places on the decks of the ships, their numbers, and what DCS put there when it was tried. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasStood, neverStood, placesOnDeck, planOfDeck, triedOn } from '../../../src/core/deck-places.js';
import { deckTakes } from '../../../src/core/hulls.js';
import { check } from '../../../src/core/checks.js';
import { mapUnits, findGroup, saveGroup } from '../../../src/core/edit.js';
import { NO_NUMBER } from '../../../src/core/starts.js';
import { groupById } from '../../../src/core/views.js';
import { handMadeTerrain, smallStore, tables } from './helpers.js';

const SEA = { x: -340000, y: 0 }, terrain = handMadeTerrain();
const HIND = { side: 'blue', country: 'CJTF Blue', type: 'Mi-24P', count: 4, player: true, start: 'parkingCold' };

async function aboard(type) {
  const box = await smallStore({ terrain });
  const { unitIds: [padId] } = box.does('add_ships', { side: 'blue', country: 'CJTF Blue', pos: SEA, units: [{ type }] });
  const refused = (op, input, code, params = {}) => {
    const said = box.refuses(op, input, code);
    for (const [name, value] of Object.entries(params)) assert.equal(said[name], value, JSON.stringify(said));
  };
  return { ...box, refused, padId, stands: (id) => groupById(box.store.state, id).units.map(({ stand }) => stand) };
}
const found = (store, code) => check(store.state, { terrain, tables }).find((one) => one.code === code);

test('the table says of each deck what was tried on it: yes and how many, never, or nothing', () => {
  assert.deepEqual(triedOn(tables, 'LHA_Tarawa', 'Mi-24P'), { placed: 6, asked: 6 });
  assert.ok(neverStood(tables, 'Essex', 'Mi-24P') && neverStood(tables, 'Type_071', 'Mi-24P') && neverStood(tables, 'PERRY', 'Mi-24P'));
  assert.ok(!hasStood(tables, 'PERRY', 'SH-60B') && triedOn(tables, 'PERRY', 'SH-60B') === null);
  for (const [ship, { deck }] of Object.entries(tables.ships.types)) if (deck) assert.ok(tables.decks.tried[ship], ship);
  assert.ok(deckTakes(tables, 'PERRY', 'helicopter', 'SH-60B') && !deckTakes(tables, 'PERRY', 'helicopter', 'Mi-24P'));
});

test('helicopters and planes are counted apart, as they were seen; past what was tried, it is at least', () => {
  const of = (ship, category) => {
    const { numbers, most, isAtLeast } = placesOnDeck(tables, ship, category);
    return [numbers.length, most, isAtLeast];
  };
  assert.deepEqual(of('LHA_Tarawa', 'helicopter'), [4, 6, true]);
  assert.deepEqual(of('LHA_Tarawa', 'plane'), [4, 4, false]);
  assert.deepEqual(of('hms_invincible', 'helicopter'), [4, 6, true]);
  assert.deepEqual(of('KUZNECOW', 'helicopter'), [3, 5, true]);
  assert.deepEqual(of('ara_vdm', 'helicopter'), [4, 6, false]);
  assert.deepEqual(of('atconveyor', 'helicopter'), [0, 1, false]);
  assert.deepEqual(of('Stennis', 'plane'), [4, 6, true]);
  assert.deepEqual(of('PERRY', 'helicopter'), [1, 1, false]);
  // a plan has the numbers of a mission once each
  for (const { types: [ship] } of tables.decks.plans) for (const category of ['plane', 'helicopter']) {
    const { numbers } = placesOnDeck(tables, ship, category);
    assert.equal(new Set(numbers).size, numbers.length, ship);
  }
});

test('the numbers of helicopters and those of planes are not the same places: both sorts have theirs on one deck', async () => {
  const { does, padId, stands } = await aboard('LHA_Tarawa');
  const { groupId: hinds } = does('add_flight', { ...HIND, padId }), harriers = does('add_flight', { ...HIND, type: 'AV8BNA', padId });
  assert.deepEqual([stands(hinds), stands(harriers.groupId)], [['1', '2', '3', '4'], ['1', '2', '3', '4']]);
  const two = does('add_flight', { ...HIND, count: 2, padId });
  assert.deepEqual(stands(two.groupId), [null, null], 'nothing is written where DCS counts itself');
  assert.deepEqual(two.warnings.map(({ code }) => code), ['DECK_CROWDED']);
  const [full] = does('add_flight', { ...HIND, count: 1, padId }).warnings;
  assert.deepEqual([full.code, full.params], ['DECK_FULL', { padId, aboard: 7, most: 6, why: 'untried' }]);
});

test('a number is chosen, once, for one aircraft or another; the others may have none', async () => {
  const { store, does, refused, padId, stands } = await aboard('LHA_Tarawa');
  const { groupId } = does('add_flight', { ...HIND, padId, stands: ['3', NO_NUMBER, '1', NO_NUMBER] });
  assert.deepEqual(stands(groupId), ['3', null, '1', null]);
  does('set_start', { groupId, start: 'parkingCold', padId, stands: ['3', '4', '1', NO_NUMBER] });
  assert.deepEqual(stands(groupId), ['3', '4', '1', null]);
  const ask = (stands) => ({ groupId, start: 'parkingCold', padId, stands });
  refused('set_start', ask(['3', '3', '1', '2']), 'STAND_TAKEN', { stand: '3' });
  refused('set_start', ask(['3', '5', '1', '2']), 'STAND_TAKEN', { stand: '5' });
  refused('set_start', ask(['3']), 'BAD_VALUE');
  const { groupId: other } = does('add_flight', { ...HIND, count: 1, padId });
  assert.deepEqual(stands(other), ['2']);
  refused('set_start', ask(['2', '4', '1', NO_NUMBER]), 'STAND_TAKEN', { stand: '2' });
  assert.equal(found(store, 'DECK_UNTRIED').state, 'good');
});

test('where DCS never put a type it is refused by hand, and said of a mission that was opened', async () => {
  const { store, does, refused, padId } = await aboard('PERRY');
  refused('add_flight', { ...HIND, count: 1, padId }, 'WRONG_PAD', { why: 'never', type: 'Mi-24P', ship: 'PERRY' });
  const { groupId } = does('add_flight', { ...HIND, type: 'UH-1H', count: 1, padId });
  const { state, params } = found(store, 'DECK_UNTRIED');
  assert.deepEqual([state, params.found[0].type, params.found[0].ship], ['toSee', 'UH-1H', 'PERRY']);
  refused('set_flight_type', { groupId, type: 'Mi-24P' }, 'WRONG_PAD', { why: 'never' });
  const placement = findGroup(store.state, groupId);
  const hind = saveGroup(store.state, placement, mapUnits(placement.table, () => ({ type: 'Mi-24P' })));
  assert.equal(check(hind, { terrain, tables }).find(({ code }) => code === 'WRONG_DECK').params.found[0].why, 'never');
});

test('a number that DCS knows no place for is said: nothing is written again', async () => {
  const { store, does, padId } = await aboard('ara_vdm');
  const { groupId } = does('add_flight', { ...HIND, count: 1, padId }), placement = findGroup(store.state, groupId);
  const numbered = (stand) => saveGroup(store.state, placement, mapUnits(placement.table, () => ({ parking: stand, parking_id: stand })));
  const wrong = (state) => check(state, { terrain, tables }).find(({ code }) => code === 'WRONG_DECK');
  assert.equal(wrong(numbered('4')).state, 'good');
  const { why, stand } = wrong(numbered('5')).params.found[0];
  assert.deepEqual([why, stand], ['number', '5']);
});

test('the plan of a deck has each place once, on the ship', () => {
  for (const { types, outline, helicopter, plane } of tables.decks.plans) {
    const [ahead, across] = [0, 1].map((axis) => outline.map((point) => point[axis]));
    for (const [name, x, y] of [...helicopter, ...plane]) {
      assert.ok(x >= Math.min(...ahead) && x <= Math.max(...ahead) && y >= Math.min(...across) - 5 && y <= Math.max(...across) + 5,
        `${types[0]} ${name}`);
    }
  }
  assert.equal(planOfDeck(tables, 'VINSON'), null);
});
