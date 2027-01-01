/** The life of the decks: what stands there is in nobody's way, and leaves when somebody comes. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deckOrder } from '../../../src/core/deck-order.js';
import { offset } from '../../../src/core/geo.js';
import { groups } from '../../../src/core/views.js';
import { lifeFor } from '../../../src/engine/life/index.js';
import { check } from '../../../src/core/checks.js';
import { handMadeTerrain, smallStore, tables, textsOf } from '../core/helpers.js';
import { draw } from '../../../src/engine/draw.js';
import { apply, blank, orderWith } from './mission_kit.js';
import { seaTest, terrain as coast } from './theatre.js';

const SEA = { x: -340000, y: 0 }, terrain = handMadeTerrain(), LEVELS = ['light', 'normal', 'rich'];
const ALL = { side: 'blue', country: 'CJTF Blue' };
const MARGIN_M = 12;
const lifeOfMission = (state) => groups(state).filter(({ meta }) => meta?.source === 'life');

async function atSea(type, { country = 'CJTF Blue', year } = {}) {
  const box = await smallStore({ terrain });
  if (year) box.does('set_date_time', { date: `${year}-06-15` });
  // under way, and not to the north: nothing may hold by chance
  const { groupId, unitIds: [shipId] } = box.does('add_ships', { ...ALL, country, pos: SEA, units: [{ type }],
    route: [{ pos: { x: SEA.x - 9000, y: 7000 }, speedKmh: 30 }] });
  const cold = { ...ALL, player: false, start: 'parkingCold', padId: shipId };
  const fly = (flies, count, more = {}) => box.does('add_flight', { ...cold, type: flies, count, ...more });
  const live = (level = 'rich', seed = 'A', more = {}) => {
    const asked = { level, kinds: ['decks'], seed, ...(more.where ? more : { where: 'chosen', chosen: [{ shipId }] }) };
    const life = lifeFor(asked, { state: box.store.state, terrain, tables });
    box.does('apply_batch', { label: 'Life', operations: life.operations });
    return life;
  };
  const ship = () => groups(box.store.state).find(({ id }) => id === groupId).units[0];
  return { ...box, groupId, shipId, ship, fly, live, pieces: () => lifeOfMission(box.store.state) };
}

// ---- measured here, without the code that chooses the places

const sizeOf = (type) => tables.aircraft.types[type]?.sizeM ?? tables.statics.types[type].sizeM;
/** The points of a thing every half metre, its rotor too: none may be near a place where somebody is expected. */
function pointsOf({ x, y, headingDeg, type }) {
  const [length, width] = sizeOf(type), isRotor = tables.aircraft.types[type]?.helicopter, points = [];
  for (let ahead = -length / 2; ahead <= length / 2; ahead += 0.5) {
    for (let right = -width / 2; right <= width / 2; right += 0.5) {
      const isOfIt = !isRotor || Math.abs(right) < 1.5 || Math.hypot(ahead, right) <= width / 2;
      if (isOfIt) points.push(offset({ x, y }, headingDeg, ahead, right));
    }
  }
  return points;
}
const gap = (piece, place) => Math.min(...pointsOf(piece.units[0]).map((p) => Math.hypot(p.x - place.x, p.y - place.y)));

/** Where DCS is expected to put those that leave, and the third place and those after it for the helicopters that come back. */
function expected(state, ship, back) {
  const plan = tables.decks.plans.find(({ types }) => types.includes(ship.type));
  const leaving = deckOrder(groups(state), ship, tables).map(({ place, unit }) => ({ ...place, type: unit.type }));
  const returning = plan.helicopter.slice(2, 2 + back.length).map(([, x, y], i) => ({ x, y, type: back[i] }));
  return [...leaving, ...returning].map(({ x, y, type }) => ({ ...offset(ship, ship.headingDeg, x, y), type }));
}

test('on the decks that are open, nothing is within 12 m of a place where a helicopter leaves or comes back', async () => {
  let pieces = 0;
  for (const type of ['LHA_Tarawa', 'hms_invincible']) for (const flies of ['UH-1H', 'Mi-24P', 'SA342L', 'CH-47D']) {
    for (const count of [1, 2, 3, 4]) {
      const { store, ship, fly, live, pieces: of } = await atSea(type);
      fly(flies, count, tables.aircraft.types[flies].task && { player: true });
      for (const [i, level] of LEVELS.entries()) {
        live(level, `${flies} ${i}`);
        const where = expected(store.state, ship(), Array(count).fill(flies));
        pieces += of().length;
        for (const piece of of()) for (const place of where) {
          const metres = gap(piece, place), least = Math.max(MARGIN_M, sizeOf(place.type)[0] / 2 + 4) - 0.01;
          assert.ok(metres >= least, `${type}, ${count} ${flies}, ${level}: ${piece.units[0].type} is ${metres.toFixed(1)} m from a place`);
        }
      }
    }
  }
  assert.ok(pieces > 200, String(pieces));
});

const planOf = (type) => tables.decks.plans.find(({ types }) => types.includes(type));
/** What DCS showed on 1 January 2027: who flew, the statics that stood there, and where those that came back went, in metres. */
const TRIALS = [
  { types: ['CVN_71', 'CVN_72', 'CVN_73', 'CVN_75', 'Stennis'], flies: 'FA-18C_hornet', count: 4, stood: ['A8', 'A9', 'A21', 'A15'],
    back: [[-141, 24], [-129, 26], [-118, 28], [-106, -8]] },
  { types: ['Forrestal'], flies: 'F-14A-135-GR', count: 4, stood: ['A6'], back: [[-70, 28], [-60, 28], [-50, 28], [-39, 28]] },
  { types: ['CV_1143_5'], flies: 'Su-33', count: 3, stood: ['A12', 'A11'], back: [[-103, 14], [-88, 16], [-74, 16]] },
];

test('with planes aboard, a deck has what stood there when DCS was tried, and nothing else, clear of those that leave and come back',
  async () => {
  for (const { types, flies, count, stood, back } of TRIALS) for (const type of types) {
    const { store, ship, fly, live, pieces } = await atSea(type), plan = planOf(type);
    fly(flies, count);
    const { told } = live('rich'), at = ship(), where = back.map(([x, y]) => offset(at, at.headingDeg, x, y));
    const places = stood.map((spot) => plan.plane.find(([name]) => name === spot)).map(([, x, y]) => offset(at, at.headingDeg, x, y));
    assert.ok(pieces().length > 0, `${type}: ${JSON.stringify(told)}`);
    for (const { units: [unit] } of pieces()) {
      assert.ok(places.some((place) => Math.hypot(place.x - unit.x, place.y - unit.y) < 0.5), `${type}: a ${unit.type} where none stood`);
    }
    const leaving = deckOrder(groups(store.state), at, tables).map(({ place }) => offset(at, at.headingDeg, place.x, place.y));
    for (const piece of pieces()) for (const place of [...leaving, ...where]) {
      assert.ok(gap(piece, place) >= MARGIN_M, `${type}: ${piece.units[0].type}, ${gap(piece, place).toFixed(1)} m`);
    }
  }
});

test('with planes that come back, A4 of the Kuznetsov is free; A15 of a Nimitz is, past four of them', async () => {
  const stands = async (type, flies, count) => {
    const { fly, live, pieces, ship } = await atSea(type), plan = planOf(type);
    for (let left = count; left > 0; left -= 4) fly(flies, Math.min(4, left));
    live('rich');
    const at = ship();
    return plan.plane.filter(([, x, y]) => pieces().some(({ units: [unit] }) => {
      const place = offset(at, at.headingDeg, x, y);
      return Math.hypot(place.x - unit.x, place.y - unit.y) < 0.5;
    })).map(([name]) => name);
  };
  assert.deepEqual([(await stands('CV_1143_5', 'Su-33', 1)).includes('A4'), (await stands('CV_1143_5', 'Su-33', 1)).length > 0],
    [false, true]);
  assert.ok((await stands('Stennis', 'FA-18C_hornet', 4)).includes('A15'));
  assert.ok(!(await stands('Stennis', 'FA-18C_hornet', 5)).includes('A15'));
});

test('two things of a deck do not touch, and each level puts at least as many as the one before', async () => {
  for (const { types: [type] } of tables.lifeDecks.decks) {
    const { live, pieces } = await atSea(type), counts = [];
    for (const level of LEVELS) {
      const { count } = live(level), all = pieces();
      counts.push(count.statics);
      assert.equal(all.length, count.statics);
      const points = all.map(({ units: [unit] }) => pointsOf(unit));
      points.forEach((some, i) => points.slice(i + 1).forEach((others, j) => {
        const metres = Math.min(...some.map((p) => Math.min(...others.map((q) => Math.hypot(p.x - q.x, p.y - q.y)))));
        assert.ok(metres > 0.05, `${type}, ${level}: ${all[i].units[0].type} and ${all[i + 1 + j].units[0].type}`);
      }));
    }
    assert.ok(counts[0] > 0 && counts[0] <= counts[1] && counts[1] <= counts[2], `${type}: ${counts}`);
  }
});

test('a deck that flights use waits for DCS to have shown that nobody is hindered: nothing is put there, and it is said', async () => {
  for (const [type, flies] of [['Stennis', 'UH-1H'], ['CVN_73', 'Mi-24P'], ['Forrestal', 'UH-1H'], ['CV_1143_5', 'Ka-27'],
    ['KUZNECOW', 'Mi-24P'], ['KUZNECOW', 'Su-33'], ['LHA_Tarawa', 'AV8BNA'], ['hms_invincible', 'AV8BNA'], ['ara_vdm', 'UH-1H'],
      ['atconveyor', 'Mi-24P']]) {
    const { fly, live } = await atSea(type);
    fly(flies, 1);
    const { count, told } = live();
    assert.deepEqual([count.statics, count.ships, told.map(({ code }) => code)], [0, 0, ['DECK_UNSEEN']], type);
  }
  const { live } = await atSea('VINSON');
  assert.deepEqual(live().told.map(({ code }) => code), ['DECK_UNKNOWN']);
  const open = await atSea('LHA_Tarawa');
  open.does('set_airbase', { padId: open.shipId, dynamicSpawn: true });
  assert.deepEqual(open.live().told.map(({ code }) => code), ['DECK_OPEN']);
  // one that only comes during the mission: nobody knows what DCS shows of things on a deck that is not there
  const late = await atSea('LHA_Tarawa');
  late.does('set_group', { groupId: late.groupId, lateActivation: true });
  const { count, told } = late.live();
  assert.deepEqual([count.statics, told.map(({ code }) => code)], [0, ['DECK_LATE']]);
});

test('the life of a deck gives way: to a flight that leaves, to one that comes back, to another ship', async () => {
  const said = ({ warnings }) => warnings.filter(({ code }) => code === 'LIFE_LEFT_DECK').map(({ params: { n } }) => n);
  const nimitz = await atSea('Stennis');
  const put = nimitz.live().count.statics;
  assert.deepEqual(said(nimitz.fly('UH-1H', 2)), [put], 'its deck is closed from then on');
  assert.equal(nimitz.pieces().length, 0);
  nimitz.store.undo();
  const [gone] = said(nimitz.fly('FA-18C_hornet', 2)), at = nimitz.ship(), { plane } = planOf('Stennis');
  const placesLeft = nimitz.pieces().map(({ units: [unit] }) => plane.find(([, x, y]) => {
    const place = offset(at, at.headingDeg, x, y);
    return Math.hypot(place.x - unit.x, place.y - unit.y) < 0.5;
  })?.[0]);
  assert.deepEqual([gone, placesLeft.sort()], [put - 3, ['A21', 'A8', 'A9']], 'with planes, what was there when DCS was tried stays');
  const { does, live, pieces, shipId, groupId, store, fly } = await atSea('LHA_Tarawa');
  live();
  const before = pieces(), from = { ...ALL, type: 'AV8BNA', count: 1, player: false, start: 'air', pos: { x: -300000, y: 0 } };
  fly('UH-1H', 1);
  assert.equal(pieces().length, before.length, 'nobody is hindered at the bow');
  const { groupId: bird } = does('add_flight', { ...from, type: 'UH-1H', route: [{ pos: SEA, type: 'land', padId: shipId }] });
  assert.equal(pieces().length, before.length);
  store.undo();
  const harrier = does('add_flight', { ...from, route: [{ pos: SEA, type: 'land', padId: shipId }] });
  assert.deepEqual(said(harrier), [before.length], 'a Harrier comes');
  store.undo();
  assert.equal(pieces().length, before.length, 'one undo puts all of it back');
  assert.ok(bird);
  const locked = before.find(({ units: [{ kind }] }) => kind === 'Helicopters');
  does('lock_groups', { groupIds: [locked.id], locked: true });
  fly('AV8BNA', 1);
  assert.deepEqual(pieces().map(({ id }) => id), [locked.id], 'a padlock holds');
  const other = await atSea('CVN_71');
  other.live();
  assert.equal(said(other.does('set_unit', { unitId: other.shipId, type: 'LHA_Tarawa' })).length, 1);
  assert.equal(other.pieces().length, 0);
  assert.ok(groupId);
});

test('a ship that goes away takes its life along, and one that moves keeps it', async () => {
  const { does, live, pieces, groupId, store } = await atSea('LHA_Tarawa'), bare = textsOf(store.state);
  live();
  const n = pieces().length;
  does('move_objects', { refs: [{ kind: 'group', id: groupId }], byBearingDeg: 190, byDistanceM: 5000 });
  does('set_life', { asked: null });
  store.undo();
  assert.equal(pieces().length, n);
  const { deleted } = does('delete_objects', { refs: [{ kind: 'group', id: groupId }] });
  assert.deepEqual([pieces().length, deleted.length], [0, n + 1]);
  store.undo();
  store.undo();
  does('set_life', { asked: null });
  assert.deepEqual(textsOf(store.state), bare, 'taken away, the mission is as it was, to the byte');
});

test('what stands there is of the ship, of its flights and of the year; the same seed gives the same', async () => {
  const typesOf = (pieces) => new Set(pieces().map(({ units: [{ type }] }) => type));
  const FLIES = (type) => Boolean(tables.aircraft.types[type]);
  const navy = await atSea('LHA_Tarawa', { country: 'USA', year: 1989 });
  navy.fly('UH-1H', 2, { country: 'USA', player: true });
  const first = navy.live('normal').operations;
  assert.deepEqual(navy.live('normal').operations, first);
  assert.ok(typesOf(navy.pieces).has('UH-1H') && typesOf(navy.pieces).has('us carrier tech') && typesOf(navy.pieces).has('CV_59_MD3'));
  assert.ok(navy.pieces().every(({ country, hidden }) => country === 'USA' && hidden));
  const war = await atSea('Essex', { country: 'USA', year: 1944 });
  war.live();
  assert.deepEqual([...typesOf(war.pieces)].filter(FLIES), ['F4U-1D']);
  assert.ok(![...typesOf(war.pieces)].some((type) => type.startsWith('CV_') || type.includes('carrier')));
  const nimitz = await atSea('CVN_71');
  nimitz.live();
  assert.ok(!typesOf(nimitz.pieces).has('us carrier tech'), 'the Supercarrier has its own men');
  const red = await atSea('CV_1143_5');
  red.live();
  assert.ok([...typesOf(red.pieces)].filter(FLIES).every((type) => ['Su-33', 'Ka-27'].includes(type)));
});

test('the bases of the players come with the ships of their side, as many as the level takes; without the decks, none', async () => {
  const { does, live, store } = await atSea('LHA_Tarawa');
  does('add_ships', { ...ALL, pos: { x: SEA.x, y: 9000 }, units: [{ type: 'PERRY' }] });
  does('add_ships', { side: 'red', country: 'CJTF Red', pos: { x: SEA.x, y: -19000 }, units: [{ type: 'CV_1143_5' }] });
  does('add_flight', { side: 'blue', country: 'USA', type: 'F-16C_50', count: 1, player: true, start: 'parkingHot', airbaseId: 16 });
  const { bases, count } = live('rich', 'A', { where: 'players' });
  assert.deepEqual(bases.filter(({ kind }) => kind === 'ship').map(({ name }) => name), ['Carrier-1', 'LHA-1 Tarawa'],
    'neither the frigate nor the ship of the others');
  assert.equal(count.ships, 2);
  const none = lifeFor({ level: 'rich', kinds: [], where: 'players', seed: 'A' }, { state: store.state, terrain, tables });
  assert.ok(none.bases.every(({ kind }) => kind !== 'ship'));
});

seaTest('a draw with a ship is the same with life and without, and nothing on its deck hinders its helicopters', () => {
  const flight = { type: 'Mi-24P', count: 4, ship: { template: 'nato-amphibious-group', rescue: true } };
  for (let i = 0; i < 4; i++) {
    const order = orderWith({ seed: `deck${i}`, period: 'modern', date: '2004-05-12', players: { flights: [flight] } });
    const play = (asked) => apply(blank(), draw(asked, { terrain: coast, state: blank(), tables }).operations, coast);
    const plain = play(order), lively = play({ ...order, life: { level: LEVELS[i % 3] } });
    const drawn = (state) => groups(state).filter((one) => one.meta?.source !== 'life').map(({ id, name, x, y }) => [id, name, x, y]);
    assert.deepEqual(drawn(lively), drawn(plain));
    const ships = new Set(groups(lively).filter(({ category }) => category === 'ship').flatMap(({ units }) => units.map(({ id }) => id)));
    const aboard = lifeOfMission(lively).filter(({ units: [{ linkedTo }] }) => ships.has(linkedTo));
    assert.ok(aboard.length > 4, String(aboard.length));
    const found = check(lively, { terrain: coast, tables }).find(({ code }) => code === 'DECK_IN_THE_WAY');
    assert.ok(found?.ok !== false && found?.state !== 'wrong' && !found?.params.found.length, JSON.stringify(found));
  }
});
