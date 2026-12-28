/** What somebody types in the briefing: a line corrected, added or taken away is the same in every file, and nothing he typed is lost. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { briefing } from '../../../src/core/views.js';
import { typedCounts, writeBriefing } from '../../../src/export/briefing.js';
import { withDcsTexts } from '../../../src/export/in_dcs.js';
import { exportPackages } from '../../../src/export/packages.js';
import { exportWork } from '../../../src/export/work.js';
import { assertSound } from './checks.js';
import { joint } from './joint.js';
import { addSecrets, strike, tables } from './missions.js';

const sectionOf = ({ sections }, id) => sections.find((s) => s.id === id);
const texts = (state, id, options) => (sectionOf(writeBriefing(state, options), id)?.lines ?? []).map(({ text }) => text);
const everyLine = (state, id, options) => sectionOf(writeBriefing(state, { ...options, everyLine: true }), id);

function typing(m = strike()) {
  const store = createStore(m.state, { terrain: null, tables });
  const type = (key, text, from = '') => assert.ok(store.run('set_briefing_line', { key, text, from }).ok);
  return { store, type };
}

test('a line that is taken away is in no file, stays on the screen, and comes back', () => {
  const { store, type } = typing(),
    [line] = sectionOf(writeBriefing(store.state), 'execution').lines;
  type(line.key, '', line.written);
  assert.ok(!texts(store.state, 'execution').includes(line.text));
  const { docs } = withDcsTexts(store.state, { tables }).state,
    files = JSON.stringify([exportWork(store.state).file, exportPackages(store.state).files, docs]);
  assert.ok(!files.includes(line.text) && !files.includes(line.text.replaceAll('\u00a0', ' ')));
  const [shown] = everyLine(store.state, 'execution').lines;
  assert.deepEqual([shown.key, shown.text, shown.removed], [line.key, line.text, true]);
  type(line.key, null);
  assert.deepEqual(texts(store.state, 'execution')[0], line.text);
});

test('a section that has no line left has no title either', () => {
  const { store, type } = typing();
  for (const { key, written } of sectionOf(writeBriefing(store.state), 'frequencies').lines) type(key, '', written);
  assert.equal(sectionOf(writeBriefing(store.state), 'frequencies'), undefined);
  assert.ok(everyLine(store.state, 'frequencies').lines.every(({ removed }) => removed));
});

test('lines are added at the end of their section, in the order in which they came, and are in DCS and in Mission Plan', () => {
  const { store, type } = typing();
  for (const text of ['Silence radio.', 'Pas de tir avant le contact.']) type(everyLine(store.state, 'execution').newKey, text);
  assert.deepEqual(texts(store.state, 'execution').slice(-2), ['Silence radio.', 'Pas de tir avant le contact.']);
  const { blueTask, situation } = briefing(withDcsTexts(store.state, { tables }).state);
  assert.ok(blueTask.includes('Silence radio.\nPas de tir avant le contact.') && !situation.includes('Silence'));
  assert.ok(JSON.parse(exportWork(store.state).file.keys.briefing_state_v2).mission.objectives.includes('Silence radio.'));
  assertSound(writeBriefing(store.state), 'with lines added');
  // a tenth comes after the ninth
  for (let i = 0; i < 9; i++) type(everyLine(store.state, 'execution').newKey, `Ligne ${i}.`);
  assert.equal(texts(store.state, 'execution').at(-1), 'Ligne 8.');
});

test('a line that somebody wrote is for its language, and for its level where that matters', () => {
  const { store, type } = typing();
  type(everyLine(store.state, 'enemy').newKey, 'Un SA-8 bouge la nuit.');
  type(everyLine(store.state, 'flights').newKey, 'Plein complet.');
  assert.ok(texts(store.state, 'enemy').includes('Un SA-8 bouge la nuit.'));
  for (const options of [{ intel: 'exact' }, { intel: 'none' }, { lang: 'en' }])
    assert.ok(!texts(store.state, 'enemy', options).includes('Un SA-8 bouge la nuit.'));
  assert.ok(texts(store.state, 'flights', { intel: 'exact' }).includes('Plein complet.'));
  assert.deepEqual(typedCounts(store.state, { lang: 'fr', intel: 'known', side: 'blue' }), { fr: 2, en: 0, elsewhere: 0 });
  assert.deepEqual(typedCounts(store.state, { lang: 'fr', intel: 'exact', side: 'blue' }), { fr: 2, en: 0, elsewhere: 1 });
});

test('a corrected line whose flight left is told to nobody, and is not lost for whoever wrote it', () => {
  const m = strike(),
    { store, type } = typing(m),
    line = sectionOf(writeBriefing(store.state), 'flights').lines.find(({ text }) => text.startsWith('HIND 2'));
  type(line.key, 'HIND 2 garde ses bidons.', line.written);
  const id = Number(line.key.split('.').at(-1));
  assert.ok(store.run('delete_objects', { refs: [{ kind: 'group', id }] }).ok);
  assert.ok(!JSON.stringify(writeBriefing(store.state)).includes('bidons'));
  const gone = everyLine(store.state, 'flights').lines.find(({ key }) => key === line.key);
  assert.deepEqual([gone.text, gone.gone], ['HIND 2 garde ses bidons.', true]);
});

test('a name of the enemy in a line that was added is said; in one that nobody reads, it is not', () => {
  const { store, type } = typing(addSecrets(strike())),
    names = () => writeBriefing(store.state).warnings.filter(({ code }) => code === 'NAME_IN_TEXT').length,
    { newKey } = everyLine(store.state, 'enemy');
  type(newKey, 'Attention à Fox walk.');
  assert.equal(names(), 1);
  type(newKey, null);
  assert.equal(names(), 0);
});

test('a flight whose line was taken away is no longer in the table of the packages', () => {
  const { store, type } = typing(joint().m),
    { lines } = sectionOf(writeBriefing(store.state), 'team');
  const packed = () => exportPackages(store.state).files[0].file.team?.flights.map(({ groupName }) => groupName);
  type(lines[1].key, '', lines[1].written);
  assert.deepEqual(packed(), ['FALCON 1', 'PHANTOM 1', 'HIND 1']);
  for (const { key, written } of lines) type(key, '', written);
  assert.equal(packed(), undefined);
});

test('what a file may hold in the place of a text breaks nothing', () => {
  const m = strike(),
    { newKey } = everyLine(m.state, 'execution');
  m.corrected({ [newKey]: { text: 3, from: '' }, [newKey.replace(/\d+$/, 'x')]: { text: 'Sans numéro.', from: '' } });
  assert.ok(!JSON.stringify(writeBriefing(m.state)).includes('Sans numéro'));
  assertSound(writeBriefing(m.state, { everyLine: true }), 'odd keys');
});
