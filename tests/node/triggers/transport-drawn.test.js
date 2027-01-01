/** Missions of transport as they are drawn, flown in a real Lua at the hours of their own route: whoever comes, nobody is forgotten. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sentencesOf } from '../../../src/core/triggers/ours.js';
import { carriages } from '../../../src/core/carriage.js';
import { stopOfAi } from '../../../src/core/transport.js';
import { groupById } from '../../../src/core/views.js';
import { flatland } from '../engine/flatland.js';
import { orderWith, play } from '../engine/mission_kit.js';
import { tables } from '../core/helpers.js';
import { away, noLua, onGround, playTold, told } from './carried-play.js';
import { inRealLua, playing } from './helpers.js';

const STOP_S = 180;
const skip = noLua;

/** A mission of one flight, with its sentence and the hours of its stops. */
function lifted(flight, { expected, seed = 'lift', ...more } = {}) {
  const order = orderWith({ genre: 'transport', seed, side: 'red', difficulty: 'normal', sessionMin: 120, ...more,
    players: { flights: [flight], ...(expected && { expected }) } });
  const { after, result } = play(order, flatland), { lift } = result.summary;
  assert.equal(lift.loads.length, 1);
  const sentence = sentencesOf(after, tables).find(({ id }) => id === after.meta.generator.summary.lift.sentences[0]);
  const { route } = groupById(after, sentence.values.flightId), at = (mark) => Math.round(route.find(({ name }) => name === mark).etaS);
  const { zoneId: DROP, fromZoneId: PICK, unitIds, groupIds } = sentence.made, [pickS, dropS] = [at('PRISE'), at('DÉPOSE')];
  /** What an aircraft does in so many trips, each stop as long as it was reckoned. */
  const trips = (count) => Array.from({ length: count }, (_, i) => i * 2 * (dropS - pickS)).flatMap((later) => [
    onGround(pickS + later, PICK), away(pickS + later + STOP_S), onGround(dropS + later, DROP), away(dropS + later + STOP_S)]);
  const fly = (seats, { events = [] } = {}) => playTold({ store: { state: after } }, { until: lift.byS + 120, events,
    seats: Object.fromEntries(unitIds.map((id, i) => [id, trips(seats[i] ?? 0)]).map(([id, stops]) => [id, [away(0), ...stops]])) });
  const textOf = (name) => sentence.values[name];
  return { load: lift.loads[0], byS: lift.byS, men: sentence.values.troops, groupIds, unitIds, pickS, dropS, fly, textOf };
}

const numbersOf = (log, name) => log.filter(([, what]) => what === name).map(([, , id]) => id).toSorted((a, b) => a - b);
const saidAt = (log, text) => log.filter(([, name, , said]) => name === 'out_text_delay_s' && said === text).map(([at]) => at);

/** Everybody got aboard, everybody got off, it is told once and in time. */
function assertDone(one, log) {
  assert.deepEqual(numbersOf(log, 'deactivate_group'), one.men.toSorted((a, b) => a - b), 'all of them are taken');
  assert.deepEqual(numbersOf(log, 'activate_group'), one.groupIds.toSorted((a, b) => a - b), 'all of them get off');
  const done = saidAt(log, one.textOf('text'));
  assert.ok(done.length === 1 && done[0] < one.byS - 60, `${done} for ${one.byS}`);
  assert.deepEqual([...saidAt(log, one.textOf('late')), ...saidAt(log, one.textOf('failed'))], []);
}

test('two crews take a squad each, at the hours of their route, and it is done before the hour', { skip }, () => {
  const one = lifted({ type: 'Mi-8MT', count: 2 });
  assert.deepEqual([one.load.trips, one.men.length], [1, 2]);
  assertDone(one, one.fly([1, 1]));
});

test('one aircraft alone goes twice, and the hour leaves it the time', { skip }, () => {
  const one = lifted({ type: 'UH-1H', count: 1 });
  assert.deepEqual([one.load.trips, one.men.length], [2, 2]);
  assertDone(one, one.fly([2]));
});

test('with a seat that was known to be empty, the other crew has the time to go back for the last squad', { skip }, () => {
  const one = lifted({ type: 'Mi-8MT', count: 2 }, { expected: 1 });
  assert.deepEqual([one.load.trips, one.load.come, one.men.length], [2, 1, 2]);
  assertDone(one, one.fly([2, 0]));
  assertDone(one, one.fly([0, 2]));
});

test('an aircraft is lost with its men: three squads in four are enough; of two, it is told that it cannot be done', { skip }, () => {
  const lost = (one) => [{ at: one.dropS - 60, dead: [`unit ${one.unitIds[0]}`] }];
  const four = lifted({ type: 'Mi-8MT', count: 4 }, { sessionMin: 150 });
  const log = four.fly([1, 1, 1, 1], { events: lost(four) });
  assert.equal(numbersOf(log, 'activate_group').length, 3);
  assert.equal(saidAt(log, four.textOf('text')).length, 1);
  assert.deepEqual(saidAt(log, four.textOf('late')), [], 'what is done is not too late');
  const two = lifted({ type: 'Mi-8MT', count: 2 }), short = two.fly([1, 1], { events: lost(two) });
  assert.equal(saidAt(short, two.textOf('failed')).length, 1);
  assert.deepEqual([...saidAt(short, two.textOf('text')), ...saidAt(short, two.textOf('late'))], [], 'and nothing else is told');
});

test('when the hour passes before the men are there, it is told once, and nothing is won any more', { skip }, () => {
  const one = lifted({ type: 'Mi-8MT', count: 2 }), log = one.fly([1, 0]);
  assert.equal(numbersOf(log, 'activate_group').length, 1);
  const late = saidAt(log, one.textOf('late'));
  assert.ok(late.length === 1 && Math.abs(late[0] - one.byS) < 5, `${late} for ${one.byS}`);
  assert.deepEqual(saidAt(log, one.textOf('text')), []);
});

// ---- what the AI takes: its men are the same when they get off, and a sentence counts them

/** A mission where the AI takes the men, and how it goes: `arrive`, how many of its groups are put down, at the hour that the AI takes. */
function liftedByAi(flight, more = {}) {
  const order = orderWith({ genre: 'transport', seed: 'byAi', side: 'red', difficulty: 'normal', sessionMin: 120, ...more,
    players: { flights: [{ type: 'Ka-50', count: 2 }, { ...flight, role: 'transport', crew: 'ai' }] } });
  const { after, result } = play(order, flatland), { lift } = result.summary;
  const one = carriages(after, tables).find(({ how }) => how === 'ai');
  const sentence = sentencesOf(after, tables).find(({ id }) => id === after.meta.generator.summary.lift.sentences[0]);
  const men = one.troops.reduce((sum, id) => sum + groupById(after, id).units.length, 0);
  const fly = (arrive) => {
    const [takenS, downS] = [one.hours.fromS, one.hours.toS + stopOfAi('dropOff', men).groundS].map(Math.round);
    const tracks = one.troops.map((id, i) => {
      const { x, y, units, side } = groupById(after, id), away = { x: x + 9000, y };
      const points = [{ t: 0, x, y }, { t: takenS, x, y }, { t: takenS + 1, ...away }, { t: downS, ...away },
        ...(i < arrive ? [{ t: downS + 1, x: one.to.x + 40, y: one.to.y }] : [])];
      return { group: id, side, kind: 'GROUND', units: units.map((unit, n) => ({ id: unit.id, dx: n, dy: 0 })), points };
    });
    return told(inRealLua([playing(after, { until: lift.byS + 120, tracks })])[0]);
  };
  return { after, one, men, lift, sentence, fly, textOf: (name) => sentence.values[name] };
}

test('the squads that the AI puts down are counted at its own hours, and told once, before the hour', { skip }, () => {
  for (const count of [1, 2, 4]) {
    const one = liftedByAi({ type: 'Mi-8MT', count }), log = one.fly(count);
    const done = saidAt(log, one.textOf('text'));
    assert.ok(done.length === 1 && done[0] < one.lift.byS, `${count}: ${done} for ${one.lift.byS}`);
    assert.deepEqual(saidAt(log, one.textOf('late')), []);
  }
});

test('of four squads of the AI, three are enough; with two, it is told at the hour that they are not there', { skip }, () => {
  const one = liftedByAi({ type: 'Mi-8MT', count: 4 });
  assert.equal(saidAt(one.fly(3), one.textOf('text')).length, 1);
  const log = one.fly(2), late = saidAt(log, one.textOf('late'));
  assert.deepEqual(saidAt(log, one.textOf('text')), []);
  assert.ok(late.length === 1 && Math.abs(late[0] - one.lift.byS) < 5, `${late} for ${one.lift.byS}`);
});

test('the route of the AI leaves it the time that DCS was seen to take, man by man', () => {
  for (const count of [1, 2, 4]) {
    const { after, one, men } = liftedByAi({ type: 'Mi-8MT', count }), { route } = groupById(after, one.flightId);
    const drop = route.findIndex(({ name }) => name.startsWith('DÉPOSE'));
    for (const [i, job, place] of [[1, 'pickUp', one.from], [drop, 'dropOff', one.to]]) {
      // its point is a little short of the place, from which it leaves
      const [at, next] = [route[i], route[i + 1]], fliesS = Math.hypot(place.x - next.x, place.y - next.y) / 1000 / next.speedKmh * 3600;
      const { approachS, groundS } = stopOfAi(job, men), leftS = next.etaS - at.etaS - fliesS;
      assert.ok(Math.abs(leftS - approachS - groundS) < 20, `${count} ${job}: ${Math.round(leftS)} s for ${approachS + groundS}`);
    }
  }
});

// ---- two flights of players are one success

/** Both flights, and how it goes: `down`, how many aircraft of each put their men down; the others are lost on the way. */
function liftedByTwo(more = {}) {
  const order = orderWith({ genre: 'transport', seed: 'pair', side: 'red', difficulty: 'normal', sessionMin: 120, ...more,
    players: { flights: [{ type: 'Mi-8MT', count: 2 }, { type: 'Mi-8MT', count: 2 }] } });
  const { after } = play(order, flatland), all = sentencesOf(after, tables), its = all.filter(({ recipe }) => recipe === 'troopsCarried');
  const team = all.find(({ recipe }) => recipe === 'troopsTogether'), { byS } = after.meta.generator.summary;
  const fly = (down, { lateS = 0 } = {}) => {
    const seats = {}, events = [];
    its.forEach(({ values: { flightId }, made: { zoneId, fromZoneId, unitIds } }, f) => {
      const at = (way) => Math.round(groupById(after, flightId).route.find(({ name }) => name.startsWith(way)).etaS);
      unitIds.forEach((unit, i) => {
        const isLost = i >= down[f], lands = i === down[f] - 1 && f === its.length - 1 && lateS ? lateS : at('DÉPOSE');
        const way = [away(0), onGround(at('PRISE'), fromZoneId), away(at('PRISE') + STOP_S)];
        seats[unit] = isLost ? way : [...way, onGround(lands, zoneId)];
        if (isLost) events.push({ at: at('DÉPOSE') - 60, dead: [`unit ${unit}`] });
      });
    });
    return playTold({ store: { state: after } }, { until: byS + 120, events, seats });
  };
  const endsOf = (log) => ['text', 'failed', 'late'].filter((name) => saidAt(log, team.values[name]).length === 1);
  return { its, team, byS, fly, endsOf };
}

test('an aircraft that is lost in one of two flights is no failure: three squads in four are enough, whoever brings them', { skip }, () => {
  const two = liftedByTwo();
  for (const down of [[2, 2], [1, 2], [2, 1]]) {
    const log = two.fly(down);
    assert.deepEqual(two.endsOf(log), ['text'], String(down));
    assert.equal(log.filter(([, name, flag]) => name === 'inc_flag' && flag === 'MG_POINTS').length, 1, 'the points are counted once');
    two.its.forEach(({ values }, f) => assert.equal(saidAt(log, values.text).length, Number(down[f] === 2), 'and each says its own'));
  }
  for (const down of [[1, 1], [0, 2]]) assert.deepEqual(two.endsOf(two.fly(down)), ['failed'], String(down));
});

test('a squad that gets off around the very second of the time limit ends the mission one way or the other, and only one', { skip }, () => {
  const two = liftedByTwo(), { leaveS } = two.its[0].values;
  for (let more = -3; more <= 3; more++) {
    // three are there in time but for the last one
    const ends = two.endsOf(two.fly([1, 2], { lateS: two.byS - leaveS + more }));
    assert.equal(ends.length, 1, `${more} s: ${ends}`);
  }
});
