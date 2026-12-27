import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { createStore } from '../../../src/core/store.js';
import { briefing, groups } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { fileBriefing, withDcsTexts, withLevel } from '../../../src/export/in_dcs.js';
import { LEVELS } from '../../../src/export/picture.js';
import { smallMission } from '../core/helpers.js';
import { GOAL, PLACES, addSecrets, strike, tables } from './missions.js';

const plain = text => text.replace(/[\u00a0\u202f]/g, ' ');
const read = async ({ ok, state }) => {
  assert.ok(ok);
  return openMiz(await saveMiz(state));
};
const given = (state, options = {}) => read(withDcsTexts(state, { tables, terrain: PLACES, ...options }));
const linesOf = (state, options, isWanted) => writeBriefing(state, { terrain: PLACES, ...options }).sections.filter(isWanted)
  .flatMap(({ lines }) => lines.map(({ text }) => plain(text)));
const isCommon = ({ id }) => ['context', 'weather'].includes(id);

/** The usual strike, and a player who defends. */
function twoSides() {
  const m = addSecrets(strike());
  m.flight('red', 'FISHBED 1', 'MiG-21Bis', 1, [{ x: 40000, y: 160000 }], { start: 'Turning Point' });
  return m;
}

test('everybody reads where, when and in what weather; the rest is for the side of the players, at every level', async () => {
  const { state } = addSecrets(strike());
  for (const intel of LEVELS) {
    const texts = briefing(await given(state, { intel }));
    for (const line of linesOf(state, { intel }, isCommon)) assert.ok(texts.situation.includes(line), line);
    const task = linesOf(state, { intel }, section => !isCommon(section));
    assert.ok(task.length > 5);
    for (const line of task) assert.ok(texts.blueTask.includes(line) && !texts.situation.includes(line), line);
    assert.doesNotMatch(texts.situation, /objectif|ami|advers|37S|HIND/i);
    assert.equal(texts.redTask, '');
  }
  assert.equal(briefing(state).situation, '', 'the open mission is as it was');
});

test('with players on both sides, each side reads its own task', async () => {
  const { state } = twoSides(), { situation, blueTask, redTask } = briefing(await given(state));
  assert.match(blueTask, /Détruire le dépôt de carburant/);
  assert.match(redTask, /Protéger le dépôt de carburant/);
  assert.ok(blueTask.includes('HIND 1') && !blueTask.includes('FISHBED 1'));
  assert.ok(redTask.includes('FISHBED 1') && !redTask.includes('HIND 1'));
  assert.doesNotMatch(situation, /dépôt|HIND|FISHBED/);
});

test('the side that protects the objective does not find its own defence among the enemy', async () => {
  const m = twoSides(), enemyOf = task => task.match(/ENNEMI\n(.*)/)[1];
  m.objective({ group: m.vehicles('red', { x: GOAL.x + 200, y: GOAL.y }, ['Osa 9A33 ln']) });
  const taskAt = async intel => briefing(await given(m.state, { intel })).redTask;
  assert.equal(enemyOf(await taskAt('known')), 'Aucune défense antiaérienne n’est signalée.');
  assert.equal(enemyOf(await taskAt('none')), 'L’adversaire n’est pas renseigné.');
});

test('an objective that is only a place of the map is struck by one side and protected by the other', async () => {
  const m = twoSides();
  m.target({ kind: 'bridge', ...GOAL });
  const { blueTask, redTask } = briefing(await given(m.state));
  assert.match(blueTask, /Couper le pont/);
  assert.match(redTask, /Protéger le pont/);
});

test('a line that was corrected for one side is not told to the other', async () => {
  const m = twoSides(), { key, text } = writeBriefing(m.state, { terrain: PLACES }).sections.find(({ id }) => id === 'objective').lines[0];
  m.corrected({ [key]: { text: 'Brûler le dépôt.', from: text } });
  const { blueTask, redTask } = briefing(await given(m.state));
  assert.ok(blueTask.includes('Brûler le dépôt.') && !redTask.includes('Brûler'));
});

test('it tells no more of the enemy than the players may know', async () => {
  const { state } = addSecrets(strike());
  const said = async intel => briefing(await given(state, { intel })).blueTask;
  assert.equal(new Set([await said('none'), await said('known'), await said('exact')]).size, 3);
});

test('a file says whether its briefing is ours, and what it was written with', async () => {
  const { state } = strike(), of = file => { const { whose, changed } = fileBriefing(file); return [whose, changed]; };
  const ours = await given(state, { intel: 'none', lang: 'en', saidSide: 'blue' });
  assert.deepEqual(fileBriefing(ours), { whose: 'ours', changed: [], intel: 'none', lang: 'en', side: 'blue' });
  assert.deepEqual(of(state), ['none', []]);
  assert.deepEqual(of(await smallMission()), ['theirs', []]);
  assert.equal(fileBriefing(await given(state)).side, null, 'nobody said the side');
});

test('one text that was changed elsewhere is enough: the briefing is no longer ours, and it says which', async () => {
  const m = strike();
  m.state = await given(m.state);
  const fields = { situation: 'descriptionText', blueTask: 'descriptionBlueTask', redTask: 'descriptionRedTask', title: 'sortie' };
  for (const [name, field] of Object.entries(fields)) {
    const before = m.state;
    m.text(field, 'Écrit dans DCS.');
    const { whose, changed } = fileBriefing(m.state);
    assert.deepEqual([whose, changed], ['theirs', [name]]);
    m.state = before;
  }
});

test('the task of a side that has none any more goes away, but not the one that somebody else wrote', async () => {
  const store = createStore(await given(twoSides().state), { tables });
  const { id } = groups(store.state).find(({ name }) => name === 'FISHBED 1');
  assert.notEqual(briefing(store.state).redTask, '');
  assert.ok(store.run('delete_objects', { refs: [{ kind: 'group', id }] }).ok);
  assert.equal(briefing(await given(store.state)).redTask, '');

  const m = strike();
  m.state = await given(m.state);
  m.text('descriptionRedTask', 'Tenir la passe.');
  const again = await given(m.state);
  assert.equal(briefing(again).redTask, 'Tenir la passe.');
  assert.deepEqual(fileBriefing(again).changed, ['redTask'], 'it is still not ours');
});

test('a file that keeps the text of somebody else can remember the level', async () => {
  const before = await smallMission(), { whose, changed, intel } = fileBriefing(await read(withLevel(before, { tables, intel: 'none' })));
  assert.deepEqual([whose, changed, intel], ['theirs', [], 'none']);
});
