import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { zones } from '../../../src/core/views.js';
import { scriptProblems, sentenceProblems, sentencesNaming } from '../../../src/core/triggers/check.js';
import { smallStore, tables } from '../core/helpers.js';
import { EXAMPLES, HAWK, RESERVE, TARGET, storeWithTriggers } from './helpers.js';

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
