/** The stands of a flight whose first aircraft is put where somebody points, on the published map of Syria. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { chooseStands, findAirfield, standRef, standsFor, standSpacingM } from '../../../src/core/stands.js';
import { createStore } from '../../../src/core/store.js';
import { groupById } from '../../../src/core/views.js';
import { baseOperations } from '../../../src/ui/bases.js';
import { standsDropped, standsOfFlight, standsToTake } from '../../../src/ui/stand_plan/model.js';
import { blank, tables } from '../engine/mission_kit.js';
import { syria } from '../engine/syria.js';

const HERZLIYA = 66;
const field = findAirfield(syria, HERZLIYA);
const named = name => field.stands.find(stand => stand.name === name);
const HUEY = { side: 'blue', country: 'CJTF Blue', type: 'UH-1H', count: 1, player: true, start: 'parkingCold', airbaseId: HERZLIYA };

function mission(...taken) {
  const store = createStore(blank(), { terrain: syria, tables });
  const add = given => {
    const done = store.run('add_flight', { ...HUEY, ...given });
    assert.ok(done.ok, JSON.stringify(done.error));
    return done.groupId;
  };
  taken.forEach(name => add({ stands: [name] }));
  const ctx = () => ({ state: store.state, terrain: syria, tables });
  return { store, add, ctx };
}

/** The names of the stands of a flight of `count` whose first aircraft is pointed at `asked`, the finger on it. */
const rowFrom = (ctx, asked, count = 4, from = named(asked)) =>
  chooseStands(ctx, HERZLIYA, 'helicopter', 'UH-1H', count, { at: named(asked).id, from }).map(({ name }) => name);

test('from the stand that is pointed at, the others take those that follow by name', () => {
  assert.deepEqual(rowFrom(mission().ctx(), '28'), ['28', '29', '30', '31']);
});

test('a stand that is taken is passed over, and the others take the closest free ones', () => {
  assert.deepEqual(rowFrom(mission('30').ctx(), '28'), ['28', '29', '31', '32']);
});

test('the stand that follows by name is not taken when it is across the runway', () => {
  assert.ok(distance(named('47'), named('48')) > 1.5 * standSpacingM(field));
  assert.deepEqual(rowFrom(mission().ctx(), '47'), ['47', '46', '45', '44']);
});

test('when the stand pointed at is taken, the first aircraft takes the free one closest to the finger', () => {
  const finger = { x: named('28').x - 6, y: named('28').y + 8 };
  const [first] = rowFrom(mission('28').ctx(), '28', 2, finger);
  const closest = standsFor(mission('28').ctx(), HERZLIYA, 'helicopter', 'UH-1H').filter(({ takenBy }) => takenBy === null)
    .sort((a, b) => distance(a, finger) - distance(b, finger))[0];
  assert.equal(first, closest.name);
});

test('a stand too small for the aircraft is passed over when pointed at, and refused to one that is dragged there', () => {
  const { store, add, ctx } = mission(), hind = { type: 'Mi-24P', stands: ['01'] }, id = add(hind);
  const [first] = chooseStands(ctx(), HERZLIYA, 'helicopter', 'Mi-24P', 1, { at: named('05').id, from: named('05') });
  assert.notEqual(first.name, '05');
  const stands = standsToTake(ctx(), groupById(store.state, id), 0, named('05'));
  const done = store.run('set_start', { groupId: id, start: 'parkingCold', airbaseId: HERZLIYA, stands });
  assert.deepEqual([done.ok, done.error.code], [false, 'WRONG_STAND']);
});

test('without a stand pointed at, the same stands as ever, on every airfield of the map', () => {
  /** The rule as it was: the closest free stand to the middle of the airfield, then each time the closest to the one before. */
  const usual = (free, from, count) => {
    const chosen = [];
    while (chosen.length < count) {
      const near = chosen.at(-1) ?? from;
      chosen.push(free.filter(stand => !chosen.includes(stand))
        .reduce((best, stand) => (distance(near, stand) < distance(near, best) ? stand : best)));
    }
    return chosen;
  };
  const ctx = mission('28', '30').ctx();
  let compared = 0;
  for (const airfield of syria.airfields) {
    for (const [category, type] of [['helicopter', 'UH-1H'], ['plane', 'Su-25T']]) {
      const free = standsFor(ctx, airfield.id, category, type).filter(({ takenBy }) => takenBy === null);
      for (const count of [1, 2, 4].filter(n => n <= free.length)) {
        assert.deepEqual(chooseStands(ctx, airfield.id, category, type, count), usual(free, airfield, count), airfield.name);
        compared += 1;
      }
    }
  }
  assert.ok(compared > 500, `${compared}`);
});

test('two aircraft trade their stands, and nothing else of the flight changes', () => {
  const { store, add, ctx } = mission();
  const id = add({ count: 3, stands: ['28', '29', '30'], route: [{ pos: { x: -280000, y: -90000 } }] });
  const now = () => groupById(store.state, id), names = () => standsOfFlight(syria, now()).map(({ name }) => name);
  // engines, hour, route, callsigns, loads and liveries; the heading goes with the first leg, whose start moves with the lead
  const kept = () => {
    const { units, route, x, y, headingDeg, meta, ...rest } = now();
    return { ...rest, route: route.slice(1).map(({ x: north, y: east, speedKmh }) => [north, east, speedKmh]),
      start: [route[0].type, route[0].etaS], units: units.map(({ x: at, y: to, stand, standId, headingDeg: facing, ...unit }) => unit),
      load: store.run('get_object', { ref: { kind: 'group', id }, parts: ['payload'] }).object.payload };
  };
  const before = kept(), give = stands => {
    const done = store.run('set_start', { groupId: id, start: 'parkingCold', airbaseId: HERZLIYA, stands });
    assert.ok(done.ok, JSON.stringify(done.error));
  };
  const swap = standsDropped(ctx(), now(), 0, named('30'));
  assert.ok(swap.isSwap);
  give(swap.stands);
  assert.deepEqual(names(), ['30', '29', '28']);
  give(standsDropped(ctx(), now(), 1, named('33')).stands);
  assert.deepEqual(names(), ['30', '33', '28']);
  assert.deepEqual(kept(), before);
});

test('on its own airfield the stands are all that a drag changes; on another one the return goes along', () => {
  const { store, add } = mission();
  const id = add({ count: 2, route: [{ pos: { x: -280000, y: -90000 } }, { pos: { x: -312000, y: -109700 }, type: 'land',
    airbaseId: HERZLIYA }] });
  const flight = groupById(store.state, id), here = { isPad: false, id: HERZLIYA, x: field.x, y: field.y };
  const stands = [named('28'), named('29')].map(stand => standRef(field, stand));
  assert.deepEqual(baseOperations(flight, 'both', here, stands),
    [{ op: 'set_start', input: { groupId: id, start: 'parkingCold', airbaseId: HERZLIYA, stands } }]);
  const other = { isPad: false, id: 16, x: 0, y: 0 };
  assert.deepEqual(baseOperations(flight, 'both', other, ['1', '2']).map(({ op }) => op), ['set_start', 'set_waypoint']);
});

test('an aircraft on no stand that we know is not put on that of another of its flight, which has nothing to take from it', () => {
  const { store, add, ctx } = mission(), id = add({ count: 3, stands: ['28', '29', '30'] });
  const flight = groupById(store.state, id);
  /** The flight, as a mission from elsewhere may have it: some of its aircraft away from every stand. */
  const astray = (...away) => ({ ...flight, units: flight.units.map((unit, i) => (away.includes(i)
    ? { ...unit, stand: undefined, standId: undefined, x: unit.x + 500, y: unit.y + 500 } : unit)) });
  assert.deepEqual(standsDropped(ctx(), astray(0), 0, named('29')), { code: 'STAND_TAKEN' });
  assert.equal(standsDropped(ctx(), astray(0), 0, named('33')).isSwap, false);
  // a third one astray changes nothing to the trade of the two others
  const { stands, isSwap } = standsDropped(ctx(), astray(2), 0, named('29'));
  assert.deepEqual([isSwap, ...stands.slice(0, 2)], [true, '29', '28']);
});
