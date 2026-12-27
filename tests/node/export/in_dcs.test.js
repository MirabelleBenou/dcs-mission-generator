import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { briefing } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { whoseTexts, withDcsTexts } from '../../../src/export/in_dcs.js';
import { smallMission } from '../core/helpers.js';
import { PLACES, addSecrets, strike, tables } from './missions.js';

const plain = text => text.replace(/[\u00a0\u202f]/g, ' ');
const given = async (state, options = {}) => {
  const { ok, state: written } = withDcsTexts(state, { tables, terrain: PLACES, ...options });
  assert.ok(ok);
  return openMiz(await saveMiz(written));
};

test('the file says the briefing: the situation to everybody, the rest to the side of the players', async () => {
  const { state } = addSecrets(strike()), options = { terrain: PLACES }, texts = briefing(await given(state));
  const { sections } = writeBriefing(state, options);
  const linesOf = ids => sections.filter(({ id }) => ids.includes(id)).flatMap(({ lines }) => lines.map(({ text }) => plain(text)));
  for (const line of linesOf(['situation', 'weather'])) assert.ok(texts.situation.includes(line), line);
  const task = linesOf(['enemy', 'objective', 'execution', 'flights', 'timings', 'frequencies']);
  assert.ok(task.length > 5);
  for (const line of task) assert.ok(texts.blueTask.includes(line) && !texts.situation.includes(line), line);
  assert.equal(texts.redTask, '');
  assert.equal(briefing(state).situation, '', 'the open mission is as it was');
});

test('it tells no more of the enemy than the players may know, and takes the corrections', async () => {
  const { state } = addSecrets(strike());
  const said = async intel => briefing(await given(state, { intel })).blueTask;
  assert.equal(new Set([await said('none'), await said('known'), await said('exact')]).size, 3);
  const { key, text } = writeBriefing(state, { terrain: PLACES }).sections.find(({ id }) => id === 'enemy').lines[0];
  const corrected = { ...state, meta: { ...state.meta, briefing: { [key]: { text: 'Rien à craindre.', from: text } } } };
  assert.match(briefing(await given(corrected)).blueTask, /Rien à craindre\./);
});

test('a file says whose text it has: ours is written again, that of somebody else is not taken for ours', async () => {
  const { state } = strike(), once = await given(state);
  assert.deepEqual([whoseTexts(state), whoseTexts(once), whoseTexts(await smallMission())], ['none', 'ours', 'theirs']);
  const again = withDcsTexts(once, { tables, terrain: PLACES });
  assert.deepEqual(briefing(again.state), briefing(once));
});
