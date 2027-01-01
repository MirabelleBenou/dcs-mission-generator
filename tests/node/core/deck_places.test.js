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

test('a number that DCS knows no place for is said: nothing is written again', async () => {
  const { store, does, padId } = await aboard('ara_vdm');
  const { groupId } = does('add_flight', { ...HIND, count: 1, padId }), placement = findGroup(store.state, groupId);
  const numbered = (stand) => saveGroup(store.state, placement, mapUnits(placement.table, () => ({ parking: stand, parking_id: stand })));
  const wrong = (state) => check(state, { terrain, tables }).find(({ code }) => code === 'WRONG_DECK');
  assert.equal(wrong(numbered('4')).state, 'good');
  const { why, stand } = wrong(numbered('5')).params.found[0];
  assert.deepEqual([why, stand], ['number', '5']);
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
  assert.deepEqual(unseen(order()), ['planeNumbers']); // the plane of the catapult holds number 1
  does('add_flight', { ...HIND, country: 'USA', type: 'UH-1H', count: 1, padId, startS: 600 });
  assert.deepEqual(unseen(order()), ['countries', 'late', 'players', 'planeNumbers']);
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

/**
 * Every aircraft of the two tries of the decks (DCS 2.9.32, 31 December 2026), by ship and sort, in the order of the file: the number that
 * was written, then where it stood, metres ahead of the ship and to starboard; the number alone for one that stood on no place.
 */
const MEASURED = [
  ['CVN_71', 'helicopter', [[1, 148, -0.2], [2, 114, -10.3], [3, 56, -31.5], [4, 21.6, -28.8], [null, -7.9, -28.8],
    [null, -38.7, -28.8]]],
  ['CVN_71', 'plane', [[1, 24.7, 9.5], [2, 7.8, 10.5], [3, -9.7, 10.8], [4, -25.8, 12], [null, -10.8, 34], [null, -22.8, 34]]],
  ['CVN_72', 'helicopter', [[1, 148, -0.2], [2, 114, -10.3], [3, 56, -31.5], [4, 21.6, -28.8], [null, -7.9, -28.8],
    [null, -38.7, -28.8]]],
  ['CVN_72', 'plane', [[1, 24.7, 9.5], [2, 7.8, 10.5], [3, -9.7, 10.8], [4, -25.8, 12], [null, -10.8, 34], [null, -22.8, 34]]],
  ['CVN_73', 'helicopter', [[1, 148, -0.2], [2, 114, -10.3], [3, 56, -31.5], [4, 21.6, -28.8], [null, -7.9, -28.8],
    [null, -38.7, -28.8]]],
  ['CVN_73', 'plane', [[1, 24.7, 9.5], [2, 7.8, 10.5], [3, -9.7, 10.8], [4, -25.8, 12], [null, -10.8, 34], [null, -22.8, 34]]],
  ['CVN_75', 'helicopter', [[1, 148, -0.2], [2, 114, -10.3], [3, 56, -31.5], [4, 21.6, -28.8], [null, -7.9, -28.8],
    [null, -38.7, -28.8]]],
  ['CVN_75', 'plane', [[1, 24.7, 9.5], [2, 7.8, 10.5], [3, -9.7, 10.8], [4, -25.8, 12], [null, -10.8, 34], [null, -22.8, 34]]],
  ['CV_1143_5', 'helicopter', [[1, 116.8, -7.6], [2, 92.6, -9], [3, 74.2, -27.9], [null, 51.4, -27.9], [null, 25.4, -22.5]]],
  ['CV_1143_5', 'plane', [[1, -57.3, 17], [2, -72.9, 16.8], [3, -86.6, 17], [null, -101.1, 14.3], [null]]],
  ['Essex', 'helicopter', [[1], [2], [3], [4], [5], [6], [7], [8], [9], [10], [11], [12], [13], [14], [15], [16], [17], [18], [19],
    [20], [21], [22], [23], [24], [25], [26], [27], [28], [29], [30], [31], [32], [null], [null]]],
  ['Essex', 'plane', [[1, -59.8, -5.5], [2, -59.8, 3], [3, -59.8, -14], [4, -59.8, 11.5], [5, -74.8, -5.5], [6, -74.8, 3],
    [7, -74.8, -14], [8, -74.8, 11.5], [9, -89.8, 0], [10, -89.8, -11], [11, -89.8, 11], [12, -104.8, 0], [13, -104.8, -11],
    [14, -104.8, 11], [15, -119.8, 0], [16, -119.8, -11], [17], [18], [19], [20], [21], [22], [23], [24], [25], [26], [27], [28], [29],
    [30], [31], [32], [null], [null]]],
  ['Forrestal', 'helicopter', [[1, -57.2, -31.9], [2, 60.4, -29.9], [3, -118.6, -9.3], [4, -95.4, 7.1], [null, 172, -8.3],
    [null, 152.2, 7.2]]],
  ['Forrestal', 'plane', [[1, 58.4, 1.3], [2, 47.4, 3.2], [3, 36.2, 5.6], [4, 24.6, 7.8], [null, 55, 32.6], [null, 43.2, 32.6]]],
  ['KUZNECOW', 'helicopter', [[1, 113.7, -7.1], [2, 89.8, -10], [3, 73.7, -29], [null, 49.8, -27.5], [null, 26.7, -23]]],
  ['KUZNECOW', 'plane', [[1, 76.4, 11.9], [2, 76.4, -11.9], [3, -11.1, -21.6], [null]]],
  ['LHA_Tarawa', 'helicopter', [[1, 103.3, 0.5], [2, 79.2, 13.6], [3, 79.2, -14], [4, 48.2, -14], [null, 16.8, -14], [null, -14, -14]]],
  ['LHA_Tarawa', 'plane', [[1, -69.8, 14], [2, -84.8, 14], [3, -99.8, 14], [4, -114.8, 14], [null], [null]]],
  ['Stennis', 'helicopter', [[1, 148, -0.2], [2, 114, -10.3], [3, 56, -31.5], [4, 21.6, -28.8], [null, -7.9, -28.8],
    [null, -38.7, -28.8]]],
  ['Stennis', 'plane', [[1, 24.7, 9.5], [2, 7.8, 10.5], [3, -9.7, 10.8], [4, -25.8, 12], [null, -10.8, 34], [null, -22.8, 34]]],
  ['Type_071', 'helicopter', [[1], [2], [null], [null]]],
  ['ara_vdm', 'helicopter', [[1, -75.1, 0], [2, -13.9, -7.6], [3, 73.6, -2.1], [4, -50, 3], [5], [6], [7], [8], [null, 15.8, -6.6],
    [null, 97.4, 0.5]]],
  ['ara_vdm', 'plane', [[1, 4.1, 11.5], [2, -9.4, 11.2], [3, -2, -11.9], [4, -14.8, -10.4], [5, -28.4, -9.4], [6, -41.8, -8.1],
    [7, -55.2, -6.1], [8, -72.2, 5.3], [null], [null]]],
  ['atconveyor', 'helicopter', [[1], [2], [3], [4], [5], [6], [7], [null], [null, -28.5, 6.9]]],
  ['atconveyor', 'plane', [[1, 8, -5.7], [2, 8.2, 6.4], [3, -15.1, -5.9], [4, -14.9, 6.8], [5], [6], [7], [null], [null, -29.3, -5.9]]],
  ['hms_invincible', 'helicopter', [[1, 46.8, -14.7], [2, 9, -14.3], [3, -25.3, -13.9], [4, -64.4, -13.1], [null, -92.4, -12.4],
    [null, -64.5, 10.9]]],
  ['hms_invincible', 'plane', [[1, -98.6, 10.5], [2, -83.7, 9.9], [3, -71.5, 10], [4, -59.8, 9.6], [null], [null]]],
];

/** The aircraft of one sort on one ship, in groups of four on its deck as in the tries, in the order of their file. */
function tried(ship, category, type, numbers) {
  const units = numbers.map((number, i) => ({ id: i, type, stand: number === null ? null : String(number) }));
  const all = Array.from({ length: Math.ceil(units.length / 4) }, (_, i) => ({ id: 2 + i, category, countryId: 1,
    route: [{ type: 'parkingCold', padUnitId: 1 }], units: units.slice(4 * i, 4 * i + 4) }));
  return deckOrder(all, { id: 1, type: ship }, tables);
}
const FLOWN = { Stennis: 'FA-18C_hornet', CVN_71: 'FA-18C_hornet', CVN_72: 'FA-18C_hornet', CVN_73: 'FA-18C_hornet',
  CVN_75: 'FA-18C_hornet', Forrestal: 'F-14A-135-GR', KUZNECOW: 'Su-33', CV_1143_5: 'Su-33', Essex: 'F4U-1D', ara_vdm: 'S-3B',
  LHA_Tarawa: 'AV8BNA', hms_invincible: 'AV8BNA', atconveyor: 'AV8BNA' };

test('every place that is shown is the one where DCS was seen to put the aircraft, on every ship of the two tries', () => {
  for (const [ship, category, aircraft] of MEASURED) {
    const order = tried(ship, category, category === 'plane' ? FLOWN[ship] : 'Mi-24P', aircraft.map(([number]) => number));
    order.forEach(({ place }, i) => {
      const [, ahead, right] = aircraft[i];
      if (!place) return;
      assert.ok(ahead !== undefined && Math.hypot(place.x - ahead, place.y - right) < 3, `${ship} ${category} ${i + 1}: ${place.spot}`);
    });
    const shown = order.filter(({ place }) => place).length, stood = aircraft.filter((one) => one.length > 1).length;
    assert.equal(shown, Math.min(stood, tables.decks.order[ship][category].length), `${ship} ${category}`);
  }
});

test('past what was seen taken, no place is shown and it is said', () => {
  const planes = tried('Stennis', 'plane', 'FA-18C_hornet', Array(7).fill(null));
  assert.deepEqual(planes.map(({ place, isUnverified }) => place?.spot ?? isUnverified), ['A1', 'A2', 'A3', 'A4', 'A20', 'A19', true]);
});

test('no place is shown for an aircraft ready for takeoff on a deck, nor for those of its sort behind it', async () => {
  const { store, does, padId } = await aboard('LHA_Tarawa');
  const huey = { ...HIND, country: 'USA', type: 'UH-1H', count: 2, padId, player: false };
  does('add_flight', { ...huey, count: 1 });
  does('add_flight', { ...huey, start: 'runway' });
  does('add_flight', huey);
  const order = deckOrder(groups(store.state), { id: padId, type: 'LHA_Tarawa' }, tables);
  assert.deepEqual(order.map(({ place, isUnverified }) => [place?.spot ?? null, isUnverified]),
    [['H1', false], [null, true], [null, true], [null, true], [null, true]]);
});

test('a plane that holds another number than its expected place is named among what was never tried', async () => {
  const numbers = (category, type, written) => unseen(tried('Stennis', category, type, written));
  assert.deepEqual(numbers('plane', 'FA-18C_hornet', [3, 1]), ['planeNumbers']);
  assert.deepEqual(numbers('plane', 'FA-18C_hornet', [1, 2]), []);
  assert.deepEqual(numbers('helicopter', 'Mi-24P', [3, 1]), []);
});
