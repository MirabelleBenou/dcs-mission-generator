import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { groupById, zones } from '../../../src/core/views.js';
import { scriptProblems, sentenceProblems, sentencesNaming } from '../../../src/core/triggers/check.js';
import { smallStore, tables } from '../core/helpers.js';
import { CONVOY, EXAMPLES, HAWK, RESERVE, TARGET, storeWithTriggers, withTroops } from './helpers.js';

const group = (id) => ({ kind: 'group', id });
const codesOf = (problems) => problems.map(({ params }) => params.code);

test('a mission without sentences and without scripts has nothing to look at', async () => {
  const { store } = await storeWithTriggers();
  assert.deepEqual([sentenceProblems({ state: store.state, tables }), scriptProblems({ state: store.state, tables })], [[], []]);
});

test('a group that goes away while a trigger names it is said, and nothing is put right in silence', async () => {
  const { store, does } = await storeWithTriggers();
  const { sentenceId } = does('add_trigger', { recipe: 'playerNear', values: { ...EXAMPLES.playerNear, spawnId: RESERVE } });
  assert.deepEqual(sentenceProblems({ state: store.state, tables }), []);
  const written = () => does('get_object', { ref: { kind: 'trigger', id: 3 } }).object.raw,
    before = written();
  assert.deepEqual(
    sentencesNaming(store.state, tables, [group(TARGET)]).map(({ by, field, breaks }) => [by.id, field, breaks]),
    [[3, 'around', false]],
  );
  does('delete_objects', { refs: [group(TARGET), group(RESERVE)], evenIfReferenced: true });
  assert.deepEqual(written(), before);
  const [sentence] = does('list_triggers', {}).sentences;
  assert.deepEqual(
    sentence.problems.map(({ code, params }) => [code, params.field]),
    [
      ['REFERENCE_GONE', 'around'],
      ['REFERENCE_GONE', 'spawnId'],
    ],
  );
  // what the file names is said by the checks of the core; ours adds what only the sentence knows
  const gone = check(store.state, { terrain: null, tables }).find(({ code }) => code === 'NAMED_BUT_GONE');
  assert.deepEqual(
    gone.params.found.filter(({ by }) => by.kind === 'trigger').map(({ by, id }) => [by.id, id]),
    [
      [1, TARGET],
      [1, RESERVE],
      [3, RESERVE],
    ],
  );
  const problem = { params: { sentenceId, code: 'REFERENCE_GONE', field: 'around' }, refs: [group(TARGET)] };
  assert.deepEqual(sentenceProblems({ state: store.state, tables }), [problem]);
});

test('a zone that its group has left is said, and writing the sentence again puts it back', async () => {
  const { store, does } = await storeWithTriggers();
  const { sentenceId } = does('add_trigger', { recipe: 'flightLanded', values: EXAMPLES.flightLanded });
  const codes = () => codesOf(sentenceProblems({ state: store.state, tables }));
  does('move_objects', { refs: [group(HAWK)], byBearingDeg: 0, byDistanceM: 5000 });
  assert.deepEqual(codes(), ['ZONE_APART']);
  does('delete_objects', { refs: [{ kind: 'unit', id: 112 }], evenIfReferenced: true });
  assert.deepEqual(codes(), ['FLIGHT_CHANGED', 'ZONE_APART']);
  does('set_trigger', { sentenceId });
  assert.deepEqual(codes(), []);
  assert.equal(zones(store.state).at(-1).x, 35000);
});

test('a zone that somebody moved stays there when a word changes, and goes with the place when that one changes', async () => {
  const { store, does } = await smallStore();
  const { sentenceId } = does('add_trigger', { recipe: 'playerNear', values: EXAMPLES.playerNear });
  const zone = () => zones(store.state).at(-1),
    before = zone();
  does('move_objects', { refs: [{ kind: 'zone', id: before.id }], byBearingDeg: 90, byDistanceM: 2000 });
  does('set_trigger', { sentenceId, values: { distanceM: 3000 } });
  assert.deepEqual([zone().x, zone().y, zone().radiusM], [before.x, before.y + 2000, 3000]);
  does('set_trigger', { sentenceId, values: { around: group(HAWK) } });
  assert.notEqual(zone().x, before.x);
  does('set_trigger', { sentenceId, values: { around: EXAMPLES.playerNear.around } });
  assert.deepEqual([zone().x, zone().y], [before.x, before.y]);
});

test('a zone goes with a group that has a way to go, and holds still when the group is gone', async () => {
  const { store, does } = await smallStore();
  const zone = () => zones(store.state).at(-1),
    problems = () => does('list_triggers', {}).sentences[0].problems.map(({ code }) => code);
  const { sentenceId } = does('add_trigger', { recipe: 'playerNear', values: { ...EXAMPLES.playerNear, spawnId: RESERVE } });
  const { x, y, units } = groupById(store.state, TARGET);
  assert.deepEqual([zone().linkedTo, zone().x, zone().y], [null, x, y]);
  does('add_waypoint', { groupId: TARGET, point: { pos: { x: x + 5000, y } } });
  assert.deepEqual(problems(), ['ZONE_STAYS_BEHIND']);
  does('set_trigger', { sentenceId });
  assert.deepEqual([problems(), zone().linkedTo, zone().x, zone().y], [[], units[0].id, x, y]);
  // it goes along when the group is moved, and with the next unit when the first one is taken away, without a question
  does('move_objects', { refs: [group(TARGET)], byBearingDeg: 90, byDistanceM: 1000 });
  assert.deepEqual([problems(), Math.round(zone().y - y)], [[], 1000]);
  does('delete_objects', { refs: [{ kind: 'unit', id: units[0].id }] });
  const [next] = groupById(store.state, TARGET).units;
  assert.deepEqual([problems(), zone().linkedTo, zone().x, zone().y], [[], next.id, next.x, next.y]);
  const { broken } = does('delete_objects', { refs: [group(TARGET)], evenIfReferenced: true });
  assert.ok(!broken.some(({ field }) => field === 'linkUnit'));
  assert.deepEqual([problems(), zone().linkedTo, zone().x, zone().y], [['REFERENCE_GONE'], null, next.x, next.y]);
});

test('about a group that comes later and then rolls away, the zone cannot follow: it is said', async () => {
  const { store, does } = await smallStore();
  const { x, y } = groupById(store.state, RESERVE);
  does('add_waypoint', { groupId: RESERVE, point: { pos: { x: x + 5000, y } } });
  does('add_trigger', { recipe: 'playerNear', values: { around: group(RESERVE), spawnId: CONVOY, side: 'blue' } });
  assert.equal(zones(store.state).at(-1).linkedTo, null);
  assert.deepEqual(codesOf(sentenceProblems({ state: store.state, tables })), ['ROLLS_LATER']);
});

test('a group that no longer waits for the sentence that calls it is said, and waits again', async () => {
  const { store, does } = await smallStore();
  does('add_trigger', { recipe: 'reinforceAtTime', values: { ...EXAMPLES.reinforceAtTime, side: 'blue' } });
  const problems = () => does('list_triggers', {}).sentences[0].problems;
  assert.deepEqual(problems(), []);
  does('set_group', { groupId: CONVOY, lateActivation: false });
  assert.deepEqual(problems(), [{ code: 'THERE_AT_ONCE', params: {}, refs: [group(CONVOY)] }]);
  assert.deepEqual(codesOf(sentenceProblems({ state: store.state, tables })), ['THERE_AT_ONCE']);
  does('set_group', { groupId: CONVOY, lateActivation: true });
  assert.deepEqual(problems(), []);
});

test('a sentence that speaks to the enemy of its flight, or is about a friend, says which side it should have', async () => {
  const { does } = await smallStore();
  const sides = (recipe, side) => {
    const { sentenceId, warnings } = does('add_trigger', { recipe, values: { ...EXAMPLES[recipe], side } });
    does('delete_trigger', { sentenceId });
    return warnings.filter(({ params }) => params.side).map(({ code, params }) => [code, params.side]);
  };
  assert.deepEqual(sides('flightLanded', 'red'), [['FLIGHT_OF_OTHER_SIDE', 'blue']]);
  assert.deepEqual(sides('flightLanded', 'blue'), []);
  for (const recipe of ['ambush', 'threatSwitchedOff', 'endMission']) {
    assert.deepEqual(sides(recipe, 'red'), [['OWN_SIDE', 'blue']], recipe);
    assert.deepEqual(sides(recipe, 'blue'), [], recipe);
  }
  // a friend can be brought in, and somebody can be told that he lost one
  for (const recipe of ['reinforceAtTime', 'groupDestroyed']) assert.deepEqual(sides(recipe, 'red'), [], recipe);
});

test('a text that is read from the start does not name what the players must not know; one that comes later may', async () => {
  const { store, does } = await smallStore();
  const untold = { side: 'blue', names: ['SA-6'] };
  const said = (recipe, values) => {
    const { sentenceId } = does('add_trigger', { recipe, values: { ...EXAMPLES[recipe], side: 'blue', ...values } });
    const found = does('list_triggers', { untold }).sentences[0].problems.map(({ code, params }) => [code, params.field, params.name]);
    assert.deepEqual(does('list_triggers', {}).sentences[0].problems, []);
    const seen = check(store.state, { terrain: null, tables, untold }).find(({ code }) => code === 'TRIGGER_TO_SEE');
    assert.equal(seen.ok, found.length === 0);
    does('delete_trigger', { sentenceId });
    return found;
  };
  assert.deepEqual(said('threatSwitchedOff', { menuText: 'Cut the sa-6' }), [['NAME_TOLD', 'menuText', 'SA-6']]);
  assert.deepEqual(said('radioCommand', { menuText: 'Smoke on SA-6' }), [['NAME_TOLD', 'menuText', 'SA-6']]);
  assert.deepEqual(said('messageAtStart', { text: 'Beware of the SA-6.' }), [['NAME_TOLD', 'text', 'SA-6']]);
  assert.deepEqual(said('threatSwitchedOff', { menuText: 'Cut the SA-60' }), []);
  assert.deepEqual(said('groupDestroyed', { text: 'The SA-6 is silent.' }), []);
  assert.deepEqual(said('messageAtStart', { text: 'Beware of the SA-6.', side: 'red' }), []);
});

test('a script that needs what a server keeps closed is said as long as it is there', async () => {
  const { store, does } = await storeWithTriggers();
  does('add_file', { name: 'a.lua', text: 'os.exit()' });
  assert.deepEqual(codesOf(scriptProblems({ state: store.state, tables })), ['NEEDS_CLOSED_LIBRARY']);
  does('remove_file', { name: 'a.lua' });
  assert.deepEqual(scriptProblems({ state: store.state, tables }), []);
});

test('what the core answers takes our sentences into account', async () => {
  const { store, does } = await storeWithTriggers();
  const counted = () => does('describe_mission', {});
  const before = counted().kept.find(({ what }) => what === 'triggers').count;
  does('add_trigger', { recipe: 'playerNear', values: { ...EXAMPLES.playerNear, spawnId: RESERVE } });
  does('add_file', { name: 'a.lua', text: 'x = 1' });
  assert.equal(counted().kept.find(({ what }) => what === 'triggers').count, before);
  assert.equal(counted().mission.sentences, 1);
  assert.deepEqual(does('find_references', { ref: group(TARGET) }).references.filter((r) => r.field === 'around').length, 1);
  const { warnings } = does('delete_objects', { refs: [group(TARGET)], evenIfReferenced: true });
  assert.ok(warnings.some(({ code }) => code === 'SENTENCE_NAMES_IT'));
  const seen = check(store.state, { terrain: null, tables }).find(({ code }) => code === 'TRIGGER_TO_SEE');
  assert.deepEqual([seen.ok, seen.severity, seen.params.found[0].code], [false, 'warning', 'REFERENCE_GONE']);
});

test('men whose arrival is counted: nobody brings them, they are put down elsewhere, or they are there already', async () => {
  const { store, does } = withTroops(await storeWithTriggers([])),
    FIRST = 15,
    { to } = EXAMPLES.troopsArrived;
  const { sentenceId } = does('add_trigger', { recipe: 'troopsArrived', values: { troops: [FIRST], to } }),
    codes = () => codesOf(sentenceProblems({ state: store.state, tables }));
  assert.deepEqual(codes(), ['NOBODY_BRINGS_THEM']);
  does('carry_troops', { groupIds: [FIRST], flight: { type: 'UH-1H', count: 1, player: false }, to });
  assert.deepEqual(codes(), []);
  does('set_trigger', { sentenceId, values: { to: { x: to.x + 3000, y: to.y } } });
  assert.deepEqual(codes(), ['ARRIVES_ELSEWHERE']);
  const { x, y } = groupById(store.state, FIRST);
  does('set_trigger', { sentenceId, values: { to: { x, y } } });
  assert.deepEqual(codes(), ['ALREADY_THERE']);
});
