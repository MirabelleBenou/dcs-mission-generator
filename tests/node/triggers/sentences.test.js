import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, setIn } from '../../../src/core/lua.js';
import { groupById, zones } from '../../../src/core/views.js';
import { saveMiz } from '../../../src/core/miz.js';
import { withRoot } from '../../../src/core/state.js';
import { changedLines, textsOf } from '../core/helpers.js';
import { CONVOY, EXAMPLES, RESERVE, TARGET, VIPER, reopened, storeWithTriggers, undoesToTheStart } from './helpers.js';

const group = (id) => ({ kind: 'group', id });
const trigOf = (state, ...path) => get(state.docs.mission.root, 'trig', ...path);
const linesOf = (text, name) => text.slice(text.indexOf(`["${name}"] =`), text.indexOf(`-- end of ["${name}"]`));
const isLate = (state, id) => groupById(state, id).lateActivation;

test('the triggers of the file come out to the byte when a sentence is added', async () => {
  for (const [recipe, values] of Object.entries(EXAMPLES)) {
    const { store, does } = await storeWithTriggers(),
      before = textsOf(store.state);
    does('add_trigger', { recipe, values });
    const { gone, come } = changedLines(before.mission, textsOf(store.state).mission);
    assert.ok(
      gone.every((line) => /^\["(maxDictId|lateActivation)"\]|= \{\},$/.test(line)),
      `${recipe}: ${gone.join('\n')}`,
    );
    assert.ok(!come.some((line) => /^\[[12]\] = "/.test(line)), recipe);
  }
});

test('add, change and take away: only the counter of the texts has moved', async () => {
  const { store, does } = await storeWithTriggers(),
    before = textsOf(store.state);
  const ids = Object.entries(EXAMPLES).map(([recipe, values]) => does('add_trigger', { recipe, values }).triggerId);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) does('set_trigger', { id, name: `Trigger ${id}` });
  for (const id of ids.toSorted((a, b) => ((a * 7) % 13) - ((b * 7) % 13))) does('delete_trigger', { id });
  const { gone, come } = changedLines(before.mission, textsOf(store.state).mission);
  assert.ok(
    [...gone, ...come].every((line) => line.startsWith('["maxDictId"]')),
    [...gone, ...come].join('\n'),
  );
  assert.equal(textsOf(store.state).dictionary, before.dictionary);
  undoesToTheStart(store, before);
});

test('a sentence changes in its place, and keeps its texts and its zone', async () => {
  const { store, does } = await storeWithTriggers();
  const near = does('add_trigger', { recipe: 'playerNear', values: EXAMPLES.playerNear }),
    after = does('add_trigger', { recipe: 'reinforceAtTime', values: { ...EXAMPLES.reinforceAtTime, spawnId: RESERVE } });
  const zoneCount = zones(store.state).length,
    keyLine = linesOf(textsOf(store.state).mission, 'trig');
  does('set_trigger', { id: near.triggerId, values: { distanceM: 3000, around: { kind: 'zone', id: 2 } } });
  const zone = zones(store.state).at(-1);
  assert.deepEqual([zones(store.state).length, zone.radiusM, zone.x, zone.y], [zoneCount, 3000, -15000, 55000]);
  does('set_trigger', { id: after.triggerId, values: { text: 'Later than that.' } });
  assert.equal(linesOf(textsOf(store.state).mission, 'trig'), keyLine);
  assert.deepEqual(
    does('list_triggers', {}).sentences.map(({ places }) => places),
    [[3], [4]],
  );
  does('set_trigger', { id: after.triggerId, values: { text: null } });
  assert.equal(trigOf(store.state, 'actions', 4), `a_activate_group(${RESERVE}); mission.trig.func[4]=nil;`);
  const { state } = store;
  does('set_trigger', { id: after.triggerId });
  assert.equal(store.state, state, 'a sentence that does not change is not a step of undo');
});

test('a group that a sentence calls waits for it, and only as long as something calls it', async () => {
  const { store, does } = await storeWithTriggers();
  const at = (spawnId) => does('add_trigger', { recipe: 'reinforceAtTime', values: { spawnId } }).triggerId;
  const [one, two, three] = [at(CONVOY), at(CONVOY), at(RESERVE)];
  assert.ok(isLate(store.state, CONVOY));
  does('delete_trigger', { id: one });
  assert.ok(isLate(store.state, CONVOY), 'another sentence calls it');
  does('set_trigger', { id: two, values: { afterS: 60 } });
  assert.ok(isLate(store.state, CONVOY));
  does('set_trigger', { id: two, values: { spawnId: TARGET } });
  assert.deepEqual([isLate(store.state, CONVOY), isLate(store.state, TARGET)], [false, true]);
  does('delete_trigger', { id: two });
  does('delete_trigger', { id: three });
  assert.deepEqual([isLate(store.state, TARGET), isLate(store.state, RESERVE)], [false, true], 'a group that waited before still does');
});

test('a sentence is found again in a mission that was saved, and changes there', async () => {
  const { store, does } = await storeWithTriggers();
  const { triggerId } = does('add_trigger', { recipe: 'playerNear', values: EXAMPLES.playerNear });
  does('add_trigger', { recipe: 'groupDestroyed', values: { ...EXAMPLES.groupDestroyed, text: 'Été "42" \\ ]]\nfin' } });
  const { sentences } = does('list_triggers', {}),
    again = await reopened(store.state);
  assert.deepEqual(again.run('list_triggers', {}).sentences, sentences);
  assert.deepEqual(await saveMiz(again.state), await saveMiz(store.state));
  assert.ok(again.run('delete_trigger', { id: triggerId }).ok);
  assert.equal(isLate(again.state, CONVOY), false);
});

test('a sentence that was changed elsewhere is a trigger like the others: listed, kept, not ours to change', async () => {
  const { store, does, refuses } = await storeWithTriggers();
  const { triggerId } = does('add_trigger', { recipe: 'reinforceAtTime', values: EXAMPLES.reinforceAtTime });
  const root = setIn(store.state.docs.mission.root, ['trigrules', 3, 'rules', 1, 'seconds'], 99);
  store.replace(withRoot(store.state, 'mission', root), 'elsewhere');
  const { sentences, fromFile } = does('list_triggers', {});
  assert.deepEqual([sentences.length, fromFile.length], [0, 3]);
  refuses('set_trigger', { id: triggerId, values: {} }, 'NOT_OURS');
  refuses('delete_trigger', { id: triggerId }, 'NOT_OURS');
  refuses('delete_trigger', { id: 4242 }, 'NOT_FOUND');
  assert.notEqual(does('add_trigger', { recipe: 'reinforceMaybe', values: EXAMPLES.reinforceMaybe }).triggerId, triggerId);
});

test('what comes from a file is not believed: a broken note is no sentence, and stops nothing', async () => {
  const { store, does } = await storeWithTriggers();
  const { triggerId } = does('add_trigger', { recipe: 'reinforceAtTime', values: EXAMPLES.reinforceAtTime }),
    good = store.state.meta.triggers[0];
  const bad = [null, 7, {}, { ...good, recipe: 'constructor' }, { ...good, values: { spawnId: 'x' } }, { ...good, made: {} }];
  for (const triggers of [bad, 'text', [...bad, { ...good, name: 'Other' }]]) {
    store.replace({ ...store.state, meta: { ...store.state.meta, triggers } }, 'meta');
    const { sentences } = does('list_triggers', {});
    assert.deepEqual(
      sentences.map(({ id }) => id),
      triggers.at(-1)?.name === 'Other' ? [triggerId] : [],
    );
  }
});

test('triggers that come after a sentence move up when it goes, and only their number changes', async () => {
  const { store, does } = await storeWithTriggers();
  const { triggerId } = does('add_trigger', { recipe: 'reinforceMaybe', values: EXAMPLES.reinforceMaybe });
  // the DCS editor adds one of its own, whose script speaks of triggers
  const tail = { rules: [], eventlist: 'dead', comment: 'Tail', predicate: 'triggerOnce', actions: [{ predicate: 'a_time_travel' }] };
  const script = (n) => `a_do_script("mission.trig.func[5]=nil;"); mission.trig.events["dead"][${n}]=nil;`,
    run = (n) => `if mission.trig.conditions[${n}]() then mission.trig.actions[${n}]() end`;
  const texts = [
    [['trigrules', 5], tail],
    [['trig', 'conditions', 5], 'return(true)'],
    [['trig', 'actions', 5], script(5)],
    [['trig', 'events', 'dead', 5], run(5)],
    [['trig', 'flag', 5], true],
  ];
  store.replace(
    withRoot(
      store.state,
      'mission',
      texts.reduce((t, [path, value]) => setIn(t, path, value), store.state.docs.mission.root),
    ),
    'editor',
  );
  does('delete_trigger', { id: triggerId });
  assert.deepEqual([trigOf(store.state, 'actions', 3), trigOf(store.state, 'events', 'dead', 3)], [script(3), run(3)]);
  assert.deepEqual([trigOf(store.state, 'actions', 5), trigOf(store.state, 'funcStartup', 3)], [undefined, undefined]);
  assert.deepEqual(
    does('list_triggers', {}).fromFile.map(({ index, name }) => [index, name]),
    [
      [1, 'On an event'],
      [2, 'Each time'],
      [3, 'Tail'],
    ],
  );
});

test('a file whose two lists do not agree is left alone', async () => {
  const { store, refuses } = await storeWithTriggers();
  store.replace(withRoot(store.state, 'mission', setIn(store.state.docs.mission.root, ['trig', 'actions', 9], 'x()')), 'odd');
  refuses('add_trigger', { recipe: 'reinforceMaybe', values: EXAMPLES.reinforceMaybe }, 'TRIGGERS_OUT_OF_STEP');
});

test('sentences go in a batch, on a group that the batch has just put there', async () => {
  const { store, does } = await storeWithTriggers();
  const tanks = { side: 'red', country: 'USSR', pos: { x: 1000, y: 2000 }, units: [{ type: 'T-55', count: 3 }] };
  const values = { around: group(TARGET), spawnId: '$0.groupId' };
  const operations = [
    { op: 'add_group', input: tanks },
    { op: 'add_trigger', input: { recipe: 'playerNear', values } },
  ];
  const { results } = does('apply_batch', { label: 'patrol', operations });
  assert.ok(isLate(store.state, results[0].groupId));
  store.undo();
  assert.deepEqual(does('list_triggers', {}).sentences, []);
});

test('the zone of a sentence cannot be taken from under it, and a target tells who names it', async () => {
  const { store, does, refuses } = await storeWithTriggers();
  does('add_trigger', { recipe: 'flightLanded', values: EXAMPLES.flightLanded });
  const { references } = refuses('delete_objects', { refs: [{ kind: 'zone', id: zones(store.state).at(-1).id }] }, 'STILL_REFERENCED');
  assert.ok(references.every(({ by }) => by.kind === 'trigger' && by.id === 3));
  assert.ok(refuses('delete_objects', { refs: [group(VIPER)] }, 'STILL_REFERENCED').references.some(({ by }) => by.id === 3));
});
