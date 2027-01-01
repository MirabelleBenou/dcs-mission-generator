/** The hours of a flight follow its way: what somebody does to it after the draw moves its departure, or its arrival when it is alone. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { distance, pathLength } from '../../../src/core/geo.js';
import { fromMiddle } from '../../../src/core/session.js';
import { createStore } from '../../../src/core/store.js';
import { teamOf } from '../../../src/core/team.js';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { baseOperations, basesFor, closestFit } from '../../../src/ui/bases.js';
import { startMinAt } from './judge.js';
import { apply, firstMission, inSlot, orderWith, play, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

const byAi = (type, role) => ({ type, count: 2, crew: 'ai', role });
const HINDS = { type: 'Mi-24P', count: 4 };
const FLIGHTS = [HINDS, byAi('F-4E-45MC', 'strike'), byAi('Mirage-F1CE', 'cap')];
const [MAIN, ATTACK, COVER] = ['flight1', 'flight2', 'flight3'];
/** The engines of four Mi-24P, as DCS showed them, where they leave from. */
const enginesS = (state) => startMinAt(flightIn(state, MAIN), { after: state, terrain }) * 60;
/** What a point 2 km aside takes of a helicopter, and a little more. */
const TO_SPARE_S = 90;
/** The first mission whose helicopters have that time to spare on the ground: many leave as soon as their engines are ready. */
const { order, after: drawn } = firstMission((i) => (
  orderWith({ seed: i ? `W1x${i}` : 'W1', period: 'coldWar', sessionMin: 90, players: { flights: FLIGHTS } })), terrain,
({ after }) => memberIn(after, MAIN).takeOffS - enginesS(after) >= TO_SPARE_S);

const open = (state = drawn) => createStore(state, { terrain, tables });
function flightIn(state, slot) { return inSlot(state, slot)[0]; }
function memberIn(state, slot) { return teamOf(state, groups(state)).members.find(({ group }) => group.id === flightIn(state, slot).id); }
const hoursIn = (state, slot) => {
  const { startS, takeOffS, onStationS, untilS, gapS } = memberIn(state, slot);
  return { startS, takeOffS, onStationS, untilS, gapS };
};
/** Does something to the flight of a slot, as the screen does. */
function does(store, slot, op, input) {
  const flight = flightIn(store.state, slot);
  const result = store.run(op, { groupId: flight.id, ...(typeof input === 'function' ? input(flight) : input) }, 'user');
  assert.ok(result.ok, `${op}: ${JSON.stringify(result.error)}`);
  return result;
}
/** Puts a point so many kilometres aside, on the side where that makes the way the longest. */
const aside = (index, km) => ({ route }) => {
  const { x, y } = route[index], bearings = Array.from({ length: 8 }, (_, i) => i * Math.PI / 4);
  const places = bearings.map((a) => ({ x: x + km * 1000 * Math.cos(a), y: y + km * 1000 * Math.sin(a) }));
  const wayBy = (place) => pathLength(route.with(index, place));
  return { index, to: places.reduce((longest, place) => (wayBy(place) > wayBy(longest) ? place : longest)) };
};
/** The points before which a flight waits: on the ground, and until the end of its racetrack for one that has one. */
const waitsOf = (state, slot) => (slot === COVER ? [1, memberIn(state, slot).key + 1] : [1]);

/** The whole team ten minutes later, as the screen does it: one of them starts later, and H is put at his hour. */
function putBack(store) {
  const startS = hoursIn(store.state, COVER).startS + 600;
  does(store, COVER, 'set_start', ({ route: [{ type }] }) => ({ start: type, startS }));
  does(store, COVER, 'set_team_hour', {});
}

/** Each leg takes what its speed asks for, but where the flight waits: no hour of the route contradicts another. */
function assertFlown({ name, route }, waitsBefore) {
  route.slice(1).forEach((point, i) => {
    const took = point.etaS - route[i].etaS, needed = distance(route[i], point) / point.speedKmh * 3.6;
    const isWait = waitsBefore.includes(i + 1);
    assert.ok(isWait ? took >= needed - 2 : Math.abs(took - needed) <= 2, `${name}, leg ${i + 1}: ${took} s for ${needed}`);
  });
}

test('a flight of a team keeps its hour over the objective, and leaves the sooner for a longer way', () => {
  const store = open(), before = hoursIn(drawn, ATTACK);
  does(store, ATTACK, 'move_waypoint', aside(1, 36));
  const now = hoursIn(store.state, ATTACK), flight = flightIn(store.state, ATTACK);
  assert.equal(now.onStationS, before.onStationS);
  assert.ok(now.takeOffS < before.takeOffS - 120, `${before.takeOffS} then ${now.takeOffS}`);
  assert.equal(flight.route[0].etaS, now.startS, 'the AI comes with its engines at that hour');
  assertFlown(flight, [1]);
  for (const slot of [MAIN, COVER]) assert.deepEqual(hoursIn(store.state, slot), hoursIn(drawn, slot));
  assert.equal(teamOf(store.state, groups(store.state)).isOld, false);
  store.undo();
  assert.equal(store.state, drawn, 'one step of undo');
});

const GESTURES = {
  'a point more on its way': ['add_waypoint', ({ route: [, first] }) => (
    { afterIndex: 1, point: { pos: { x: first.x + 2000, y: first.y } } })],
  'a point more before all the others': ['add_waypoint', ({ route: [, first] }) => (
    { afterIndex: 0, point: { pos: { x: first.x - 1000, y: first.y - 1000 } } })],
  'a point less': ['delete_waypoint', { index: 1 }],
  'another speed on a leg': ['set_waypoint', { index: 2, speedKmh: 200 }],
  'another speed on the first leg, where its hour was': ['set_waypoint', { index: 1, speedKmh: 200 }],
  'its engines running': ['set_start', { start: 'parkingHot' }],
};
for (const [name, [op, input]] of Object.entries(GESTURES)) {
  test(`${name}: it is there at the same hour`, () => {
    const store = open();
    does(store, MAIN, op, input);
    const { onStationS, gapS, takeOffS } = hoursIn(store.state, MAIN), flight = flightIn(store.state, MAIN);
    assert.deepEqual([onStationS, gapS], [hoursIn(drawn, MAIN).onStationS, 0]);
    assertFlown(flight, [1]);
    assert.equal(flight.route[1].timeLocked, true, 'it waits on the ground, and nowhere else');
    assert.ok(takeOffS >= 600, 'its engines have their ten minutes');
  });
}

test('one that cannot leave soon enough is late, by as much as is said; the others may be put back with it', () => {
  const store = open(), planned = hoursIn(drawn, MAIN).onStationS;
  does(store, MAIN, 'move_waypoint', aside(1, 41));
  const late = memberIn(store.state, MAIN), team = teamOf(store.state, groups(store.state));
  assert.ok(late.gapS > 300 && late.isMain && !late.isOld);
  assert.equal(late.onStationS, planned + late.gapS);
  assert.equal(late.atS, late.onStationS);
  assert.equal(team.atS, planned, 'H is still what the others were set by');
  assert.equal(late.takeOffS, enginesS(store.state), 'it leaves as soon as its engines are ready');
  const found = check(store.state, { terrain, tables }).find(({ code }) => code === 'LATE_FOR_TEAM').params.found;
  assert.deepEqual(found.map(({ why, minutes }) => [why, minutes]), [['late', Math.round(late.gapS / 60)]]);

  const { byS } = store.run(found[0].fix.op, found[0].fix.input, 'fix');
  assert.ok(Math.abs(byS - late.gapS) <= 30 && byS % 60 === 0, 'H is the minute at which it is told to be there');
  const again = teamOf(store.state, groups(store.state));
  assert.equal(again.atS, planned + byS);
  for (const slot of [MAIN, ATTACK, COVER]) {
    const { gapS, onStationS, untilS } = hoursIn(store.state, slot), was = hoursIn(drawn, slot);
    if (slot === MAIN) assert.deepEqual([onStationS, gapS], [late.onStationS, late.gapS - byS], 'the one that they are set by stays');
    else {
      assert.deepEqual([gapS, onStationS], [0, was.onStationS + byS], slot);
      assert.ok(Math.abs(untilS - was.untilS - byS) <= 1, `${slot} stays as long as before`);
    }
    assertFlown(flightIn(store.state, slot), waitsOf(store.state, slot));
  }
  store.undo();
  store.undo();
  assert.equal(store.state, drawn);
});

test('a base from which it cannot be there in time is given all the same, and the flight is late', () => {
  const flight = flightIn(drawn, MAIN), bases = basesFor(open(), flight, 'both').filter(({ why, isNow }) => !why && !isNow);
  let late = 0;
  for (const base of bases) {
    const store = open(), result = store.run('apply_batch', { label: 'base', operations: baseOperations(flight, 'both', base) }, 'base');
    assert.ok(result.ok, `${base.name}: ${JSON.stringify(result.error)}`);
    const { gapS, takeOffS } = hoursIn(store.state, MAIN), { route } = flightIn(store.state, MAIN), readyS = enginesS(store.state);
    assert.deepEqual([route[0].airbaseId, route.at(-1).airbaseId], [base.id, base.id]);
    assert.ok(gapS === 0 || (gapS > 0 && Math.abs(takeOffS - readyS) <= 1), `${base.name}: ${gapS} s late, off at ${takeOffS}`);
    assertFlown(flightIn(store.state, MAIN), [1]);
    if (gapS >= 60) late++;
  }
  // more than 20 bases, 10 of them too far, where the map has the airfields for it
  const least = Math.min(20, terrain.airfields.length / 3);
  assert.ok(bases.length > least && late > least / 2, `${late} of ${bases.length}`);
});

test('what is proposed instead of a base is never that one, and one that the flight can have', () => {
  const bases = basesFor(open(), flightIn(drawn, MAIN), 'both');
  for (const refused of bases) {
    const other = closestFit(bases, refused);
    assert.ok(other.key !== refused.key && !other.why && !other.isNow, `${other.name} for ${refused.name}`);
    assert.equal(closestFit(bases, refused, ({ key }) => ![refused.key, other.key].includes(key)).key === other.key, false);
  }
  assert.equal(closestFit(bases, bases[0], () => false), null);
});

test('the hour asked for the first point is the one that it has, however soon', () => {
  let asked = 0;
  const team = [HINDS, byAi('Mirage-F1CE', 'cap'), byAi('F-4E-45MC', 'strike'), byAi('F-16C_50', 'sead')];
  for (const [seed, genre, sessionMin] of [['C2', 'interdiction', 120], ['C7', 'airDefence', 90]]) {
    const { after } = play(orderWith({ seed, genre, period: 'modern', sessionMin, players: { flights: team } }), terrain);
    for (const { group, crew } of teamOf(after, groups(after)).members.filter((member) => member.crew === 'ai')) {
      for (let etaS = 60; etaS < group.route[1].etaS - 30; etaS += 60) {
        const store = open(after), { ok } = store.run('set_waypoint', { groupId: group.id, index: 1, etaS }, 'user');
        if (!ok) continue;
        asked++;
        const [, first] = groups(store.state).find(({ id }) => id === group.id).route;
        assert.deepEqual([first.etaS, first.timeLocked], [etaS, true], `${seed}, ${crew}, ${group.name}`);
      }
    }
  }
  assert.ok(asked > 50, `${asked}`);
});

test('an hour fixed at any point of a route, the landing too, is still there after three draws', () => {
  const { route } = flightIn(drawn, MAIN);
  for (let index = 1; index < route.length; index++) {
    const store = open(), his = Math.round(route[index].etaS + 240);
    does(store, MAIN, 'set_waypoint', { index, etaS: his });
    let { state } = store;
    for (const seed of ['W1a', 'W1b', 'W1c']) {
      const flights = [MAIN, ATTACK, COVER].map((slot, i) => ({ ...FLIGHTS[i], groupId: flightIn(state, slot).id }));
      const { operations } = draw({ ...order, seed, players: { flights } }, { terrain, state, tables, tries: {} });
      state = apply(state, operations, terrain);
      const { etaS, timeLocked } = flightIn(state, MAIN).route[index];
      assert.deepEqual([etaS, timeLocked], [his, true], `point ${index}, ${seed}`);
    }
  }
});

test('brought back near its first way, a late flight is on time again', () => {
  const store = open();
  const { x, y } = flightIn(drawn, MAIN).route[1];
  does(store, MAIN, 'move_waypoint', aside(1, 41));
  does(store, MAIN, 'move_waypoint', { index: 1, to: { x, y } });
  assert.deepEqual(hoursIn(store.state, MAIN), hoursIn(drawn, MAIN));
});

test('an hour that somebody fixed holds, and the departure goes with it', () => {
  const store = open();
  putBack(store);
  const over = memberIn(store.state, MAIN).key, { onStationS: planned, takeOffS } = hoursIn(store.state, MAIN), his = planned + 300;
  const waitS = takeOffS - enginesS(store.state);
  assert.ok(waitS >= 600, `it waits ${waitS} s on the ground`);
  does(store, MAIN, 'set_waypoint', { index: over, etaS: his });
  assert.deepEqual([hoursIn(store.state, MAIN).onStationS, hoursIn(store.state, MAIN).gapS], [his, 300]);
  does(store, MAIN, 'move_waypoint', aside(1, 11));
  const { route } = flightIn(store.state, MAIN);
  assert.equal(route[over].etaS, his);
  assert.ok(Math.abs(route[over].speedKmh - 180) < 2, 'the leg to it is flown as before');
  assertFlown(flightIn(store.state, MAIN), [1]);
  // much too soon for a helicopter: it holds all the same, and the checks say so. The core takes what is flown at less than 400 km/h
  const legS = distance(route[over - 1], route[over]) / 1000 / 180 * 3600, now = hoursIn(store.state, MAIN);
  const soon = Math.round(now.onStationS - (now.takeOffS - enginesS(store.state)) - legS + legS * 180 / 350);
  does(store, MAIN, 'set_waypoint', { index: over, etaS: soon });
  const found = check(store.state, { terrain, tables }).find(({ code }) => code === 'TOO_FAST_FOR_HOUR').params.found[0];
  assert.equal(flightIn(store.state, MAIN).route[over].etaS, soon);
  assert.equal(hoursIn(store.state, MAIN).takeOffS, enginesS(store.state), 'it leaves as soon as it can');
  assert.equal(found.index, over);
  assert.ok(store.run(found.fix.op, found.fix.input, 'fix').ok);
  assert.equal(check(store.state, { terrain, tables }).find(({ code }) => code === 'TOO_FAST_FOR_HOUR').state, 'good');
});

test('a flight may start after the hour that the draw had given to its first point', () => {
  for (const [slot, startS] of [[MAIN, 2400], [ATTACK, 3000], [COVER, 3900]]) {
    const store = open();
    does(store, slot, 'set_start', { start: 'parkingCold', startS });
    const { takeOffS, onStationS, gapS } = hoursIn(store.state, slot);
    assert.ok(takeOffS >= startS + 600 && onStationS > takeOffS && gapS > 0, `${slot}: ${takeOffS} ${onStationS} ${gapS}`);
    assert.equal(flightIn(store.state, slot).route[0].etaS, startS);
    assertFlown(flightIn(store.state, slot), waitsOf(store.state, slot));
  }
});

test('sooner than its first point allowed, an hour makes the flight leave sooner, the AI too', () => {
  for (const slot of [MAIN, ATTACK]) {
    const store = open();
    putBack(store);
    const { key, onStationS, startS, takeOffS } = memberIn(store.state, slot);
    assert.ok(startS >= 200 && takeOffS - 600 >= 200, `${slot}: starts at ${startS}, off at ${takeOffS}`);
    does(store, slot, 'set_waypoint', { index: key, etaS: onStationS - 200 });
    const now = hoursIn(store.state, slot);
    assert.deepEqual([now.onStationS, now.gapS, now.startS], [onStationS - 200, -200, startS - 200], slot);
    assertFlown(flightIn(store.state, slot), [1]);
  }
});

test('a patrol keeps its racetrack until the same hour, wherever that is', () => {
  const store = open();
  does(store, COVER, 'move_waypoint', aside(1, 10));
  const { untilS, gapS } = hoursIn(store.state, COVER);
  assert.equal(untilS, hoursIn(drawn, COVER).untilS);
  assert.ok(gapS < 60, `${gapS} s: it had no time to spare`);
  assertFlown(flightIn(store.state, COVER), waitsOf(store.state, COVER));
});

test('one that no longer goes over the objective has no hour there', () => {
  const store = open();
  does(store, MAIN, 'delete_waypoint', { index: memberIn(drawn, MAIN).key });
  assert.equal(memberIn(store.state, MAIN).isOld, true);
});

test('alone, a flight keeps its departure, and its arrival moves', () => {
  const alone = play({ ...order, genre: 'airDefence', players: { flights: [HINDS] } }, terrain).after, store = open(alone);
  const [was] = inSlot(alone, MAIN), leaves = ({ route }) => {
    const [start, first] = fromMiddle(route); // as the draw and the cards count it
    return first.etaS - distance(start, first) / first.speedKmh * 3.6;
  };
  assert.equal(was.route[1].timeLocked, true);
  does(store, MAIN, 'move_waypoint', aside(1, 21));
  const now = flightIn(store.state, MAIN);
  assert.ok(Math.abs(leaves(now) - leaves(was)) <= 5, `${leaves(was)} then ${leaves(now)}`);
  assert.ok(Math.abs(now.route.at(-1).etaS - was.route.at(-1).etaS) > 60);
  assertFlown(now, [1]);
});

test('from another base, the route stays that of the draw, its hour too, and both hold at the next one', () => {
  const store = open(), [{ route: [{ airbaseId }] }] = inSlot(drawn, ATTACK);
  const { airbases } = store.run('list_airbases', { limit: 100 });
  const others = airbases.filter(({ id, side }) => id !== airbaseId && side !== 'red').map(({ id }) => id);
  const { id: groupId } = flightIn(drawn, ATTACK);
  const free = (id) => store.run('set_start', { groupId, start: 'parkingCold', airbaseId: id }, 'user').ok;
  const chosen = others.find(free);
  const { onStationS, gapS, takeOffS } = hoursIn(store.state, ATTACK);
  assert.ok(Number.isInteger(chosen));
  assert.equal(onStationS - gapS, hoursIn(drawn, ATTACK).onStationS);
  assert.ok(takeOffS >= 900);
  assertFlown(flightIn(store.state, ATTACK), [1]);
  const flights = order.players.flights.map((flight, i) => ({ ...flight, groupId: flightIn(store.state, `flight${i + 1}`).id }));
  const { operations } = draw({ ...order, seed: 'W2', players: { flights } }, { terrain, state: store.state, tables, tries: {} });
  const next = apply(store.state, operations, terrain);
  assert.equal(flightIn(next, ATTACK).route[0].airbaseId, chosen);
  assert.equal(memberIn(next, ATTACK).isOld, false);
  assert.equal(memberIn(next, ATTACK).gapS, 0, 'they are all set together again');
});

test('a flight that comes back to its new base still has the route of the draw, and the next one brings it home', () => {
  const store = open(), { id: groupId, route } = flightIn(drawn, ATTACK), index = route.length - 1;
  const { airbases } = store.run('list_airbases', { limit: 100 });
  const { id: airbaseId } = airbases.filter(({ id, side }) => id !== route[0].airbaseId && side !== 'red')
    .find(({ id }) => store.run('set_start', { groupId, start: 'parkingCold', airbaseId: id }, 'user').ok);
  does(store, ATTACK, 'set_waypoint', { index, type: 'land', airbaseId });
  const flights = order.players.flights.map((flight, i) => ({ ...flight, groupId: flightIn(store.state, `flight${i + 1}`).id }));
  const { operations, refused } = draw({ ...order, seed: 'W3', players: { flights } },
    { terrain, state: store.state, tables, tries: {} });
  assert.ok(!refused.some(({ code }) => code === 'ROUTE_KEPT'), 'its way is drawn again');
  const next = flightIn(apply(store.state, operations, terrain), ATTACK);
  assert.deepEqual([next.route[0].airbaseId, next.route.at(-1).airbaseId], [airbaseId, airbaseId]);
});

test('whoever puts by batch counts his hours himself', () => {
  const store = open(), { route } = flightIn(drawn, ATTACK);
  does(store, ATTACK, 'move_waypoint', (flight) => ({ ...aside(1, 36)(flight), touch: false }));
  assert.equal(flightIn(store.state, ATTACK).route[1].etaS, route[1].etaS);
});
