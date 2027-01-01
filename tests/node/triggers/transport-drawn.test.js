/** Missions of transport as they are drawn, flown in a real Lua at the hours of their own route: whoever comes, nobody is forgotten. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sentencesOf } from '../../../src/core/triggers/ours.js';
import { groupById } from '../../../src/core/views.js';
import { flatland } from '../engine/flatland.js';
import { orderWith, play } from '../engine/mission_kit.js';
import { tables } from '../core/helpers.js';
import { away, noLua, onGround, playTold } from './carried-play.js';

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
