/** How large the two forces of a close support are, when somebody chose it: what the written file has, and what is said of it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { FORCE_SIZES, fightersIn, sizesAsked, smallerSizes } from '../../../src/engine/force_size.js';
import { createRandom } from '../../../src/engine/random.js';
import { trainingFrom } from '../../../src/engine/training.js';
import { flatland } from './flatland.js';
import { apply, blank, inSlot, judged, orderWith, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

const SIZES = Object.keys(FORCE_SIZES);
const supportOf = (forces, changes) => orderWith({ genre: 'support', ...(forces && { forces }), ...changes });
/** What the judge asks of a draw that chooses everything itself: a size that was chosen goes before how strong the enemy is. */
const OF_THE_DRAW = /^S4 not a stronger enemy/;

/** Draws, and reads what is written in the file: { summary, refused, state, theirs, ours }, the two in vehicles that fight. */
async function written(order, before = blank()) {
  const result = draw(order, { terrain, state: before, tables, tries: {} });
  assert.ok(result.summary, JSON.stringify(result.refused));
  const after = apply(before, result.operations, terrain);
  const against = judged({ before, after }, order, result, terrain).filter((said) => !OF_THE_DRAW.test(said));
  assert.deepEqual(against, [], JSON.stringify(order));
  const state = await openMiz(await saveMiz(after));
  const [theirs, ours] = ['OBJ-01', 'FRD-01'].map((name) => {
    const group = groups(state).find((one) => one.name === name);
    return { count: fightersIn(group.units, tables), skills: [...new Set(group.units.map(({ skill }) => skill))] };
  });
  return { ...result, state, theirs, ours };
}
const isOf = (size, { count }) => FORCE_SIZES[size][0] <= count && count <= FORCE_SIZES[size][1];
const codes = ({ refused }) => refused.filter(({ code }) => code.startsWith('FORCE_')).map(({ code, params }) => [code, params.what]);

test('each force has the size that was chosen for it, whatever the difficulty and the side, and no gap is refused', async () => {
  for (const [i, enemy] of SIZES.entries()) for (const [k, friends] of SIZES.entries()) {
    const difficulty = ['easy', 'normal', 'hard'][(i + k) % 3], side = k % 2 ? 'red' : 'blue';
    const mission = await written(supportOf({ enemy, friends }, { seed: `T${i}${k}`, difficulty, side }));
    const { theirs, ours } = mission;
    assert.ok(isOf(enemy, theirs) && isOf(friends, ours), `${enemy} ${theirs.count}, ${friends} ${ours.count}`);
    assert.ok(!codes(mission).some(([code]) => code === 'FORCE_OF_OTHER_SIZE'));
  }
});

test('the crews of a force whose size was chosen stay those of the difficulty', async () => {
  for (const [difficulty, skill] of Object.entries(tables.templates.skills)) {
    const { theirs, ours } = await written(supportOf({ enemy: 'small' }, { difficulty, seed: 'C1' }));
    assert.deepEqual([theirs.skills, ours.skills], [[skill], [tables.templates.skills.normal]]);
  }
});

test('a size left to the draw follows the other by the difficulty, and a force that crushes the other is said', async () => {
  const alone = await written(supportOf({ enemy: 'large' }, { seed: 'R1' }));
  assert.ok(alone.summary.contact.ratio >= 1.02 && alone.summary.contact.ratio <= 1.9);
  assert.deepEqual(codes(alone), []);
  const crushed = await written(supportOf({ enemy: 'large', friends: 'small' }, { seed: 'R1' }));
  const { params } = crushed.refused.find(({ code }) => code === 'FORCE_CRUSHED');
  assert.deepEqual(params, { what: 'ours', ratio: Math.round(crushed.summary.contact.ratio * 10) / 10 });
  assert.ok(params.ratio > 1.7);
  const strong = await written(supportOf({ enemy: 'small', friends: 'large' }, { seed: 'R1' }));
  assert.deepEqual(codes(strong), [['FORCE_CRUSHED', 'theirs']]);
});

test('an enemy that costs more than the flights can meet is the nearest one below, and that is said', async () => {
  const mission = await written(supportOf({ enemy: 'large' }, { difficulty: 'easy', seed: 'D1',
    players: { flights: [{ type: 'Mi-24P', count: 2 }] } }));
  assert.ok(isOf('medium', mission.theirs), `${mission.theirs.count}`);
  assert.deepEqual(codes(mission), [['FORCE_OF_OTHER_SIZE', 'enemyCost']]);
});

test('an enemy that is there already keeps its size, and ours have the one that was chosen, unless they were there too', () => {
  const on = { terrain: flatland, tables, tries: {} };
  const first = draw(supportOf({ enemy: 'medium' }, { seed: 'K1' }), { ...on, state: blank() });
  const there = apply(blank(), first.operations, flatland);
  const [[enemy], [friends]] = ['objective', 'friends'].map((slot) => inSlot(there, slot));
  const held = apply(there, [{ op: 'set_group', input: { groupId: enemy.id, locked: true } }], flatland);
  const both = draw(supportOf({ friends: 'large' }, { seed: 'K2', objective: { groupId: enemy.id } }), { ...on, state: held });
  assert.ok(codes(both).some(([code, what]) => code === 'FORCE_OF_OTHER_SIZE' && what === 'friendsThere'));
  const before = apply(held, [{ op: 'delete_objects', input: { evenIfReferenced: true,
    refs: [{ kind: 'group', id: friends.id }] } }], flatland);
  const result = draw(supportOf({ enemy: 'small', friends: 'large' }, { seed: 'K2', objective: { groupId: enemy.id } }),
    { ...on, state: before });
  assert.ok(result.summary, JSON.stringify(result.refused));
  const after = apply(before, result.operations, flatland), [ours] = inSlot(after, 'friends');
  assert.equal(fightersIn(ours.units, tables), FORCE_SIZES.large[0]);
  assert.ok(codes(result).some(([code, what]) => code === 'FORCE_OF_OTHER_SIZE' && what === 'enemyThere'));
});

test('a training has forces of the sizes that were chosen for the real mission, and so has the training of a training', () => {
  const order = supportOf({ enemy: 'large', friends: 'small' }, { seed: 'E1' });
  const result = draw(order, { terrain, state: blank(), tables, tries: {} }), real = apply(blank(), result.operations, terrain);
  const train = (state) => trainingFrom(state, { terrain, tables, random: createRandom('chance') }).state;
  for (const state of [train(real), train(train(real))]) {
    const [theirs, ours] = ['objective', 'friends'].map((slot) => ({ count: fightersIn(inSlot(state, slot)[0].units, tables) }));
    assert.ok(isOf('large', theirs) && isOf('small', ours), `${theirs.count} ${ours.count}`);
  }
});

test('an enemy that is too dear gives way alone: ours have the size that was asked', async () => {
  for (const seed of ['L1', 'L2', 'L3']) {
    const mission = await written(supportOf({ enemy: 'medium', friends: 'large' }, { seed, objective: { kind: 'mechanised' },
      difficulty: 'easy', players: { flights: [{ type: 'Mi-24P', count: 2 }] } }));
    assert.ok(isOf('small', mission.theirs) && isOf('large', mission.ours), `${mission.theirs.count} ${mission.ours.count}`);
    assert.deepEqual(codes(mission), [['FORCE_OF_OTHER_SIZE', 'enemyCost'], ['FORCE_CRUSHED', 'theirs']]);
  }
});

test('the sizes go down one step at a time: the larger for want of room, the enemy alone for want of points', () => {
  const from = (asked, code) => {
    const all = [];
    for (let sizes = sizesAsked(asked); sizes; sizes = smallerSizes(sizes, code)) all.push(`${sizes.enemy} ${sizes.friends}`);
    return all;
  };
  assert.deepEqual([from(undefined, 'NO_PLACE'), from({}, 'BUDGET_SPENT')], [['null null'], ['null null']]);
  assert.deepEqual(from({ enemy: 'medium' }, 'NO_PLACE'), ['medium null', 'small null']);
  const down = from({ enemy: 'large', friends: 'medium' }, 'NO_PLACE');
  assert.deepEqual(down, ['large medium', 'medium medium', 'small medium', 'small small']);
  assert.deepEqual(from({ enemy: 'medium', friends: 'large' }, 'BUDGET_SPENT').slice(0, 2), ['medium large', 'small large']);
});

test('a size that does not exist is named', () => {
  for (const who of ['enemy', 'friends']) {
    const { refused } = draw(supportOf({ [who]: 'huge' }), { terrain, state: blank(), tables, tries: {} });
    assert.deepEqual(refused.map(({ code, params }) => [code, params.field]), [['BAD_ORDER', `forces.${who}`]]);
  }
});
