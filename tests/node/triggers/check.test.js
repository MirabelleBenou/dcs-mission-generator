import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zones } from '../../../src/core/views.js';
import { checkTriggers, sentencesNaming } from '../../../src/core/triggers/check.js';
import { tables } from '../core/helpers.js';
import { EXAMPLES, FILE_RULES, HAWK, RESERVE, TARGET, VIPER, storeWithTriggers } from './helpers.js';

const group = (id) => ({ kind: 'group', id });
const checked = ({ state }) => Object.fromEntries(checkTriggers(state, { tables }).map(({ code, ...rest }) => [code, rest]));

test('a mission without triggers has nothing to check', async () => {
  const { store } = await storeWithTriggers([]);
  assert.deepEqual(checkTriggers(store.state, { tables }), []);
});

test('a group that goes away while a trigger names it is said, and nothing is put right in silence', async () => {
  const { store, does } = await storeWithTriggers();
  const { triggerId } = does('add_trigger', { recipe: 'playerNear', values: EXAMPLES.playerNear });
  assert.ok(Object.values(checked(store)).every(({ ok }) => ok));
  const trigrules = () => store.state.docs.mission.root.values[store.state.docs.mission.root.keys.indexOf('trigrules')],
    before = trigrules();
  assert.deepEqual(
    sentencesNaming(store.state, tables, [group(TARGET)]).map(({ by, field, breaks }) => [by.id, field, breaks]),
    [[3, 'around', false]],
  );
  does('delete_objects', { refs: [group(TARGET), group(RESERVE)], evenIfReferenced: true });
  assert.equal(trigrules(), before);
  const { SENTENCES, FILE_TRIGGERS } = checked(store);
  assert.deepEqual(SENTENCES.params.problems, [{ triggerId, code: 'REFERENCE_GONE', params: { field: 'around' }, refs: [group(TARGET)] }]);
  assert.deepEqual(
    FILE_TRIGGERS.params.gone.map(({ index, id }) => [index, id]),
    [
      [1, TARGET],
      [1, RESERVE],
    ],
  );
  assert.deepEqual([SENTENCES.ok, FILE_TRIGGERS.ok], [false, false]);
});

test('what was broken in the file when it was opened stays quiet', async () => {
  const { store } = await storeWithTriggers([{ ...FILE_RULES[0], rules: [{ predicate: 'c_group_dead', group: 4242 }] }]);
  assert.ok(checked(store).FILE_TRIGGERS.ok);
});

test('a zone that its group has left is said, and writing the sentence again puts it back', async () => {
  const { store, does } = await storeWithTriggers();
  const { triggerId } = does('add_trigger', { recipe: 'flightLanded', values: EXAMPLES.flightLanded });
  does('move_objects', { refs: [group(HAWK)], byBearingDeg: 0, byDistanceM: 5000 });
  const codes = () => checked(store).SENTENCES.params.problems.map(({ code }) => code);
  assert.deepEqual(codes(), ['ZONE_APART']);
  does('delete_objects', { refs: [{ kind: 'unit', id: 112 }], evenIfReferenced: true });
  assert.deepEqual(codes(), ['FLIGHT_CHANGED', 'ZONE_APART']);
  does('set_trigger', { id: triggerId });
  assert.deepEqual(codes(), []);
  assert.equal(zones(store.state).at(-1).x, 35000);
  assert.equal(store.run('add_trigger', { recipe: 'ambush', values: { groupId: VIPER } }).error.code, 'NOT_FOR_CATEGORY');
});
