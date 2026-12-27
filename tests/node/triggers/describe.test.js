import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeTrigger, missingIn } from '../../../src/core/triggers/describe.js';
import { DEPOT, RESERVE, TARGET, storeWithTriggers } from './helpers.js';

const say = (rules, actions = [], fields = {}) => ({ rules, eventlist: '', comment: 'T', predicate: 'triggerOnce', actions, ...fields });

/** What is said of one trigger of the file. */
async function described(rule) {
  const { store } = await storeWithTriggers([rule]);
  return describeTrigger(store.state, 1);
}

test('a trigger is told by codes, values and refs', async () => {
  const rules = [
    { predicate: 'c_group_dead', group: TARGET, unit: 9999 },
    { predicate: 'or' },
    { predicate: 'c_time_after', seconds: 600 },
  ];
  const view = await described(say(rules, [{ predicate: 'a_activate_group', group: RESERVE }], { eventlist: 'dead' }));
  assert.deepEqual([view.index, view.name, view.kind, view.event], [1, 'T', 'once', 'dead']);
  assert.deepEqual(
    view.conditions.map(({ code }) => code),
    ['c_group_dead', 'or', 'c_time_after'],
  );
  const target = { type: 'group', value: TARGET, ref: { kind: 'group', id: TARGET }, label: 'Target', missing: false };
  assert.deepEqual(view.conditions[0].values, { group: target });
  assert.deepEqual(view.conditions[2].values, { seconds: { type: 'seconds', value: 600 } });
  assert.equal(view.actions[0].values.group.label, 'Reserve');
  assert.deepEqual(missingIn(view), []);
});

test('what is not in the catalogue is shown by its name, never an error', async () => {
  const view = await described(say([{ predicate: 'c_cockpit_highlight_visible', highlight_id: 3 }], [{ predicate: 'a_time_travel' }, {}]));
  assert.deepEqual(view.conditions, [{ code: 'c_cockpit_highlight_visible', known: false, values: {} }]);
  assert.deepEqual(
    view.actions.map(({ code, known }) => [code, known]),
    [
      ['a_time_travel', false],
      ['', false],
    ],
  );
});

test('a script is said, not shown', async () => {
  const text = `-- ${'long '.repeat(40)}\nsecret()\n`,
    view = await described(say([], [{ predicate: 'a_do_script', text }]));
  const { value } = { value: view.actions[0].values.text };
  assert.deepEqual([value.type, value.value], ['script', 2]);
  assert.ok(value.start.length <= 60 && !JSON.stringify(view).includes('secret'));
});

test('what a trigger names and is not there is said', async () => {
  const rules = [
    { predicate: 'c_unit_in_zone', unit: 4242, zone: 1 },
    { predicate: 'c_group_dead' },
    { predicate: 'c_dead_zone', zone: 77 },
  ];
  const view = await described(say(rules, [{ predicate: 'a_do_script_file', file: 'ResKey_Action_404' }]));
  assert.deepEqual(missingIn(view), [
    { field: 'c_unit_in_zone.unit', kind: 'unit', id: 4242 },
    { field: 'c_dead_zone.zone', kind: 'zone', id: 77 },
  ]);
  assert.ok(view.conditions[2].values.group.missing && view.actions[0].values.file.missing);
});

test('a side is a side, whether DCS writes a name or a number, and there is no trigger beyond the last', async () => {
  const { store } = await storeWithTriggers([
    say(
      [{ predicate: 'c_coalition_has_airdrome', coalitionlist: 2, airdromelist: 14 }],
      [{ predicate: 'a_activate_static', group: DEPOT }],
    ),
  ]);
  assert.deepEqual(describeTrigger(store.state, 1).conditions[0].values.coalitionlist, { type: 'side', value: 'blue' });
  assert.equal(describeTrigger(store.state, 2), undefined);
  assert.equal(describeTrigger(store.state, 0), undefined);
});
