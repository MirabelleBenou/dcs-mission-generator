/** What a sentence brings in or wakes is told by no file, at any level but « exact »; and a sentence by itself changes nothing in them. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { NOTES_FILE } from '../../../src/core/triggers/notes.js';
import { surprisesOf } from '../../../src/core/triggers/surprises.js';
import { FROM_THE_MAP } from '../../../src/core/triggers/starts.js';
import { startValues } from '../../../src/core/triggers/recipes.js';
import { groups } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { dcsTexts } from '../../../src/export/in_dcs.js';
import { exportLayers } from '../../../src/export/layers.js';
import { exportPackages } from '../../../src/export/packages.js';
import { mapPicture } from '../../../src/export/map_picture.js';
import { exportWork } from '../../../src/export/work.js';
import { assertKeeps } from './checks.js';
import { joint } from './joint.js';
import { GOAL, strike, tables } from './missions.js';

const OUTPUTS = {
  'the briefing': writeBriefing,
  'the task of the side in DCS': dcsTexts,
  'the layers': exportLayers,
  'the work file': exportWork,
  'the packages': exportPackages,
  'the map of the briefing': mapPicture,
};
const near = (north, east) => ({ x: GOAL.x + north, y: GOAL.y + east });
const PLACE = near(5210.5, -9170.5);
const SAM = ['Osa 9A33 ln', 'Strela-10M3'];

const group = (id) => ({ kind: 'group', id });
/** What each of the sentences of the list says of a group of the enemy, `id`; those that start from the map have a test of their own. */
const SAID = {
  groupDestroyed: ({ id }) => ({ target: group(id) }),
  playerNear: ({ id }) => ({ around: group(id), spawnId: id }),
  ambush: ({ id }) => ({ groupId: id }),
  reinforceAtTime: ({ id }) => ({ spawnId: id }),
  reinforceMaybe: ({ id }) => ({ spawnId: id }),
  reactToLosses: ({ id, watched }) => ({ groupId: watched, spawnId: id }),
  convoyLeaves: ({ id }) => ({ groupId: id }),
  flightLanded: ({ id, flight }) => ({ flightId: flight, around: group(id) }),
  radioCommand: ({ id }) => ({ at: group(id) }),
  threatSwitchedOff: ({ id }) => ({ groupId: id }),
  messageAtStart: () => ({}),
  endMission: ({ id }) => ({ target: group(id) }),
};
const SURPRISES = ['playerNear', 'ambush', 'reinforceAtTime', 'reinforceMaybe', 'reactToLosses'];

const idOf = (state, name) => groups(state).find((g) => g.name === name)?.id;
const ADDED = {
  site: (m, meta) => m.vehicles('red', PLACE, SAM, { name: 'Zorro', meta }),
  fighters: (m) => m.flight('red', 'Zorro', 'MiG-21Bis', 2, [PLACE], { player: false, start: 'Turning Point', task: 'CAP' }),
};

/** The usual strike, with one more group of the enemy, « Zorro », that a sentence may be about. */
function mission(kind, recipe, more = []) {
  const m = strike({ title: 'NORD' });
  if (kind) ADDED[kind](m);
  more.forEach((add) => add(m));
  const store = createStore(m.state, { terrain: null, tables });
  if (!recipe) return store;
  const things = { id: idOf(m.state, 'Zorro'), watched: idOf(m.state, 'Hornet nest'), flight: idOf(m.state, 'HIND 1') };
  const does = (op, input) => {
    const done = store.run(op, input);
    assert.ok(done.ok, `${recipe}: ${JSON.stringify(done.error)}`);
  };
  if (recipe === 'convoyLeaves') does('set_route', { groupId: things.id, points: [near(9210.5, -9170.5)].map((pos) => ({ pos })) });
  does('add_trigger', { recipe, values: { ...startValues(tables, recipe, 'fr'), ...SAID[recipe](things) } });
  return store;
}

test('the sentences of this test are those of the table', () => {
  const ours = Object.keys(tables.triggerRecipes.recipes).filter((recipe) => recipe !== 'loadScripts');
  // those of the men have theirs below
  assert.deepEqual([...Object.keys(SAID), ...Object.keys(FROM_THE_MAP), 'troopsArrived', 'fightWaits'].toSorted(), ours.toSorted());
});

test('two forces that wait for the players are what these come for: they are told as they are without the sentence', () => {
  const store = mission('site', null, [(m) => m.vehicles('blue', near(3210.5, -9170.5), ['M-60', 'M-60'], { name: 'Lion' })]);
  const [groupId, otherId] = ['Lion', 'Zorro'].map((name) => idOf(store.state, name)), without = surprisesOf(store.state).size;
  assert.ok(store.run('add_trigger', { recipe: 'fightWaits', values: { groupId, otherId, distanceM: 5000, side: 'blue' } }).ok);
  assert.equal(surprisesOf(store.state).size, without);
  const wrong = { groupId: idOf(store.state, 'Hornet nest'), otherId, distanceM: 5000 };
  assert.equal(store.run('add_trigger', { recipe: 'fightWaits', values: wrong }).error.code, 'BAD_VALUE');
});

test('the men that the enemy carries, where they will get off and what hangs under its helicopters are told to nobody', () => {
  const PLACES = [near(-9000, 9000), near(-9100, 9300)];
  const store = mission(null, null, [
    (m) => m.vehicles('red', PLACES[0], ['Infantry AK', 'Infantry AK'], { name: 'Zorro' }),
    (m) => m.flight('red', 'Bernardo', 'Mi-8MT', 2, [PLACES[1]], { player: false, start: 'Turning Point', task: 'Transport' }),
  ]);
  const does = (op, input) => {
    const done = store.run(op, input);
    assert.ok(done.ok, `${op}: ${JSON.stringify(done.error)}`);
    return done;
  };
  const red = { side: 'red', country: groups(store.state).find(({ name }) => name === 'Zorro').country };
  const { groupId: loadId } = does('add_static', { ...red, name: 'Tornado', type: 'ammo_cargo', pos: PLACES[1] });
  const write = (intel) => Object.entries(OUTPUTS).map(([what, told]) => [what, told(store.state, { intel, seed: 'a seed' })]);
  const before = ['known', 'none'].map(write);
  const to = near(-15000, 2000);
  does('add_trigger', { recipe: 'loadDelivered', values: { loadId, to, text: 'x' } });
  const values = { troops: [idOf(store.state, 'Zorro')], flightId: idOf(store.state, 'Bernardo'), to };
  does('add_trigger', { recipe: 'troopsCarried', values });
  does('add_trigger', { recipe: 'troopsArrived', values: { troops: values.troops, to, side: 'red', beforeS: 3000 } });
  ['known', 'none'].forEach((intel, i) => assert.deepEqual(write(intel), before[i], intel));
});

/** A package only has the flights of the players and who works with them: no level tells the enemy there. */
const SAYS_NOTHING_OF_THE_ENEMY = 'the packages';

for (const [what, write] of Object.entries(OUTPUTS)) {
  for (const intel of ['known', 'none'])
    test(`« ${intel} »: ${what} is the same with a surprise as without its group, and no sentence changes it`, () => {
      const told = (store) => write(store.state, { intel, seed: 'a seed' });
      const without = told(mission(null)),
        withSite = told(mission('site'));
      const isTold = intel === 'known' && what !== SAYS_NOTHING_OF_THE_ENEMY;
      if (isTold) assert.notDeepEqual(withSite, without, 'a site that is no surprise is told');
      for (const recipe of Object.keys(SAID).filter((name) => name !== 'convoyLeaves'))
        assert.deepEqual(told(mission('site', recipe)), SURPRISES.includes(recipe) ? without : withSite, recipe);
      for (const recipe of SURPRISES.filter((name) => name !== 'ambush'))
        assert.deepEqual(told(mission('fighters', recipe)), without, `fighters, ${recipe}`);
      assert.deepEqual(told(mission('site', 'convoyLeaves')), without, 'a column on its way is never told');
    });

  if (what === SAYS_NOTHING_OF_THE_ENEMY) continue;
  test(`« exact »: ${what} tells a surprise as it tells the rest`, () => {
    const told = (store) => write(store.state, { intel: 'exact', seed: 'a seed' });
    for (const recipe of Object.keys(SAID)) assert.notDeepEqual(told(mission('site', recipe)), told(mission(null)), recipe);
  });
}

test('a surprise stays one once its box « late » was unticked, or once the DCS editor wrote our sentence as its own', () => {
  for (const recipe of SURPRISES)
    for (const intel of ['known', 'none']) {
      const store = mission('site', recipe),
        id = idOf(store.state, 'Zorro');
      assert.ok(store.run('set_group', { groupId: id, lateActivation: false }).ok);
      const state = { ...store.state, files: store.state.files.filter(({ name }) => name !== NOTES_FILE) };
      for (const write of Object.values(OUTPUTS))
        assert.deepEqual(write(state, { intel, seed: 'a seed' }), write(mission(null).state, { intel, seed: 'a seed' }), recipe);
    }
});

test('the guns that were placed with an ambush do not tell where it is; those of the objective are told', () => {
  const guard = (site) => (m) => m.vehicles('red', near(5280.5, -9120.5), ['ZU-23 Emplacement'], { name: 'Bernardo', meta: { site } });
  const placed = (m) => (m.state = withSite(m.state, 'Zorro', 'AD-07'));
  const withGuard = mission('site', null, [guard('AD-07'), placed]);
  assert.ok(withGuard.run('add_trigger', { recipe: 'ambush', values: { groupId: idOf(withGuard.state, 'Zorro'), distanceM: 5000 } }).ok);
  for (const write of Object.values(OUTPUTS))
    assert.deepEqual(write(withGuard.state, { seed: 'a seed' }), write(mission(null).state, { seed: 'a seed' }));
  const alone = mission('site', null, [guard('AD-08'), placed]);
  assert.ok(alone.run('add_trigger', { recipe: 'ambush', values: { groupId: idOf(alone.state, 'Zorro'), distanceM: 5000 } }).ok);
  assert.match(JSON.stringify(writeBriefing(alone.state)), /ZU-23/, 'guns of another site are no secret');
});

const withSite = (state, name, site) => {
  const id = idOf(state, name);
  return { ...state, meta: { ...state.meta, groups: { ...state.meta.groups, [id]: { ...state.meta.groups[id], site } } } };
};

test('a flight that goes for an ambush does not say where it is', () => {
  const { m } = joint();
  const store = createStore(m.state, { terrain: null, tables }),
    target = idOf(m.state, 'Falcon nest');
  assert.ok(store.run('add_trigger', { recipe: 'ambush', values: { groupId: target, distanceM: 5000 } }).ok);
  const nest = groups(store.state).filter(({ id }) => id === target);
  for (const intel of ['known', 'none'])
    for (const [what, write] of Object.entries(OUTPUTS)) {
      const { warnings, ...output } = write(store.state, { intel, seed: 'a seed' });
      assertKeeps(store.state, output, nest);
      assert.doesNotMatch(JSON.stringify(output), /SA-8/, `${what}, ${intel}`);
    }
});
