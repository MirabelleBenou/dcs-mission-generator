/** The places on the decks of the ships, their numbers, and what DCS put there when it was tried. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasStood, neverStood, placesOnDeck, planOfDeck, triedOn } from '../../../src/core/deck-places.js';
import { deckTakes } from '../../../src/core/hulls.js';
import { check } from '../../../src/core/checks.js';
import { mapUnits, findGroup, saveGroup } from '../../../src/core/edit.js';
import { deckOrder, unseen } from '../../../src/core/deck-order.js';
import { groupById, groups } from '../../../src/core/views.js';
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
  assert.deepEqual(two.warnings, []);
  const [full] = does('add_flight', { ...HIND, count: 1, padId }).warnings;
  assert.deepEqual([full.code, full.params], ['DECK_FULL', { padId, aboard: 7, most: 6, why: 'untried' }]);
});

test('no place is chosen on a ship, by add_flight or by set_start', async () => {
  const { does, refused, padId, stands } = await aboard('LHA_Tarawa');
  refused('add_flight', { ...HIND, padId, stands: ['3', '4', '1', '2'] }, 'BAD_VALUE', { field: 'stands' });
  const { groupId } = does('add_flight', { ...HIND, padId });
  refused('set_start', { groupId, start: 'parkingCold', padId, stands: ['4', '3', '2', '1'] }, 'BAD_VALUE', { field: 'stands' });
  does('set_start', { groupId, start: 'parkingHot', padId });
  assert.deepEqual(stands(groupId), ['1', '2', '3', '4']);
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

test('a number of the file that the deck does not have says nothing: DCS reads none', async () => {
  const { store, does, padId } = await aboard('ara_vdm');
  const { groupId } = does('add_flight', { ...HIND, count: 1, padId }), placement = findGroup(store.state, groupId);
  const numbered = saveGroup(store.state, placement, mapUnits(placement.table, () => ({ parking: '5', parking_id: '5' })));
  assert.equal(check(numbered, { terrain, tables }).find(({ code }) => code === 'WRONG_DECK').state, 'good');
});

/** What DCS 2.9.32 was seen to do with six and with one aircraft of two decks: metres ahead of the ship, then to starboard. */
async function seenInDcs(flights) {
  const box = await smallStore({ terrain }), ships = {};
  for (const [i, type] of ['LHA_Tarawa', 'Stennis'].entries()) {
    const { unitIds: [id] } = box.does('add_ships', { side: 'blue', country: 'CJTF Blue', pos: { x: SEA.x, y: i * 3000 },
      units: [{ type }] });
    ships[type] = id;
  }
  const seen = [], numbers = [];
  for (const { ship, start, places, written } of flights) {
    const { groupId } = box.does('add_flight', { ...HIND, count: places.length, start, padId: ships[ship] });
    numbers.push({ groupId, written });
    seen.push(...groupById(box.store.state, groupId).units.map(({ id }, i) => ({ id, ship, at: places[i] })));
  }
  // the numbers that the file of the try held
  let state = box.store.state;
  for (const { groupId, written } of numbers) {
    const placement = findGroup(state, groupId);
    state = saveGroup(state, placement, mapUnits(placement.table, (unit, i) => (
      { parking: written[i] ?? undefined, parking_id: written[i] ?? undefined })));
  }
  const all = groups(state);
  for (const { id, ship, at: [ahead, right] } of seen) {
    const unit = all.flatMap(({ units }) => units).find((one) => one.id === ships[ship]);
    const { place } = deckOrder(all, unit, tables).find((one) => one.unit.id === id);
    assert.ok(Math.hypot(place.x - ahead, place.y - right) < 1.5, `${ship}: ${place.spot} for ${ahead}, ${right}`);
  }
  return seen.length;
}

test('the expected places are those where DCS put the seven aircraft that were measured, whatever their numbers', async () => {
  const ai = await seenInDcs([
    { ship: 'Stennis', start: 'parkingCold', places: [[148.01, -0.18]], written: [null] },
    { ship: 'LHA_Tarawa', start: 'parkingCold', places: [[103.31, 0.5], [79.21, 13.65]], written: ['2', '3'] },
    { ship: 'LHA_Tarawa', start: 'parkingHot', places: [[79.21, -14]], written: [null] },
    { ship: 'Stennis', start: 'parkingHot', places: [[114.01, -10.3], [56.01, -31.45]], written: ['1', '3'] },
  ]);
  const player = await seenInDcs([{ ship: 'LHA_Tarawa', start: 'parkingCold', places: [[103.25, 0.51]], written: ['3'] }]);
  assert.equal(ai + player, 7);
});

test('planes have places of their own, a catapult takes none, and what was never tried is named', async () => {
  const { store, does, padId } = await aboard('Stennis');
  does('add_flight', { ...HIND, count: 1, padId, player: false });
  does('add_flight', { ...HIND, type: 'FA-18C_hornet', count: 1, start: 'runway', padId, player: false });
  does('add_flight', { ...HIND, type: 'FA-18C_hornet', count: 2, padId, player: false });
  const order = () => deckOrder(groups(store.state), { id: padId, type: 'Stennis' }, tables);
  assert.deepEqual(order().map(({ place }) => place?.spot ?? null), [null, 'A1', 'A2', 'H1']);
  assert.deepEqual(unseen(order()), []);
  does('add_flight', { ...HIND, country: 'USA', type: 'UH-1H', count: 1, padId, startS: 600 });
  assert.deepEqual(unseen(order()), ['countries', 'late', 'players']);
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
