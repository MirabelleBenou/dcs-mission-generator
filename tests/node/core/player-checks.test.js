/** What the players meet: the fire over their base and their way, how much of it, how far they go, the wind. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { check } from '../../../src/core/checks.js';
import { openMiz } from '../../../src/core/miz.js';
import { setIn } from '../../../src/core/lua.js';
import { withMeta, withRoot } from '../../../src/core/state.js';
import { indexOf } from '../../../src/core/walk.js';
import { distance, offset } from '../../../src/core/geo.js';
import { createStore } from '../../../src/core/store.js';
import { groupById } from '../../../src/core/views.js';
import { flatland } from '../engine/flatland.js';
import { terrain as syria } from '../engine/theatre.js';
import { handMadeTerrain, missionFiles, mizOf, smallStore, tables } from './helpers.js';

const at = (x, y) => ({ x, y });
const terrain = handMadeTerrain();
const SHAYRAT = syria.airfields.find(({ name }) => name === 'Shayrat');
const OF_THE_PLAYERS = [
  'BASE_UNDER_FIRE',
  'ROUTE_UNDER_FIRE',
  'TOO_MUCH_THREAT',
  'NO_ONE_FOR_SAM',
  'TOO_FAR',
  'OBJECTIVE_OFF_ROUTE',
  'HELICOPTER_WIND',
];
const SA6 = { side: 'red', country: 'USSR', units: [{ type: 'Kub 1S91 str' }, { type: 'Kub 2P25 ln', count: 4 }] };
const SA10 = { side: 'red', country: 'USSR', units: [{ type: 'S-300PS 40B6M tr' }, { type: 'S-300PS 5P85C ln', count: 4 }] };
const SHILKA = { side: 'red', country: 'USSR', units: [{ type: 'ZSU-23-4 Shilka', count: 4 }] };
const HINDS = {
  ...{ side: 'blue', country: 'CJTF Blue', type: 'Mi-24P', count: 2, player: true, role: 'strike' },
  ...{ start: 'air', pos: at(200000, 0), route: [{ pos: at(190000, 0) }] },
};
const PHANTOMS = { ...HINDS, type: 'F-4E-45MC' };
const { pos, route, ...PARKED } = { ...HINDS, start: 'parkingCold' };

/** A place at that distance of another, where a battery can stand. */
function freeNear(center, metres) {
  const places = Array.from({ length: 72 }, (_, i) => offset(center, i * 5, metres));
  return places.find((p) => syria.freeShare(p, 400) === 1 && syria.slopeDeg(p) <= 6);
}

/** An empty map, and what the tests ask of it. */
function scene(land = terrain) {
  const store = createStore(blankMission(tables), { terrain: land, tables });
  const does = (op, input) => {
    const result = store.run(op, input);
    assert.ok(result.ok, `${op}: ${JSON.stringify(result.error)}`);
    return result;
  };
  const all = () => check(store.state, { terrain: land, tables }).filter(({ code }) => OF_THE_PLAYERS.includes(code));
  return {
    store,
    does,
    said: (code) => all().find((c) => c.code === code),
    toSee: () =>
      all()
        .filter(({ state }) => state === 'toSee')
        .map(({ code }) => code),
  };
}

test('a flight on its stand, a battery of medium range at 5 km and one of long range at 15 km: nobody says that all is well', () => {
  const { store, does, said, toSee } = scene(syria);
  const { groupId } = does('add_flight', { ...PARKED, airbaseId: SHAYRAT.id });
  assert.deepEqual(toSee(), []);
  const near = (km) => freeNear(SHAYRAT, km * 1000);
  const batteries = [does('add_group', { ...SA6, pos: near(5) }), does('add_group', { ...SA10, pos: near(15) })].map((g) => g.groupId);
  assert.deepEqual(toSee(), ['BASE_UNDER_FIRE', 'TOO_MUCH_THREAT', 'NO_ONE_FOR_SAM']);
  const { params, refs, severity } = said('BASE_UNDER_FIRE'),
    names = batteries.map((id) => groupById(store.state, id).name);
  assert.deepEqual(params.found, [{ name: groupById(store.state, groupId).name, by: names }]);
  assert.deepEqual([severity, refs.map(({ id }) => id)], ['warning', [groupId, ...batteries]]);
  assert.deepEqual(said('NO_ONE_FOR_SAM').params.found, [{ names }]);
});

test('a flight that hunts radars is there for the batteries', () => {
  const { does, toSee } = scene();
  does('add_flight', HINDS);
  does('add_group', { ...SA6, pos: at(230000, 0) });
  assert.ok(toSee().includes('NO_ONE_FOR_SAM'));
  does('add_flight', { ...PHANTOMS, pos: at(180000, 0) });
  assert.ok(!toSee().includes('NO_ONE_FOR_SAM'));
});

test('what the players meet is counted against their budget, at the difficulty of the draw', () => {
  const { does, said } = scene();
  does('add_flight', { ...HINDS, route: [{ pos: at(100000, 0) }] });
  does('add_group', { ...SHILKA, pos: at(100000, 0) });
  assert.equal(said('TOO_MUCH_THREAT').state, 'good'); // four Shilkas are six points, and two Hinds bear six
  does('add_group', { ...SHILKA, pos: at(103000, 0) });
  assert.deepEqual(said('TOO_MUCH_THREAT').params.found, [{ points: 12, budget: 6 }]);
  does('set_generator', { order: { genre: 'strike', difficulty: 'hard' }, refused: [], summary: {} });
  assert.equal(said('TOO_MUCH_THREAT').params.found[0].budget, 8);
  const far = scene();
  far.does('add_flight', { ...HINDS, route: [{ pos: at(100000, 0) }] });
  for (const y of [0, 3000, 6000]) far.does('add_group', { ...SHILKA, pos: at(-100000, y) });
  assert.equal(far.said('TOO_MUCH_THREAT').state, 'good');
});

test('a way under fire is said with its length, but for what covers the objective on the leg that attacks', () => {
  const { store, does, said } = scene();
  const target = does('add_group', { side: 'red', country: 'USSR', units: [{ type: 'T-55' }], pos: at(50000, 0) });
  does('set_objective', { groupId: target.groupId });
  const { groupId } = does('add_flight', {
    ...PHANTOMS,
    route: [{ pos: at(100000, 0) }, { pos: at(50000, 0) }, { pos: at(100000, 9000) }],
  });
  does('add_group', { ...SA6, pos: at(52000, 0) });
  assert.equal(said('ROUTE_UNDER_FIRE').state, 'good');
  does('add_group', { ...SA6, pos: at(150000, 0) });
  const [{ name, distanceM, by }] = said('ROUTE_UNDER_FIRE').params.found;
  assert.deepEqual([name, by.length], [groupById(store.state, groupId).name, 1]);
  assert.ok(distanceM > 49000 && distanceM < 51000, String(distanceM));
});

test('a way longer than the fuel, or than the session, is said', () => {
  const { does, said } = scene();
  const { groupId } = does('add_flight', { ...HINDS, name: 'HIND', route: [{ pos: at(20000, 0) }, { pos: at(200000, 0) }] });
  assert.deepEqual(said('TOO_FAR').params.found, [{ why: 'fuel', name: 'HIND', lengthM: 360000, rangeM: 450000 }]);
  does('set_route', { groupId, points: [{ pos: at(140000, 0) }, { pos: at(200000, 0) }] });
  assert.equal(said('TOO_FAR').state, 'good');
  does('set_generator', { order: { genre: 'strike', sessionMin: 45 }, refused: [], summary: {} });
  // ten minutes to start, fifteen over the objective, and 120 km at 180 km/h
  assert.deepEqual(said('TOO_FAR').params.found, [{ why: 'time', name: 'HIND', lengthM: 120000, minutes: 65, sessionMin: 45 }]);
  does('set_generator', { order: { genre: 'strike', sessionMin: 65 }, refused: [], summary: {} });
  assert.equal(said('TOO_FAR').state, 'good');
  does('set_route', { groupId, points: [{ pos: at(140000, 0) }, { pos: at(-100000, 0) }] });
  assert.deepEqual(said('TOO_FAR').params.found, [{ why: 'distance', name: 'HIND', lengthM: 300000 }], 'whatever the session');
});

test('an objective that drives is met on its way: a flight may go to any place of that, and not beside it', () => {
  const { does, said } = scene();
  const route = [{ pos: at(50000, 0), speedKmh: 40 }, { pos: at(80000, 0), speedKmh: 40 }];
  const column = does('add_group', { side: 'red', country: 'USSR', units: [{ type: 'T-55' }], pos: at(20000, 0), route });
  does('set_objective', { groupId: column.groupId });
  const { groupId } = does('add_flight', { ...PHANTOMS, role: 'cas', route: [{ pos: at(100000, 0) }, { pos: at(60000, 500) }] });
  assert.equal(said('OBJECTIVE_OFF_ROUTE').state, 'good');
  does('add_group', { ...SA6, pos: at(61000, 0) });
  assert.equal(said('ROUTE_UNDER_FIRE').state, 'good', 'what covers the place of the meeting is met there');
  does('set_route', { groupId, points: [{ pos: at(100000, 0) }, { pos: at(60000, 0) }, { pos: at(100000, 9000) }] });
  assert.equal(said('ROUTE_UNDER_FIRE').state, 'good');
  does('set_route', { groupId, points: [{ pos: at(100000, 0) }, { pos: at(60000, 9000) }] });
  assert.deepEqual(said('OBJECTIVE_OFF_ROUTE').params.found.map(({ distanceM }) => distanceM), [9000]);
});

test('a column is met on its road, however far the bends take it from the straight line', () => {
  const { does, said } = scene(flatland);
  // the roads of this country are squares: from one corner to the other, the way goes by a third one, 28 km from the straight line
  const [from, corner, to] = [at(60000, 40000), at(100000, 40000), at(100000, 80000)];
  const road = flatland.roads.path(from, to).points;
  const bend = road.find((p) => distance(p, corner) < 1 || distance(p, at(60000, 80000)) < 1);
  const column = does('add_group', {
    ...{ side: 'red', country: 'USSR', units: [{ type: 'T-55' }], pos: from },
    route: [{ pos: to, speedKmh: 40, formation: 'On Road' }],
  });
  does('set_objective', { groupId: column.groupId });
  const flight = does('add_flight', { ...HINDS, pos: at(150000, 60000), route: [{ pos: at(bend.x, bend.y + 500) }] });
  assert.equal(said('OBJECTIVE_OFF_ROUTE').state, 'good');
  does('set_route', { groupId: flight.groupId, points: [{ pos: at(80000, 60000) }] });
  assert.equal(said('OBJECTIVE_OFF_ROUTE').state, 'toSee', 'in the middle of the straight line, there is nobody');
});

test('a battery that drives away is not where it started when the players come', () => {
  const { does, said } = scene();
  const route = [{ pos: at(180000, 60000), speedKmh: 40 }];
  const battery = does('add_group', { ...SA6, pos: at(120000, 0), route });
  does('add_flight', { ...PHANTOMS, role: 'cas', route: [{ pos: at(120000, 5000) }, { pos: at(180000, 60000) }] });
  assert.equal(said('ROUTE_UNDER_FIRE').state, 'toSee');
  does('set_objective', { groupId: battery.groupId });
  assert.equal(said('ROUTE_UNDER_FIRE').state, 'good');
});

test('two flights that meet the same column in two places are each judged from their own', () => {
  const { does, said } = scene();
  const route = [{ pos: at(80000, 0), speedKmh: 40 }];
  const column = does('add_group', { side: 'red', country: 'USSR', units: [{ type: 'T-55' }], pos: at(20000, 0), route });
  does('set_objective', { groupId: column.groupId });
  does('add_group', { ...SA6, pos: at(25000, 0) });
  const goes = (name, ...xs) => does('add_flight', { ...PHANTOMS, name, role: 'cas', route: xs.map((x) => ({ pos: at(x, 0) })) });
  goes('BY THE BATTERY', 100000, 30000);
  assert.equal(said('ROUTE_UNDER_FIRE').state, 'good', 'it covers the column there: nobody can keep out of it');
  goes('FURTHER ON', 100000, 75000, 40000);
  assert.deepEqual(said('ROUTE_UNDER_FIRE').params.found.map(({ name }) => name), ['FURTHER ON']);
});

test('a flight that waits on its stand for the hour of its first point has no longer way for that', () => {
  const { does, said } = scene();
  const { groupId } = does('add_flight', { ...PARKED, airbaseId: 14 });
  const { x, y } = terrain.airfields.find(({ id }) => id === 14);
  const points = [{ pos: at(x + 20000, y), etaS: 3000 }, { pos: at(x + 40000, y), speedKmh: 200 }];
  does('set_generator', { order: { genre: 'support', sessionMin: 60 }, refused: [], summary: {} });
  does('set_route', { groupId, points });
  assert.equal(said('TOO_FAR').state, 'good');
  does('set_route', { groupId, points: [...points, { pos: at(x + 190000, y), speedKmh: 200 }] });
  assert.equal(said('TOO_FAR').params.found[0].why, 'time');
});

test('more than twenty knots on the ground is said for helicopters, and for nobody else', () => {
  const { does, said } = scene();
  const wind = (speedKmh) => does('set_weather', { winds: [{ altM: 0, fromDeg: 270, speedKmh }] });
  does('add_flight', PHANTOMS);
  wind(60);
  assert.equal(said('HELICOPTER_WIND').state, 'good');
  does('add_flight', { ...HINDS, pos: at(180000, 0) });
  assert.deepEqual(said('HELICOPTER_WIND').params.found, [{ speedKmh: 60 }]);
  wind(36);
  assert.equal(said('HELICOPTER_WIND').state, 'good');
});

test('the batteries of the file count as soon as a flight is put, and the players of the file as soon as a battery is', async () => {
  const { store, does } = await smallStore({ terrain });
  const fire = () => check(store.state, { terrain, tables }).find(({ code }) => code === 'BASE_UNDER_FIRE');
  assert.equal(fire().why, 'untouched');
  does('set_date_time', { startS: 3600 });
  assert.equal(fire().why, 'untouched');
  // the Hawk of the file covers the Hip of the file, red, and nobody of the blue side starts under a missile
  const put = does('add_flight', { ...PHANTOMS, pos: at(-18000, 60000), route: [{ pos: at(90000, 0) }] });
  assert.deepEqual(fire().params.found, [
    { name: groupById(store.state, put.groupId).name, by: ['Target'] },
    { name: 'Hip', by: ['Hawk'] },
  ]);
  store.undo();
  // a battery alone: the players of the file are looked at against it, and not against what the file had
  const { groupId } = does('add_group', { side: 'blue', country: 'USA', units: [{ type: 'Hawk ln' }], pos: at(40000, -21000) });
  assert.deepEqual(fire().params.found, [{ name: 'Hip', by: [groupById(store.state, groupId).name] }]);
});

const typeOf = (state, groupId, type) =>
  withRoot(
    state,
    'mission',
    setIn(state.docs.mission.root, [...indexOf(state.docs.mission.root).groups.get(groupId).path, 'units', 1, 'type'], type),
  );
const one = (state, code) => {
  const { state: judged, why, params, refs } = check(state, { terrain, tables }).find((c) => c.code === code);
  return { judged, why, types: params.types, ids: refs.map(({ id }) => id) };
};
const OF_THE_FIRE = OF_THE_PLAYERS.slice(0, 4);

test('a ship, or a battery that a mod brings, close to the players: nobody says that all is well, and its type is named', async () => {
  const { store, does } = await smallStore({ terrain });
  const near = { ...HINDS, side: 'red', country: 'USSR', pos: at(-60000, -100000), route: [{ pos: at(-40000, -100000) }] };
  does('add_flight', near); // 20 km from the aircraft carrier of the file
  // our tables know the reach of its weapons: its fire is over the base of the flight
  assert.equal(one(store.state, 'BASE_UNDER_FIRE').judged, 'toSee');
  const modded = typeOf(store.state, 10, 'Some-Ship');
  for (const code of OF_THE_FIRE) {
    const { judged, why, types, ids } = one(modded, code);
    if (judged === 'toSee') continue;
    assert.deepEqual([code, judged, why, types, ids], [code, 'notLooked', 'unknownType', ['Some-Ship'], [10]]);
  }
  assert.equal(one(modded, 'BASE_UNDER_FIRE').judged === 'good', false);
  const other = scene(),
    { groupId } = other.does('add_group', { ...SHILKA, pos: at(195000, 0) });
  other.does('add_flight', HINDS);
  assert.equal(other.said('BASE_UNDER_FIRE').state, 'good');
  const strange = typeOf(other.store.state, groupId, 'Some-SAM');
  for (const code of OF_THE_FIRE) {
    assert.deepEqual(one(strange, code), { judged: 'notLooked', why: 'unknownType', types: ['Some-SAM'], ids: [groupId] }, code);
  }
  // what is wrong is said first, and what is too far for any weapon that we know is not in the way
  other.does('add_group', { ...SA6, pos: at(205000, 0) });
  assert.equal(one(typeOf(other.store.state, groupId, 'Some-SAM'), 'BASE_UNDER_FIRE').judged, 'toSee');
  const far = scene(),
    away = far.does('add_group', { ...SHILKA, pos: at(-100000, 0) }).groupId;
  far.does('add_flight', HINDS);
  assert.equal(one(typeOf(far.store.state, away, 'Some-SAM'), 'BASE_UNDER_FIRE').judged, 'good');
});

test('an aircraft that our tables do not know has no fuel that we could count, nor weight against the enemy', () => {
  const { store, does } = scene();
  const { groupId } = does('add_flight', { ...HINDS, count: 1, route: [{ pos: at(-250000, 0) }] });
  assert.equal(one(store.state, 'TOO_FAR').judged, 'toSee');
  const unknown = { judged: 'notLooked', why: 'unknownType', types: ['A-29B'], ids: [groupId] };
  assert.deepEqual(one(typeOf(store.state, groupId, 'A-29B'), 'TOO_FAR'), unknown);
  assert.equal(one(typeOf(store.state, groupId, 'A-29B'), 'TOO_MUCH_THREAT').judged, 'good', 'there is nothing to bear');
  does('add_group', { ...SA6, pos: at(190000, 0) });
  for (const code of ['TOO_MUCH_THREAT', 'NO_ONE_FOR_SAM']) {
    assert.equal(one(store.state, code).judged, 'toSee', code);
    assert.deepEqual(one(typeOf(store.state, groupId, 'A-29B'), code), unknown, code);
  }
});

test('an objective where no flight of players goes is said, whatever they were told to do; those who defend it are not asked', () => {
  const { store, does, said } = scene();
  const { groupId } = does('add_group', { ...SHILKA, pos: at(50000, 0) });
  does('set_objective', { groupId });
  does('add_flight', { ...PHANTOMS, side: 'red', country: 'USSR', type: 'MiG-29A', role: 'cap' });
  assert.equal(said('OBJECTIVE_OFF_ROUTE').state, 'good');
  const patrol = (x) => does('add_flight', { ...PHANTOMS, role: 'cap', route: [{ pos: at(x, 0) }] }).groupId;
  const [, near] = [patrol(150000), patrol(120000)];
  const { params, refs } = said('OBJECTIVE_OFF_ROUTE');
  assert.deepEqual(params.found, [{ why: 'nobody', name: groupById(store.state, near).name, distanceM: 70000 }]);
  assert.deepEqual(refs, [{ kind: 'group', id: near }]);
  does('add_flight', { ...PHANTOMS, route: [{ pos: at(50000, 0) }] });
  assert.equal(said('OBJECTIVE_OFF_ROUTE').state, 'good');
  const gone = withMeta(store.state, { objective: { group: 999 } });
  assert.deepEqual(one(gone, 'OBJECTIVE_OFF_ROUTE').why, 'noObjective');
});

test('a check that nobody could make is never good, and says what lacked', async () => {
  const states = (state, { land = null, t = tables } = {}) =>
    Object.fromEntries(check(state, { terrain: land, tables: t }).map((c) => [c.code, c.why ?? c.state]));
  const opened = await openMiz(await mizOf(missionFiles()));
  // a mission that was only opened: the ground that nobody has, then what nobody changed
  const fresh = states(opened);
  assert.deepEqual(
    [fresh.BAD_GROUND, fresh.NO_ROAD_PATH, fresh.BASE_UNDER_FIRE, fresh.TWO_WITH_ONE_ID],
    [...['noTerrain', 'noTerrain'], ...['untouched', 'untouched']],
  );
  assert.equal(states(opened, { land: terrain }).BAD_GROUND, 'untouched');
  assert.equal(states(opened, { land: terrain }).AIRBASE_NOT_FRIENDLY, 'good');
  const { store, does } = scene();
  const empty = states(store.state, { land: terrain });
  assert.deepEqual([empty.BAD_GROUND, empty.BASE_UNDER_FIRE, empty.OBJECTIVE_OFF_ROUTE], ['good', 'noPlayers', 'noObjective']);
  does('add_flight', { ...PARKED, airbaseId: 14 });
  const { groupId } = does('add_group', { ...SHILKA, pos: at(0, 0) });
  does('set_objective', { groupId });
  const flying = states(store.state, { land: terrain });
  assert.deepEqual([flying.TOO_FAR, flying.OBJECTIVE_OFF_ROUTE, flying.HELICOPTER_WIND], ['noRoute', 'noRoute', 'good']);
  const dynamic = withRoot(store.state, 'mission', setIn(store.state.docs.mission.root, ['weather', 'atmosphere_type'], 1));
  assert.equal(states(dynamic, { land: terrain }).HELICOPTER_WIND, 'dynamicWeather');
  const { threatWeights, serviceYears, ...others } = tables;
  assert.ok(threatWeights && serviceYears);
  const without = states(store.state, { land: terrain, t: others });
  assert.deepEqual([without.TOO_MUCH_THREAT, without.TOO_RECENT, without.BAD_GROUND], ['noTable', 'noTable', 'good']);
});

test('the check of the budget counts the ships apart from what is ashore', () => {
  const { does, said } = scene(handMadeTerrain()),
    sea = { x: -340000, y: 0 };
  does('add_flight', { ...HINDS, route: [{ pos: sea }] });
  does('add_ships', { side: 'red', country: 'Russia', pos: sea, units: [{ type: 'MOSCOW' }] });
  const [found] = said('TOO_MUCH_THREAT').params.found;
  assert.deepEqual([found.why, found.points], ['atSea', 0]);
  assert.ok(found.atSea > found.budget);
});
