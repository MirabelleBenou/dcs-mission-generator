import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeTrigger } from '../../../src/core/triggers/describe.js';
import { startValues } from '../../../src/core/triggers/recipes.js';
import { smallStore, tables } from '../core/helpers.js';
import { CONVOY, DEPOT, EXAMPLES, HAWK, HIP, RESERVE, TARGET, VIPER, withTroops } from './helpers.js';

const { recipes, traps } = tables.triggerRecipes;
const group = (id) => ({ kind: 'group', id });

test('the assistant has seventeen sentences, whole in both languages', () => {
  assert.equal(Object.keys(recipes).length, 17);
  assert.deepEqual(Object.keys(EXAMPLES), Object.keys(recipes));
  for (const [name, recipe] of Object.entries(recipes)) {
    const asked = Object.keys(recipe.fields).filter((field) => field !== 'side' && !recipe.fields[field].in && !recipe.fields[field].aside);
    assert.ok(
      Object.values(recipe.fields).every(({ in: blank }) => !blank || asked.includes(blank)),
      `${name}: chosen in a blank`,
    );
    for (const language of ['fr', 'en']) {
      const blanks = [...recipe[language].matchAll(/\{(\w+)\}/g)].map(([, blank]) => blank);
      assert.deepEqual(blanks.sort(), asked.sort(), `${name} ${language}`);
      assert.ok(recipe.title[language]);
      const texts = Object.entries(recipe.fields).filter(([, { type }]) => type === 'text');
      for (const [field] of texts) assert.ok(startValues(tables, name, language)[field], `${name}.${field} ${language}`);
    }
    assert.ok(recipe.traps.length && recipe.traps.every((trap) => traps[trap].fr && traps[trap].en), name);
  }
});

const strangerTo = ({ categories }) => (categories.includes('static') ? CONVOY : DEPOT);

for (const [recipe, values] of Object.entries(EXAMPLES)) {
  test(`${recipe}: written, found again with all its values, and undone`, async () => {
    const { store, does } = withTroops(await smallStore()),
      before = store.state;
    const { sentenceId, values: complete, traps: said } = does('add_trigger', { recipe, values });
    const { sentences } = does('list_triggers', {});
    assert.deepEqual([sentences[0].id, sentences[0].recipe, sentences[0].values], [sentenceId, recipe, complete]);
    assert.deepEqual(said, recipes[recipe].traps);
    const usual = Object.entries(recipes[recipe].fields).filter(([, field]) => field.default !== undefined);
    for (const [field, { default: value }] of usual) assert.deepEqual(complete[field], values[field] ?? value);
    if (recipes[recipe].fields.side) assert.equal(complete.side, 'blue');
    store.undo();
    assert.equal(store.state, before);
  });

  test(`${recipe}: refuses what is missing, unknown or of the wrong kind`, async () => {
    const { refuses } = withTroops(await smallStore());
    for (const field of Object.keys(values)) {
      const { [field]: left, ...rest } = values,
        blank = recipes[recipe].fields[field];
      if (field !== 'side' && !blank.optional)
        assert.equal(refuses('add_trigger', { recipe, values: rest }, 'MISSING_FIELD').field, `values.${field}`);
      refuses('add_trigger', { recipe, values: { ...values, [field]: [] } }, 'BAD_VALUE');
      if (blank.type === 'group') {
        refuses('add_trigger', { recipe, values: { ...values, [field]: 4242 } }, 'NOT_FOUND');
        assert.deepEqual(
          refuses('add_trigger', { recipe, values: { ...values, [field]: strangerTo(blank) } }, 'NOT_FOR_CATEGORY').allowed,
          blank.categories,
        );
      }
      if (blank.type === 'groups') {
        refuses('add_trigger', { recipe, values: { ...values, [field]: [4242] } }, 'NOT_FOUND');
        refuses('add_trigger', { recipe, values: { ...values, [field]: [DEPOT] } }, 'NOT_FOR_CATEGORY');
      }
      if (blank.type === 'place' || blank.type === 'target')
        refuses('add_trigger', { recipe, values: { ...values, [field]: group(4242) } }, 'NOT_FOUND');
    }
    refuses('add_trigger', { recipe, values: { ...values, colour2: 'red' } }, 'UNKNOWN_FIELD');
  });
}

test('there is no other sentence, and none that does nothing', async () => {
  const { refuses } = await smallStore();
  for (const recipe of ['loadScripts', 'constructor', 'other']) refuses('add_trigger', { recipe, values: {} }, 'UNKNOWN_RECIPE');
  refuses('add_trigger', { recipe: 'groupDestroyed', values: { target: group(TARGET), points: 0 } }, 'NOTHING_TO_DO');
});

test('the side is that of the flight, else of the only side with players, else the one that faces the group', async () => {
  const { store, does, refuses } = await smallStore();
  const sideFor = (recipe, values) => does('add_trigger', { recipe, values }).values.side;
  assert.equal(sideFor('playerNear', { ...EXAMPLES.playerNear, flightId: HIP }), 'red');
  assert.equal(sideFor('ambush', { groupId: HAWK, side: 'red' }), 'red');
  // both sides have players here: Viper and Hip
  assert.equal(sideFor('ambush', { groupId: HAWK }), 'red');
  refuses('add_trigger', { recipe: 'messageAtStart', values: { text: 'x' } }, 'MISSING_FIELD');
  store.run('delete_objects', { refs: [group(HIP)], evenIfReferenced: true });
  assert.equal(sideFor('messageAtStart', { text: 'x' }), 'blue');
});

test('a static is seen by its unit, a bridge by its zone, a runway by nothing', async () => {
  const { store, does, refuses } = await smallStore();
  const at = (target) => ({ recipe: 'groupDestroyed', values: { target, text: 'x', side: 'blue' } });
  does('add_trigger', at({ kind: 'group', name: 'Depot' }));
  const target = (id, kind, zoneId) => ({
    id,
    kind,
    x: 0,
    y: 0,
    headingDeg: 0,
    lengthM: 9,
    widthM: 9,
    airfieldId: null,
    zoneId,
    source: 'placed',
  });
  const meta = { ...store.state.meta, targets: [target(1, 'bridge', 2), target(2, 'runway', 1), target(3, 'building', null)] };
  store.replace({ ...store.state, meta }, 'targets');
  const { warnings } = does('add_trigger', at({ kind: 'target', id: 1 }));
  assert.deepEqual(warnings, [], 'DCS saw seven objects of the map destroyed out of seven');
  const seen = does('list_triggers', {}).sentences.map(({ places }) => describeTrigger(store.state, places[0]).conditions[0]);
  assert.deepEqual(
    seen.map(({ code, values }) => [code, Object.values(values)[0].value]),
    [
      ['c_unit_dead', 61],
      ['c_dead_zone', 2],
    ],
  );
  assert.equal(refuses('add_trigger', at({ kind: 'target', id: 2 }), 'CANNOT_BE_SEEN').why, 'runway');
  assert.equal(refuses('add_trigger', at({ kind: 'target', id: 3 }), 'CANNOT_BE_SEEN').why, 'noZone');
});

test('what DCS does with a sentence, and one would not guess, is said when it is written', async () => {
  const { does } = await smallStore();
  const codes = (recipe, values) => does('add_trigger', { recipe, values }).warnings.map(({ code }) => code);
  assert.deepEqual(codes('groupDestroyed', { target: group(RESERVE), text: 'x' }), [], 'false until it appears, DCS said so');
  assert.deepEqual(codes('reactToLosses', { groupId: RESERVE, spawnId: CONVOY }), ['APPEARS_LATER']);
  assert.deepEqual(codes('groupDestroyed', { target: group(VIPER), text: 'x' }), ['PLAYERS_COUNT_AS_DEAD']);
  assert.deepEqual(codes('playerNear', { around: group(HAWK), distanceM: 200000, side: 'blue', spawnId: CONVOY }), ['ALREADY_THERE']);
  assert.deepEqual(codes('convoyLeaves', { groupId: TARGET }), ['NO_ROUTE']);
  assert.deepEqual(codes('reinforceAtTime', { spawnId: VIPER }), ['PLAYERS_APPEAR_LATER']);
});
