/** « Carry troops », played second by second in a real Lua, and what becomes of it when the mission changes around it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { get, list } from '../../../src/core/lua.js';
import { rulesOf } from '../../../src/core/triggers/lists.js';
import { nextSentenceId, sentencesOf, writeSentence } from '../../../src/core/triggers/ours.js';
import { completeValues } from '../../../src/core/triggers/recipes.js';
import { groupById, groups, zones } from '../../../src/core/views.js';
import { handMadeTerrain, smallStore, tables } from '../core/helpers.js';
import { CRATE, FIRST, LIFT, MG, SECOND, away, carrying, noLua, onGround, playTold, ref, seat } from './carried-play.js';
import { EXAMPLES, inRealLua, playing, reopened, storeWithTriggers, withTroops } from './helpers.js';

test('two aircraft, two groups: each takes the next one, and both get off where they should', { skip: noLua }, async () => {
  const kit = await carrying(),
    { one, two, PICK, DROP, made } = kit;
  const seats = seat([one, [onGround(5, PICK), away(40), onGround(100, DROP)]], [two, [onGround(20, PICK), away(60), onGround(120, DROP)]]);
  assert.deepEqual(playTold(kit, { until: 200, seats }), [
    [25, 'inc_flag', `${MG}_TAKEN`, 1],
    [25, 'set_internal_cargo_unit', one, 800],
    [25, 'deactivate_group', FIRST],
    [40, 'inc_flag', `${MG}_TAKEN`, 1],
    [40, 'set_internal_cargo_unit', two, 800],
    [40, 'deactivate_group', SECOND],
    [115, 'inc_flag', `${MG}_DELIVERED`, 1],
    [115, 'set_internal_cargo_unit', one, 0],
    [115, 'activate_group', made.groupIds[0]],
    [135, 'inc_flag', `${MG}_DELIVERED`, 1],
    [135, 'set_internal_cargo_unit', two, 0],
    [135, 'activate_group', made.groupIds[1]],
    [135, 'out_text_delay_s', 'blue', 'All down.'],
    [135, 'inc_flag', 'MG_POINTS', 100],
  ]);
});

test('an empty seat stops nothing: the other aircraft goes twice', { skip: noLua }, async () => {
  const kit = await carrying(),
    { one, PICK, DROP, made } = kit;
  const [first, second] = [0, 200].map((later) => [onGround(5 + later, PICK), away(40 + later), onGround(100 + later, DROP)]),
    seats = seat([one, [...first, away(130), ...second]]);
  const log = playTold(kit, { until: 400, seats });
  assert.deepEqual(
    log.filter(([, name]) => /activate/.test(name)),
    [
      [25, 'deactivate_group', FIRST],
      [115, 'activate_group', made.groupIds[0]],
      [225, 'deactivate_group', SECOND],
      [315, 'activate_group', made.groupIds[1]],
    ],
  );
  assert.ok(log.some(([at, name, , text]) => at === 315 && name === 'out_text_delay_s' && text === 'All down.'));
});

test('who leaves too soon takes nobody, and waits again when he comes back', { skip: noLua }, async () => {
  const kit = await carrying({ troops: [FIRST], boarding: 'Wait {s} s.', aboard: '{men} men, {kg} kg.' }),
    { one, PICK } = kit;
  const seats = seat([one, [onGround(5, PICK), away(15), onGround(300, PICK)]]);
  const log = playTold(kit, { until: 400, seats }, { crews: true });
  assert.deepEqual(log, [
    [5, 'out_text_delay_u', one, 'Wait 20 s.'],
    [300, 'out_text_delay_u', one, 'Wait 20 s.'],
    [320, 'inc_flag', `${MG}_TAKEN`, 1],
    [320, 'set_internal_cargo_unit', one, 800],
    [320, 'out_text_delay_u', one, '8 men, 800 kg.'],
    [320, 'deactivate_group', FIRST],
  ]);
});

test('an aircraft that is parked at the pick-up as the mission starts takes its men too', { skip: noLua }, async () => {
  const kit = await carrying({ troops: [FIRST] }),
    { one, PICK } = kit;
  const log = playTold(kit, { until: 60, seats: seat([one, [onGround(0, PICK)]]) });
  assert.deepEqual(log, [
    [22, 'inc_flag', `${MG}_TAKEN`, 1],
    [22, 'set_internal_cargo_unit', one, 800],
    [22, 'deactivate_group', FIRST],
  ]);
});

test('an aircraft is lost with its men; the one that comes back in its seat carries no ghost', { skip: noLua }, async () => {
  const kit = await carrying({ enough: 1, lost: 'Lost.', failed: 'Failed.' }),
    { one, two, PICK, DROP, made } = kit;
  const seats = seat(
    [one, [onGround(5, PICK), away(40), onGround(200, DROP), away(260), onGround(300, PICK), away(330), onGround(400, DROP)]],
    [two, [away(0)]],
  );
  const events = [
    { at: 60, dead: [`unit ${one}`] },
    { at: 150, back: [`unit ${one}`] },
  ];
  const log = playTold(kit, { until: 500, seats, events });
  assert.deepEqual(log, [
    [25, 'inc_flag', `${MG}_TAKEN`, 1],
    [25, 'set_internal_cargo_unit', one, 800],
    [25, 'deactivate_group', FIRST],
    [60, 'inc_flag', `${MG}_LOST`, 1],
    [60, 'out_text_delay_s', 'blue', 'Lost.'],
    [320, 'inc_flag', `${MG}_TAKEN`, 1],
    [320, 'set_internal_cargo_unit', one, 800],
    [320, 'deactivate_group', SECOND],
    [415, 'inc_flag', `${MG}_DELIVERED`, 1],
    [415, 'set_internal_cargo_unit', one, 0],
    [415, 'activate_group', made.groupIds[0]],
    [415, 'out_text_delay_s', 'blue', 'All down.'],
    [415, 'inc_flag', 'MG_POINTS', 100],
  ]);
});

test('when too many men are lost to succeed, it is said once', { skip: noLua }, async () => {
  const kit = await carrying({ failed: 'Failed.' }),
    { one, two, PICK } = kit;
  const seats = seat([one, [onGround(5, PICK), away(40)]], [two, [onGround(5, PICK), away(40)]]);
  const events = [
    { at: 60, dead: [`unit ${one}`] },
    { at: 80, dead: [`unit ${two}`] },
  ];
  const failed = playTold(kit, { until: 200, seats, events }).filter(([, , , text]) => text === 'Failed.');
  assert.deepEqual(failed, [[60, 'out_text_delay_s', 'blue', 'Failed.']]);
});

test('two aircraft in the same second for the last group: one leaves with it, the other with nobody', { skip: noLua }, async () => {
  const kit = await carrying({ troops: [FIRST], nobodyLeft: 'Nobody.' }),
    { one, two, PICK, DROP, made } = kit;
  const seats = seat([one, [onGround(5, PICK), away(40), onGround(100, DROP)]], [two, [onGround(5, PICK), away(40), onGround(100, DROP)]]);
  assert.deepEqual(playTold(kit, { until: 200, seats }), [
    [25, 'inc_flag', `${MG}_TAKEN`, 1],
    [25, 'set_internal_cargo_unit', one, 800],
    [25, 'deactivate_group', FIRST],
    [25, 'out_text_delay_s', 'blue', 'Nobody.'],
    [115, 'inc_flag', `${MG}_DELIVERED`, 1],
    [115, 'set_internal_cargo_unit', one, 0],
    [115, 'activate_group', made.groupIds[0]],
    [115, 'out_text_delay_s', 'blue', 'All down.'],
    [115, 'inc_flag', 'MG_POINTS', 100],
  ]);
});

test('a load is delivered when DCS says so, and its place is on the map of the crews', { skip: noLua }, async () => {
  const { store, does } = withTroops(await storeWithTriggers([]));
  does('add_trigger', { recipe: 'loadDelivered', values: { ...EXAMPLES.loadDelivered, toMark: 'Here' } });
  const unitId = groupById(store.state, CRATE).units[0].id;
  const [log] = inRealLua([playing(store.state, { events: [{ at: 6, landed: [String(unitId)] }] })]);
  assert.deepEqual(
    log.map(([at, name, , text]) => [at, name, text]),
    [
      [2, 'a_mark_to_coalition', 'Here'],
      [6, 'a_out_text_delay_s', 'Delivered.'],
      [6, 'a_inc_flag', 100],
    ],
  );
});

// ---------------------------------------------------------------- what it owns

test('it counts five triggers for an aircraft, three for a group, and the ends; its groups wait, away from the aircraft', async () => {
  const { store, made, does, sentenceId } = await carrying({ fromMark: 'Pick-up', failed: 'Failed.' }),
    { to } = EXAMPLES.troopsCarried;
  assert.equal(rulesOf(store.state).length, 1 + 5 * 2 + 3 * 2 + 2);
  const arrivals = made.groupIds.map((id) => groupById(store.state, id));
  for (const group of arrivals) {
    assert.ok(group.lateActivation && group.units.length === 8 && group.side === 'blue');
    assert.ok(group.units.every((unit) => distance(unit, to) >= 59 && distance(unit, to) < 150));
  }
  const gap = Math.min(...arrivals[0].units.flatMap((a) => arrivals[1].units.map((b) => distance(a, b))));
  assert.ok(gap >= 12, `${gap} m between the two`);
  const view = does('list_triggers', {}).sentences[0];
  assert.deepEqual([view.groupIds, view.zoneId, view.fromZoneId], [made.groupIds, made.zoneId, made.fromZoneId]);
  const again = (await reopened(store.state)).run('list_triggers', {}).sentences[0];
  assert.deepEqual([again.id, again.values], [sentenceId, view.values]);
  const count = [groups, zones].map((all) => all(store.state).length);
  does('delete_trigger', { sentenceId });
  assert.deepEqual(
    [groups, zones].map((all) => all(store.state).length),
    count.map((n) => n - 2),
  );
});

test('the men who join a group get off too, an aircraft that joins the flight takes its share, and one undo puts all back', async () => {
  const { store, does, now, made } = await carrying();
  const before = store.state;
  does('add_unit', { groupId: FIRST, type: 'Soldier M249' });
  const typesOf = (id) => groupById(store.state, id).units.map(({ type }) => type);
  assert.deepEqual(typesOf(made.groupIds[0]), typesOf(FIRST));
  assert.equal(now().made.men, 9);
  assert.ok(now().made.groupIds.every((id, j) => id === made.groupIds[j]));
  store.undo();
  assert.equal(store.state, before);
  const count = rulesOf(store.state).length;
  does('add_unit', { groupId: LIFT });
  assert.equal(now().made.unitIds.length, 3);
  assert.equal(rulesOf(store.state).length, count + 5);
  assert.deepEqual(does('list_triggers', {}).fromFile, []);
});

test('the drop-off goes where its zone is dragged, its groups too; the pick-up goes with the men, until somebody takes it', async () => {
  const { store, does, now, made } = await carrying();
  const placeOf = (id) => groupById(store.state, id),
    zoneOf = (id) => zones(store.state).find((zone) => zone.id === id);
  const [was, drop] = [placeOf(made.groupIds[0]), zoneOf(made.zoneId)];
  does('move_objects', { refs: [{ kind: 'zone', id: made.zoneId }], byBearingDeg: 90, byDistanceM: 2000 });
  assert.ok(Math.abs(now().values.to.y - drop.y - 2000) < 1);
  assert.ok(Math.abs(placeOf(made.groupIds[0]).y - was.y - 2000) < 1);
  // a group that somebody puts elsewhere stays there
  does('move_objects', { refs: [ref(made.groupIds[1])], byBearingDeg: 0, byDistanceM: 40 });
  const own = placeOf(made.groupIds[1]);
  does('set_trigger', { sentenceId: 1, values: { points: 50 } });
  assert.equal(placeOf(made.groupIds[1]).x, own.x);

  const pick = zoneOf(made.fromZoneId);
  does('move_objects', { refs: [ref(FIRST), ref(SECOND)], byBearingDeg: 180, byDistanceM: 3000 });
  assert.ok(Math.abs(zoneOf(made.fromZoneId).x - pick.x + 3000) < 1);
  assert.equal(now().values.from, undefined);
  does('move_objects', { refs: [{ kind: 'zone', id: made.fromZoneId }], byBearingDeg: 90, byDistanceM: 200 });
  const taken = zoneOf(made.fromZoneId);
  assert.ok(Math.abs(now().values.from.y - taken.y) < 1);
  does('move_objects', { refs: [ref(FIRST)], byBearingDeg: 90, byDistanceM: 100 });
  assert.equal(zoneOf(made.fromZoneId).y, taken.y);
  assert.ok(!does('list_triggers', {}).sentences[0].problems.some(({ code }) => code === 'ZONE_APART'));
});

test('the men change sides: those who get off are theirs; a group that goes is carried no more', async () => {
  const { store, does, now, made } = await carrying();
  does('change_side', { groupId: FIRST, country: 'CJTF Red' });
  assert.equal(groupById(store.state, made.groupIds[0]).side, 'red');
  const codes = () => does('list_triggers', {}).sentences[0].problems.map(({ code }) => code);
  assert.ok(codes().includes('TROOPS_OF_OTHER_SIDE'));
  does('delete_objects', { refs: [ref(FIRST)], evenIfReferenced: true });
  assert.deepEqual(now().values.troops, [SECOND]);
  assert.deepEqual([groupById(store.state, made.groupIds[0]), now().made.groupIds], [undefined, [made.groupIds[1]]]);
  assert.deepEqual(codes(), []);
  does('delete_objects', { refs: [ref(SECOND)], evenIfReferenced: true });
  assert.deepEqual(codes(), ['REFERENCE_GONE']);
  does('delete_trigger', { sentenceId: 1 });
  assert.equal(rulesOf(store.state).length, 0);
});

test('a group of its own that somebody takes away comes back, and a copy of it waits for nobody', async () => {
  const { store, does, made } = await carrying();
  does('delete_objects', { refs: [ref(made.groupIds[0])], evenIfReferenced: true });
  const [sentence] = sentencesOf(store.state, tables);
  assert.ok(sentence.made.groupIds.every((id) => groupById(store.state, id)?.lateActivation));
  const before = groups(store.state).length;
  does('duplicate_objects', { refs: [ref(sentence.made.groupIds[1])], to: { x: 31000, y: 21000 } });
  const copy = groups(store.state).at(-1);
  assert.deepEqual([groups(store.state).length, copy.lateActivation], [before + 1, false]);
});

test('what does not go well is said: zones that touch, men far away, squads of two sizes, a flight in the pick-up', async () => {
  const kit = withTroops(await storeWithTriggers([])),
    { does } = kit;
  const problems = (values) => {
    const { sentenceId, warnings } = does('add_trigger', { recipe: 'troopsCarried', values: { ...EXAMPLES.troopsCarried, ...values } });
    does('delete_trigger', { sentenceId });
    return warnings;
  };
  const codes = (values) => problems(values).map(({ code }) => code);
  assert.deepEqual(codes({}), []);
  assert.deepEqual(codes({ to: { x: 20250, y: 10000 } }), ['ZONES_TOUCH']);
  assert.deepEqual(codes({ from: { x: 20000, y: 12000 } }), ['TROOPS_FAR']);
  assert.deepEqual(problems({ manKg: 130 }), [
    { code: 'TOO_HEAVY_WITH_MEN', params: { type: 'UH-1H', overKg: 118, weaponsKg: 0, fuelPct: 61 }, refs: [ref(LIFT)] },
  ]);
  does('add_unit', { groupId: FIRST, type: 'Soldier M4' });
  assert.ok(codes({}).includes('SQUADS_DIFFER'));
  does('add_task', { groupId: SECOND, index: 0, task: 'waitForTransport' });
  assert.ok(codes({}).includes('WAITS_FOR_AI'));
  does('move_objects', { refs: [ref(LIFT)], byBearingDeg: 180, byDistanceM: 920 });
  assert.ok(codes({}).includes('PARKED_IN_PICKUP'));
});

/** The mission with a sentence that the page no longer writes, as one of its older files holds it. */
function asWritten({ store }, recipe, name, values) {
  const ctx = { state: store.state, terrain: null, tables },
    draft = { id: nextSentenceId(store.state, tables), recipe, name, values: completeValues(ctx, recipe, values) };
  store.replace(writeSentence(ctx, store.state, draft).state, 'opened');
  return draft.id;
}

test('no sentence waits for the end of men who climb aboard, whichever of the two comes first', async () => {
  const kit = await carrying(),
    { does, refuses } = kit,
    lost = { target: ref(FIRST), text: 'Lost.', side: 'red' };
  const wrong = refuses('add_trigger', { recipe: 'groupDestroyed', values: lost }, 'CARRIED_COUNTS_AS_DEAD');
  assert.deepEqual([wrong.why, wrong.id, wrong.group], ['carried', FIRST, 'MEN-1']);
  refuses('add_trigger', { recipe: 'endMission', values: lost }, 'CARRIED_COUNTS_AS_DEAD');
  refuses('add_trigger', { recipe: 'reactToLosses', values: { groupId: FIRST, spawnId: 5 } }, 'CARRIED_COUNTS_AS_DEAD');
  // the group that appears at the drop-off may be waited for
  const { sentenceId } = does('add_trigger', { recipe: 'groupDestroyed', values: { ...lost, target: ref(kit.made.groupIds[0]) } });
  does('delete_trigger', { sentenceId });
  does('delete_trigger', { sentenceId: kit.sentenceId });
  does('add_trigger', { recipe: 'groupDestroyed', name: 'End of MEN-1', values: lost });
  const late = refuses('add_trigger', { recipe: 'troopsCarried', values: EXAMPLES.troopsCarried }, 'CARRIED_COUNTS_AS_DEAD');
  assert.deepEqual([late.why, late.group, late.sentence], ['watched', 'MEN-1', 'End of MEN-1']);
  // the orders of the AI are another thing: DCS does not count as destroyed those that it has aboard
  does('carry_troops', { groupIds: [FIRST], flightId: LIFT, to: { x: 30000, y: 20000 } });
});

test('a mission that already says so keeps it, is warned of it, and can be changed in all the rest', async () => {
  const kit = await carrying(),
    { does, refuses } = kit;
  const id = asWritten(kit, 'groupDestroyed', 'Old', { target: ref(FIRST), text: 'Lost.', side: 'red' });
  const problems = () => does('list_triggers', {}).sentences.find((one) => one.id === id).problems.map(({ code }) => code);
  assert.deepEqual(problems(), ['CARRIED_COUNTS_AS_DEAD']);
  does('set_trigger', { sentenceId: id, values: { points: 20 } });
  does('set_trigger', { sentenceId: kit.sentenceId, values: { points: 30 } });
  refuses('set_trigger', { sentenceId: id, values: { target: ref(SECOND) } }, 'CARRIED_COUNTS_AS_DEAD');
  assert.deepEqual(problems(), ['CARRIED_COUNTS_AS_DEAD']);
});

test('a crate that stands where it is to be delivered is refused, and said of a mission that has one', async () => {
  const kit = withTroops(await storeWithTriggers([])),
    { does, refuses, store } = kit,
    { x, y } = groupById(store.state, CRATE);
  const there = { ...EXAMPLES.loadDelivered, to: { x, y: y + 60 } };
  assert.equal(Math.round(refuses('add_trigger', { recipe: 'loadDelivered', values: there }, 'LOAD_ALREADY_THERE').distanceM), 60);
  does('add_trigger', { recipe: 'loadDelivered', values: { ...there, distanceM: 50 } });
  const id = asWritten(kit, 'loadDelivered', 'Old', there);
  const problems = () => does('list_triggers', {}).sentences.find((one) => one.id === id).problems.map(({ code }) => code);
  assert.deepEqual(problems(), ['LOAD_ALREADY_THERE']);
  does('set_trigger', { sentenceId: id, values: { text: 'Done.' } });
  does('set_trigger', { sentenceId: id, values: { to: EXAMPLES.loadDelivered.to } });
  assert.deepEqual(problems(), []);
  refuses('set_trigger', { sentenceId: id, values: { to: there.to } }, 'LOAD_ALREADY_THERE');
});

test('landing on a ship that goes somewhere is said never to be seen, on one that stays it is not', async () => {
  const { does } = await storeWithTriggers([]);
  const at = { x: 60000, y: -60000 },
    ship = { side: 'blue', country: 'CJTF Blue', units: [{ type: 'PERRY' }] };
  const [still, away] = [0, 9000].map((y) => does('add_ships', { ...ship, name: `SHIP ${y}`, pos: { ...at, y: at.y + y } }).groupId);
  does('add_waypoint', { groupId: away, point: { pos: { x: 80000, y: -60000 } } });
  const codes = (id) => does('add_trigger', { recipe: 'flightLanded', values: { ...EXAMPLES.flightLanded, around: ref(id) } })
    .warnings.map(({ code }) => code);
  assert.deepEqual([codes(still), codes(away)].map((all) => all.includes('SHIP_UNDER_WAY')), [false, true]);
});

test('the men get off on dry land only: the lake is refused, its shore makes them stand on the other side', async () => {
  const kit = withTroops(await smallStore({ terrain: handMadeTerrain() }));
  kit.refuses('add_trigger', { recipe: 'troopsCarried', values: { ...EXAMPLES.troopsCarried, to: { x: -12000, y: 52500 } } }, 'BAD_GROUND');
  const { store, made } = await carrying({ to: { x: -12000, y: 53070 } }, kit);
  const places = made.groupIds.flatMap((id) => groupById(store.state, id).units);
  assert.ok(places.every(({ y }) => y > 53000));
});

test('a pick-up that is dragged into the lake is said, and goes back to the men when the sentence is written again', async () => {
  const kit = await carrying({}, withTroops(await smallStore({ terrain: handMadeTerrain() }))),
    { does, refuses, made, sentenceId, store } = kit,
    lake = { x: -12000, y: 52500 };
  refuses('set_trigger', { sentenceId, values: { from: lake } }, 'BAD_GROUND');
  does('move_objects', { refs: [{ kind: 'zone', id: made.fromZoneId }], to: lake });
  const problems = () => does('list_triggers', {}).sentences[0].problems.map(({ code }) => code);
  assert.deepEqual(problems(), ['ZONE_APART']);
  does('set_trigger', { sentenceId });
  assert.deepEqual(problems(), []);
  assert.ok(distance(zones(store.state).find(({ id }) => id === made.fromZoneId), groupById(store.state, FIRST)) < 300);
});

test('a broken note of this sentence is no sentence', async () => {
  const { store } = await carrying(),
    notes = store.state.files.find(({ name }) => name === 'mission_generator_triggers.json');
  const [note] = JSON.parse(new TextDecoder().decode(notes.packed));
  assert.ok(note.made.groupIds.length === 2);
  const without = { ...note, made: { ...note.made, groupIds: [note.made.groupIds[0]] } },
    packed = new TextEncoder().encode(JSON.stringify([without]));
  const state = { ...store.state, files: store.state.files.map((file) => (file === notes ? { ...file, packed } : file)) };
  assert.deepEqual(sentencesOf(state, tables), []);
  assert.ok(list(get(state.docs.mission.root, 'trigrules')).length);
});

test('a crate that stands where it is to be delivered does not take the place of another one in a sentence', async () => {
  const kit = withTroops(await storeWithTriggers([])),
    { does, refuses, store } = kit,
    { x, y, units: [{ type }] } = groupById(store.state, CRATE);
  const { groupId: other } = does('add_static', { side: 'blue', country: 'CJTF Blue', type, pos: { x, y: y + 30 }, massKg: 500 });
  const id = asWritten(kit, 'loadDelivered', 'Old', { ...EXAMPLES.loadDelivered, to: { x, y: y + 60 } });
  refuses('set_trigger', { sentenceId: id, values: { loadId: other } }, 'LOAD_ALREADY_THERE');
});
