/** What is put on the deck of a ship: tied to it as the DCS editor ties it, gone with it, and in nobody's way. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { deckRoom, lifePlaces, shipOn, staticsOn } from '../../../src/core/deck-room.js';
import { findGroup } from '../../../src/core/edit.js';
import { boxAt, discAt, gapM, lineOf } from '../../../src/core/gaps.js';
import { get } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { groupById } from '../../../src/core/views.js';
import { handMadeTerrain, smallStore, tables, textsOf } from './helpers.js';

const SEA = { x: -340000, y: 0 }, terrain = handMadeTerrain(), US = { side: 'blue', country: 'USA' };
const HUEY = { ...US, type: 'UH-1H', count: 2, player: true, start: 'parkingCold' };
const degrees = (radians) => radians * 180 / Math.PI;
const close = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a}, ${b}`);

async function atSea(type = 'LHA_Tarawa', more = {}) {
  const box = await smallStore({ terrain });
  const { groupId, unitIds: [shipId] } = box.does('add_ships', { ...US, country: 'USA', pos: SEA, units: [{ type }], ...more });
  const ship = () => shipOn(box.store.state, shipId), room = () => deckRoom(box.store.state, ship(), tables);
  const put = (what, aheadM, rightM, turnDeg = 270) => box.does('add_static', { ...US, type: what, onShip: { shipId, aheadM, rightM, turnDeg } });
  return { ...box, groupId, shipId, ship, room, put };
}

test('two shapes are as far apart as their nearest sides, and not at all when one is in the other', () => {
  const box = boxAt({ x: 0, y: 0 }, 90, [10, 4]);
  close(gapM(box, boxAt({ x: 0, y: 12 }, 0, [10, 4])), 5, 1e-9, 'one turned, the other not');
  close(gapM(box, discAt({ x: 6, y: 0 }, 1)), 3, 1e-9, 'a disc');
  assert.ok(gapM(box, discAt({ x: 1, y: 1 }, 0)) <= 0 && gapM(box, lineOf([[-20, 0], [20, 0]])) <= 0);
  assert.ok(gapM(boxAt({ x: 0, y: 0 }, 0, [40, 40]), box) <= 0, 'wholly inside');
});

test('a static of a deck is written as the DCS editor writes it: three numbers of it, to the millimetre', async () => {
  // a tractor and a plane that somebody put in the DCS editor: where the ship was, its heading, then those of the static, and its offsets
  const SEEN = [
    ['LHA_Tarawa', 'CV_59_MD3', [171959.13589958, -14065.22622936, 4.060440581883], [171935.99718901, -14118.623449531, 4.0255340088229],
      [56.484714859599, 14.005000394939, 6.2482787341195]],
    ['CV_1143_5', 'Su-33', [-224307.81552563, -416955.02234867, 1.0006223273236], [-224372.08262813, -417021.68096069, 0.41845157372132],
      [-90.80369282861, 18.119613375316, 5.7010145535773]]];
  for (const [type, what, [x, y, heading], [itsX, itsY, its], [ahead, right, angle]] of SEEN) {
    const { store, does } = await smallStore({ terrain: null }), all = { side: 'blue', country: type === 'CV_1143_5' ? 'CJTF Blue' : 'USA' };
    const { unitIds: [shipId] } = does('add_ships', { ...all, pos: { x, y }, units: [{ type }], headingDeg: degrees(heading) });
    const { groupId } = does('add_static', { ...all, type: what, onShip: { shipId, aheadM: ahead, rightM: right, turnDeg: degrees(angle) } });
    const { table } = findGroup(store.state, groupId), unit = get(table, 'units', 1), point = get(table, 'route', 'points', 1);
    for (const one of [table, unit, point]) {
      close(get(one, 'x'), itsX, 0.001, `${what} x`);
      close(get(one, 'y'), itsY, 0.001, `${what} y`);
    }
    for (const one of [table, unit]) close(get(one, 'heading'), its, 1e-6, `${what} heading`);
    assert.deepEqual(['x', 'y'].map((name) => get(unit, 'offsets', name)), [ahead, right]);
    close(get(unit, 'offsets', 'angle'), angle, 1e-9, 'angle');
    assert.deepEqual([get(table, 'linkOffset'), get(point, 'linkUnit')], [true, shipId]);
  }
});

test('the gear and the men of a deck have the category, the shape and the colours that the editor gives them', async () => {
  const { store, shipId, does, put } = await atSea();
  const written = ({ groupId }) => {
    const unit = get(findGroup(store.state, groupId).table, 'units', 1);
    return ['category', 'shape_name', 'rate', 'livery_id'].map((name) => get(unit, name) ?? null);
  };
  assert.deepEqual(written(put('CV_59_MD3', 33, 14)), ['ADEquipment', null, 1, null]);
  const man = does('add_static', { ...US, type: 'us carrier tech', livery: 'yellow', onShip: { shipId, aheadM: 36, rightM: 8 } });
  assert.deepEqual(written(man), ['Personnel', 'carrier_tech_USA', 20, 'yellow']);
});

test('it goes with its ship, turns with it, comes back from the file, and one undo takes it away', async () => {
  const { store, does, ship, groupId, put } = await atSea(), before = textsOf(store.state);
  const { groupId: id } = put('UH-1H', -69.8, 14, 288), seen = () => staticsOn(store.state, ship())[0];
  const isSame = (what) => {
    for (const [name, value] of [['x', -69.8], ['y', 14], ['headingDeg', 288]]) close(seen()[name], value, 0.001, `${what}, ${name}`);
  };
  isSame('put');
  does('move_objects', { refs: [{ kind: 'group', id: groupId }], byBearingDeg: 200, byDistanceM: 7000 });
  isSame('moved');
  does('rotate_objects', { refs: [{ kind: 'group', id: groupId }], byDeg: 137 });
  isSame('turned');
  does('set_route', { groupId, points: [{ pos: { x: SEA.x - 9000, y: 4000 }, speedKmh: 30 }] });
  isSame('on its way');
  const again = await openMiz(new Uint8Array(await saveMiz(store.state)));
  assert.deepEqual([groupById(again, id).units[0].linkedTo, staticsOn(again, groupById(again, groupId).units[0]).length], [ship().id, 1]);
  for (let i = 0; i < 4; i++) store.undo();
  assert.deepEqual(textsOf(store.state), before);
});

test('only on a deck: not in the sea, not on a ship whose deck nobody knows, not on what is no ship', async () => {
  const { refuses, shipId, does } = await atSea(), at = (id, aheadM, rightM) => ({ ...US, type: 'UH-1H', onShip: { shipId: id, aheadM, rightM } });
  assert.equal(refuses('add_static', at(shipId, 0, 40), 'NO_DECK_THERE').why, 'outside');
  assert.equal(refuses('add_static', at(21, 0, 0), 'NO_DECK_THERE').why, 'ship');
  const { unitIds: [frigate] } = does('add_ships', { ...US, pos: { x: SEA.x, y: 9000 }, units: [{ type: 'PERRY' }] });
  assert.equal(refuses('add_static', at(frigate, -50, 0), 'NO_DECK_THERE').why, 'plan');
  refuses('add_static', { ...US, type: 'UH-1H' }, 'NEED_ONE_TARGET');
});

test('what would hinder a flight is put all the same, and it is said; the check says it too, whichever came last', async () => {
  const { store, does, put, shipId } = await atSea(), found = () => check(store.state, { terrain, tables }).find((one) => one.code === 'DECK_IN_THE_WAY');
  assert.deepEqual(put('UH-1H', 60, 14).warnings, []);
  const { groupId } = does('add_flight', { ...HUEY, padId: shipId, name: 'Ride' });
  assert.ok(!found().ok && found().params.found.length === 1, JSON.stringify(found()));
  assert.equal(found().params.found[0].spot, 'H2', JSON.stringify(found()));
  const [met] = put('UH-1H', 101, 2).warnings;
  assert.deepEqual([met.code, met.params.spot, met.params.names], ['DECK_IN_THE_WAY', 'H1', 'Ride']);
  does('delete_objects', { refs: [{ kind: 'group', id: groupId }] });
  assert.ok(found()?.ok !== false);
});

test('a place is kept for who leaves, for who comes back, and further for a bigger one', async () => {
  const { does, room, shipId } = await atSea(), reached = () => Object.fromEntries(room().reached.map(({ spot, reachM, why }) => [`${spot} ${why}`, reachM]));
  assert.deepEqual([room().sort, room().reached.length], ['none', 0]);
  does('add_flight', { ...HUEY, padId: shipId });
  assert.deepEqual(Object.keys(reached()), ['H1 leaves', 'H2 leaves', 'H3 returns', 'H4 returns']);
  close(reached()['H1 leaves'], 17.62 / 2 + 4, 0.01, 'a Huey');
  does('add_flight', { ...HUEY, country: 'CJTF Blue', type: 'SA342L', count: 1, padId: shipId });
  assert.equal(reached()['H3 leaves'], tables.lifeDecks.marginM, 'never less than that');
  assert.equal(room().sort, 'helicopter');
  does('add_flight', { ...HUEY, type: 'AV8BNA', padId: shipId });
  assert.equal(room().sort, 'plane');
});

test('where players may appear during the game, every place is kept', async () => {
  const { does, room, shipId } = await atSea();
  does('set_airbase', { padId: shipId, dynamicSpawn: true });
  assert.ok(room().isOpen && room().reached.every(({ why }) => why === 'mayCome'));
  assert.equal(room().reached.length, room().plan.plane.length + room().plan.helicopter.length);
});

test('the table of the life of the decks names places that are there, and keeps off the lifts, the catapults and the landing area', async () => {
  for (const { types: [type], places, aircraft, gear = [], men = [] } of tables.lifeDecks.decks) {
    const { does, store } = await smallStore({ terrain });
    const { unitIds: [shipId] } = does('add_ships', { side: 'blue', country: 'CJTF Blue', pos: SEA, units: [{ type }] });
    const { problemsOf } = deckRoom(store.state, shipOn(store.state, shipId), tables);
    assert.ok(places.none.at.length > 0 && !places.none.open, type);
    for (const sort of Object.keys(places)) {
      for (const { spot, tried, ...at } of lifePlaces(tables, type, sort)) {
        assert.ok(Number.isFinite(at.x) && Number.isFinite(at.headingDeg), `${type} ${spot}`);
        const usual = tried ? [tried] : aircraft.filter(([, , , often]) => !often).map(([one]) => one);
        const fits = usual.some((one) => problemsOf({ type: one, ...at }, []).every(({ code }) => tried && code !== 'outside'));
        assert.ok(fits, `${type}, ${sort}: nothing stands on ${spot}`);
      }
    }
    for (const [x, y, headingDeg] of gear) assert.deepEqual(problemsOf({ type: 'AS32-p25', x, y, headingDeg }, []), [], `${type} ${x}`);
    for (const [x, y, headingDeg] of men) assert.deepEqual(problemsOf({ type: 'us carrier tech', x, y, headingDeg }, []), [], `${type} ${x}`);
  }
});
