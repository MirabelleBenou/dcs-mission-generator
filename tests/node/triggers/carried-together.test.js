/** Several groups for one flight, men who are destroyed before they are taken, and where one lands for them. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carriedBy } from '../../../src/core/carriage.js';
import { distance } from '../../../src/core/geo.js';
import { get } from '../../../src/core/lua.js';
import { rulesOf } from '../../../src/core/triggers/lists.js';
import { sentencesOf } from '../../../src/core/triggers/ours.js';
import { groupById, zones } from '../../../src/core/views.js';
import { groundProblem } from '../../../src/core/ground.js';
import { closestLanding } from '../../../src/core/landing.js';
import { standsFor } from '../../../src/core/triggers/arrivals.js';
import { handMadeTerrain, smallStore, tables } from '../core/helpers.js';
import { FIRST, LIFT, SECOND, away, carrying, noLua, onGround, playTold, ref, seat } from './carried-play.js';
import { EXAMPLES, storeWithTriggers, withTroops } from './helpers.js';

const { to: DROP } = EXAMPLES.troopsCarried,
  ELSEWHERE = { x: 36000, y: 15000 };
const placeOf = ({ x, y }) => ({ x, y });

/** The mission with two helicopters of players. */
async function withPilots() {
  const kit = withTroops(await storeWithTriggers([])),
    who = { side: 'blue', country: 'CJTF Blue', type: 'UH-1H', count: 2, player: true, start: 'groundCold' };
  return { ...kit, pilots: kit.does('add_flight', { ...who, name: 'PILOTS', pos: { x: 21000, y: 10300 } }).groupId };
}

/** One gesture after the other: each group is given to the flight by itself, as the screen does. */
async function given(...drops) {
  const kit = await withPilots(),
    made = drops.map((to, i) => kit.does('carry_troops', { groupIds: [[FIRST, SECOND][i]], flightId: kit.pilots, ...(to && { to }) }));
  const sentences = () => sentencesOf(kit.store.state, tables),
    [one] = groupById(kit.store.state, kit.pilots).units.map(({ id }) => id);
  return { ...kit, made, sentences, one };
}
const named = (log, name) => log.filter((entry) => entry[1] === name);
const total = (log, flag) => named(log, 'inc_flag').reduce((sum, [, , name, value]) => sum + (name === flag ? value : 0), 0);

test('two groups given to one flight one after the other are one transport, and one success', { skip: noLua }, async () => {
  const kit = await given(DROP, undefined),
    [sentence, ...others] = kit.sentences(),
    { fromZoneId: PICK, zoneId, groupIds } = sentence.made;
  assert.deepEqual([others.length, sentence.values.troops], [0, [FIRST, SECOND]]);
  assert.deepEqual(kit.made.map(({ sentenceId }) => sentenceId), [1, 1]);
  const trip = (at) => [onGround(at, PICK), away(at + 30), onGround(at + 100, zoneId), away(at + 130)];
  const log = playTold(kit, { until: 600, seats: seat([kit.one, [...trip(10), ...trip(300)]]) });
  assert.deepEqual(named(log, 'set_internal_cargo_unit').map(([at, , , kg]) => [at, kg]), [[30, 800], [125, 0], [320, 800], [415, 0]]);
  assert.deepEqual(log.filter(([, name]) => /activate/.test(name)).map(([at, , id]) => [at, id]), [
    [30, FIRST],
    [125, groupIds[0]],
    [320, SECOND],
    [415, groupIds[1]],
  ]);
  assert.equal(total(log, 'MG_POINTS'), 100);
  assert.equal(log.filter(([, , , text]) => /accomplished/.test(text)).length, 1);
  kit.store.undo();
  assert.deepEqual(kit.sentences()[0].values.troops, [FIRST]);
});

test('a drop-off that is touched beside the first one is the same', async () => {
  const kit = await given(DROP, { x: DROP.x + 60, y: DROP.y - 40 });
  assert.deepEqual(kit.sentences().map(({ values }) => [values.troops, values.to]), [[[FIRST, SECOND], DROP]]);
});

test('two drop-offs: an aircraft takes one group at a time, and weighs what it has aboard', { skip: noLua }, async () => {
  const kit = await given(DROP, ELSEWHERE),
    [first, second] = kit.sentences(),
    PICKS = [first.made.fromZoneId, second.made.fromZoneId];
  const seats = seat([
    kit.one,
    [
      [onGround(10, PICKS), away(60), onGround(200, second.made.zoneId), away(240), onGround(300, first.made.zoneId), away(330)],
      [onGround(400, PICKS), away(460), onGround(600, first.made.zoneId), away(640), onGround(700, second.made.zoneId)],
    ].flat(),
  ]);
  const log = playTold(kit, { until: 800, seats }, { crews: true });
  assert.deepEqual(named(log, 'set_internal_cargo_unit').map(([at, , , kg]) => [at, kg]), [[30, 800], [315, 0], [420, 800], [715, 0]]);
  assert.deepEqual(named(log, 'deactivate_group').map(([at, , id]) => [at, id]), [[30, FIRST], [420, SECOND]]);
  assert.deepEqual(named(log, 'activate_group').map(([at, , id]) => [at, id]), [
    [315, first.made.groupIds[0]],
    [715, second.made.groupIds[0]],
  ]);
  const said = log.map(([, , , text]) => text);
  assert.ok(said.includes('8 men aboard, 800 kg. They will get off at the mark “Drop-off”.'));
  assert.ok(said.includes('8 men aboard, 800 kg. They will get off at the mark “Drop-off 2”.'));
  const ends = ['Drop-off', 'Drop-off 2'].map((mark) => `${mark}: the troops are on the ground.`);
  assert.deepEqual(said.filter((text) => /troops are/.test(text)), ends);
  assert.ok(!said.some((text) => /accomplished/.test(text)));
  assert.deepEqual([second.values.fromMark, second.values.toMark], ['Pick-up 2', 'Drop-off 2']);
});

test('whoever is lost with the men of one sentence can take those of the other once he is back', { skip: noLua }, async () => {
  const kit = await given(DROP, ELSEWHERE),
    [first, second] = kit.sentences(),
    unit = `unit ${kit.one}`;
  const later = [onGround(200, second.made.fromZoneId), away(260), onGround(400, second.made.zoneId)],
    story = [onGround(10, first.made.fromZoneId), away(60), ...later];
  const events = [{ at: 100, dead: [unit] }, { at: 150, back: [unit] }];
  const log = playTold(kit, { until: 500, seats: seat([kit.one, story]), events });
  assert.deepEqual([total(log, 'MG_1_LOST'), total(log, 'MG_2_TAKEN'), total(log, 'MG_2_DELIVERED')], [1, 1, 1]);
  assert.deepEqual(named(log, 'activate_group').map(([, , id]) => id), second.made.groupIds);
});

test('the same place from two pick-ups: two sentences, one mark for the drop-off, and nobody on anybody', async () => {
  const kit = await withPilots();
  kit.does('move_objects', { refs: [ref(SECOND)], byBearingDeg: 180, byDistanceM: 4000 });
  for (const id of [FIRST, SECOND]) kit.does('carry_troops', { groupIds: [id], flightId: kit.pilots, to: DROP });
  const [first, second] = sentencesOf(kit.store.state, tables);
  assert.deepEqual([second.values.to, second.values.toMark, second.values.fromMark], [DROP, first.values.toMark, 'Pick-up 2']);
  const [a, b] = [first, second].map(({ made }) => groupById(kit.store.state, made.groupIds[0]).units);
  assert.ok(Math.min(...a.flatMap((one) => b.map((other) => distance(one, other)))) >= 12);
});

test('a flight of the AI, too, takes others where it goes already; without a place, a flight that takes nobody is refused', async () => {
  const kit = withTroops(await storeWithTriggers([]));
  kit.refuses('carry_troops', { groupIds: [FIRST], flightId: LIFT }, 'MISSING_FIELD');
  kit.does('carry_troops', { groupIds: [FIRST], flightId: LIFT, to: DROP });
  assert.equal(kit.does('carry_troops', { groupIds: [SECOND], flightId: LIFT }).how, 'ai');
  assert.deepEqual(carriedBy(kit.store.state, tables, LIFT).map(({ troops, to }) => [troops, to]), [[[FIRST], DROP], [[SECOND], DROP]]);
});

test('men who are destroyed before anybody took them climb aboard nothing, and the next ones do', { skip: noLua }, async () => {
  const kit = await carrying({ enough: 1, fallen: 'Destroyed.' }),
    { one, PICK, DROP: LEAVE, made } = kit;
  const seats = seat([one, [onGround(200, PICK), away(260), onGround(400, LEAVE), away(440), onGround(500, PICK)]]);
  const log = playTold(kit, { until: 600, seats, events: [{ at: 100, dead: [`group ${FIRST}`] }] });
  assert.deepEqual(log, [
    [100, 'inc_flag', 'MG_1_TAKEN', 1],
    [100, 'inc_flag', 'MG_1_LOST', 1],
    [100, 'out_text_delay_s', 'blue', 'Destroyed.'],
    [100, 'deactivate_group', FIRST],
    [220, 'inc_flag', 'MG_1_TAKEN', 1],
    [220, 'set_internal_cargo_unit', one, 800],
    [220, 'deactivate_group', SECOND],
    [415, 'inc_flag', 'MG_1_DELIVERED', 1],
    [415, 'set_internal_cargo_unit', one, 0],
    [415, 'activate_group', made.groupIds[0]],
    [415, 'out_text_delay_s', 'blue', 'All down.'],
    [415, 'inc_flag', 'MG_POINTS', 100],
  ]);
});

test('the last men are destroyed while an aircraft waits for them: it leaves empty, and the end is told', { skip: noLua }, async () => {
  const kit = await carrying({ fallen: 'Destroyed.', failed: 'Failed.', nobodyLeft: 'Nobody.' }),
    { one, two, PICK } = kit;
  const seats = seat([one, [onGround(10, PICK)]], [two, [onGround(20, PICK)]]),
    events = [{ at: 30, dead: [`group ${FIRST}`, `group ${SECOND}`] }];
  const log = playTold(kit, { until: 100, seats, events });
  assert.equal(named(log, 'set_internal_cargo_unit').length, 0);
  assert.deepEqual(named(log, 'out_text_delay_s').map(([at, , , text]) => [at, text]), [
    [30, 'Destroyed.'],
    [30, 'Destroyed.'],
    [30, 'Nobody.'],
    [30, 'Failed.'],
  ]);
});

test('the mark of the pick-up is on nobody, and goes with the men; a place that somebody chose is kept', async () => {
  const { store, does, now, made } = await carrying();
  const zoneOf = () => zones(store.state).find(({ id }) => id === made.fromZoneId);
  const everybody = () => [FIRST, SECOND, LIFT].flatMap((id) => groupById(store.state, id).units),
    nearestM = () => Math.min(...everybody().map((unit) => distance(unit, zoneOf())));
  assert.ok(nearestM() > 45, `${nearestM()} m`);
  const was = zoneOf();
  does('move_objects', { refs: [ref(FIRST), ref(SECOND)], byBearingDeg: 180, byDistanceM: 3000 });
  assert.ok(Math.abs(zoneOf().x - was.x + 3000) < 1);
  // the flight is put where one lands: the mark goes aside when the sentence is written again
  does('move_objects', { refs: [ref(LIFT)], to: placeOf(zoneOf()) });
  does('set_trigger', { sentenceId: 1, values: { points: 50 } });
  assert.ok(nearestM() > 45, `${nearestM()} m`);
  does('set_trigger', { sentenceId: 1, values: { from: { x: 17000, y: 10000 } } });
  assert.deepEqual([placeOf(zoneOf()), now().made.beside], [{ x: 17000, y: 10000 }, undefined]);
});

test('men whom two sentences take, who come later, or who are no longer on foot are said', async () => {
  const kit = withTroops(await storeWithTriggers([])),
    { does } = kit;
  const add = () => does('add_trigger', { recipe: 'troopsCarried', values: EXAMPLES.troopsCarried }).sentenceId;
  const codes = (id) => does('list_triggers', {}).sentences.find((one) => one.id === id).problems.map(({ code }) => code);
  const first = add();
  assert.deepEqual(codes(first), []);
  const second = add();
  assert.ok([first, second].every((id) => codes(id).includes('CARRIED_TWICE')));
  does('delete_trigger', { sentenceId: second });
  does('set_group', { groupId: FIRST, lateActivation: true });
  assert.deepEqual(codes(first), ['TROOPS_LATER']);
  does('set_group', { groupId: FIRST, lateActivation: false });
  does('set_unit', { unitId: groupById(kit.store.state, FIRST).units[0].id, type: 'M-113' });
  assert.ok(codes(first).includes('NOT_ALL_ON_FOOT'));
  assert.ok(rulesOf(kit.store.state).every((rule) => get(rule, 'predicate')));
});

test('the closest place where an aircraft can land: out of the lake, and only one that will do', () => {
  const ctx = { terrain: handMadeTerrain() },
    lake = { x: -12000, y: 52500 };
  return smallStore(ctx).then(({ store }) => {
    const place = closestLanding(ctx, store.state, lake, () => true);
    assert.ok(place && distance(place, lake) < 1000 && !groundProblem(ctx.terrain, 'static', place, { aircraft: true }));
    const further = closestLanding(ctx, store.state, lake, (one) => one.y > lake.y && distance(one, lake) > distance(place, lake) + 1);
    assert.ok(distance(further, lake) > distance(place, lake));
    let asked = 0;
    assert.equal(closestLanding(ctx, store.state, lake, () => (asked++, false)), null);
    assert.ok(asked <= 12);
  });
});

test('a group that appears says whom it stands for; one that somebody named so does not', async () => {
  const { store, made, does } = await carrying();
  assert.equal(standsFor(groupById(store.state, made.groupIds[0])), 'MEN-1');
  assert.equal(standsFor(groupById(store.state, FIRST)), null);
  const { groupId } = does('add_group', { side: 'red', country: 'USSR', name: 'X-ARR', pos: { x: 0, y: 0 }, units: [{ type: 'T-55' }] });
  assert.equal(standsFor(groupById(store.state, groupId)), null);
});

test('with the weapons that it has by default, a flight is told to leave without them', async () => {
  const { store, does } = withTroops(await storeWithTriggers([]));
  const who = { side: 'blue', country: 'CJTF Blue', type: 'UH-1H', count: 1, player: true, start: 'groundCold' };
  const { groupId } = does('add_flight', { ...who, pos: { x: 21000, y: 10300 } });
  const { sentenceId } = does('carry_troops', { groupIds: [FIRST], flightId: groupId, to: DROP });
  const heavy = () => does('list_triggers', {}).sentences.find(({ id }) => id === sentenceId).problems
    .find(({ code }) => code === 'TOO_HEAVY_WITH_MEN');
  const { weaponsKg, barePct, fuelPct } = heavy().params;
  assert.ok(weaponsKg > 400 && barePct >= 90 && fuelPct === undefined, JSON.stringify(heavy().params));
  does('set_payload', { groupId, pylons: {}, fuelShare: barePct / 100 });
  assert.equal(heavy(), undefined);
  does('set_trigger', { sentenceId, values: { manKg: 200 } });
  const { most } = heavy().params;
  assert.ok(most >= 5 && most < 8, `${most} men`);
  assert.ok(store.state);
});
