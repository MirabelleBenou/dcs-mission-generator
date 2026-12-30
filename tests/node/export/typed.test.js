/** What somebody types in the briefing: a line corrected, added or taken away is the same in every file, and nothing he typed is lost. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { briefing } from '../../../src/core/views.js';
import { linesToKeep, typedCounts, writeBriefing } from '../../../src/export/briefing.js';
import { withDcsTexts } from '../../../src/export/in_dcs.js';
import { mapPicture } from '../../../src/export/map_picture.js';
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
  assert.deepEqual([shown.key, shown.text, shown.removed], [line.key, line.text, [line.key]]);
  type(line.key, null);
  assert.deepEqual(texts(store.state, 'execution')[0], line.text);
});

/** Every text that goes out for the players, in both languages. */
const filesOf = (state) =>
  ['fr', 'en'].map((lang) => {
    const files = {
      dcs: briefing(withDcsTexts(state, { tables, lang }).state),
      work: exportWork(state, { lang }).file,
      packages: exportPackages(state, { lang }).files,
    };
    return JSON.stringify(files).replace(/[\u00a0\u202f]/g, ' ');
  });
const keyOf = (state, id, pattern, options) => sectionOf(writeBriefing(state, options), id).lines.find(({ text }) => pattern.test(text));

test('a line that is taken away in one language is taken away in both, and comes back from either', () => {
  const { store, type } = typing(),
    first = store.state,
    french = keyOf(first, 'enemy', /^Site\sSA-8/),
    english = keyOf(first, 'enemy', /^SA-8\ssite/, { lang: 'en' });
  type(english.key, 'A SAM moves at night.', english.written);
  type(french.key, '', french.written);
  const [fr, en] = filesOf(store.state);
  assert.ok(!fr.includes('Site SA-8 à') && !en.includes('SA-8 site 3') && !en.includes('A SAM moves'), 'neither ours nor his');
  const { removed, text } = everyLine(store.state, 'enemy', { lang: 'en' }).lines.find(({ key }) => key === english.key);
  assert.deepEqual([removed, text], [[french.key], 'A SAM moves at night.']);
  removed.forEach((key) => type(key, null));
  assert.ok(texts(store.state, 'enemy', { lang: 'en' }).includes('A SAM moves at night.'));
  // a text goes away, not a threat: the page says so
  type(french.key, '', french.written);
  const { threats } = JSON.parse(exportWork(store.state).file.keys.briefing_state_v2).mission;
  assert.ok(threats.sam.includes('SA-8') && mapPicture(store.state, {}).includes('SA-8'));
  assert.deepEqual(typedCounts(store.state, { lang: 'fr', intel: 'known', side: 'blue' }), { fr: 0, en: 1, elsewhere: 0 });
});

test('the order of the objective, once taken away, is not in other words in the phases; corrected, it is there as it was written', () => {
  const { store, type } = typing(),
    order = keyOf(store.state, 'objective', /^Détruire/),
    phases = () => JSON.parse(exportWork(store.state).file.keys.briefing_state_v2).phases;
  assert.deepEqual(phases().map(({ title, objective }) => [title, objective])[0], ['Frappe sur le dépôt de carburant', order.text]);
  type(order.key, 'Frapper avant midi.', order.written);
  assert.ok(phases().every(({ objective }) => objective === 'Frapper avant midi.'));
  type(order.key, '', order.written);
  assert.ok(phases().every(({ title, objective }) => objective === '' && !/dépôt/.test(title)));
  for (const files of filesOf(store.state)) assert.doesNotMatch(files, /Détruire le dépôt|Destroy the fuel/);
  // so does what is said in the place of the threats, when they are not told
  const untold = keyOf(store.state, 'enemy', /renseignée/, { intel: 'none' });
  type(untold.key, '', untold.written);
  assert.doesNotMatch(JSON.stringify(exportWork(store.state, { intel: 'none' }).file), /renseignée/);
});

test('a line that was written when the players knew more is said, on the screen and with the files, until it is written again', () => {
  const { store } = typing(),
    say = (key, text, level) => assert.ok(store.run('set_briefing_line', { key, text, level }).ok),
    of = (options) => everyLine(store.state, 'flights', options).lines.at(-1).level,
    counted = (options) =>
      [writeBriefing(store.state, options), exportWork(store.state, options)].map(
        ({ warnings }) => warnings.find(({ code }) => code === 'LINES_OF_HIGHER_LEVEL')?.params.count,
      );
  const { newKey } = everyLine(store.state, 'flights');
  say(newKey, 'Le SA-8 est au pied du pont.', 'exact');
  assert.deepEqual([of({ intel: 'exact' }), of({ intel: 'known' }), of({ intel: 'none' })], [undefined, 'exact', 'exact']);
  assert.deepEqual([counted({ intel: 'exact' }), counted({ intel: 'none' })], [[undefined, undefined], [1, 1]]);
  say(newKey, 'Le SA-8 est au pied du pont.', 'none');
  assert.deepEqual(counted({ intel: 'none' }), [undefined, undefined]);
  say(newKey, null, 'none');
  assert.deepEqual(store.state.meta.briefingLevels, {});
});

test('the sections that both sides read say it', () => {
  const { sections } = writeBriefing(strike().state);
  assert.deepEqual(sections.filter(({ isForAll }) => isForAll).map(({ id }) => id), ['context', 'weather']);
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

test('a briefing written again in the other language keeps the lines of its author, where that language has none of his', () => {
  const { store, type } = typing();
  const french = keyOf(store.state, 'enemy', /^Site SA-8\s/), { newKey } = everyLine(store.state, 'enemy', { lang: 'fr' });
  type(french.key, 'Un site bouge la nuit.', french.written);
  type(newKey, 'Rendez-vous au point 2.');
  const told = { lang: 'fr', intel: 'known', side: 'blue' }, kept = linesToKeep(store.state, told, 'en');
  assert.deepEqual(kept.map(({ text }) => text), ['Un site bouge la nuit.', 'Rendez-vous au point 2.']);
  assert.ok(kept.every(({ key }) => key.startsWith('en.')) && /^SA-8/.test(kept[0].from) && kept[1].from === '');
  kept.forEach(({ key, text, from }) => type(key, text, from));
  const now = everyLine(store.state, 'enemy', { lang: 'en' }).lines;
  assert.ok(kept.every(({ text }) => now.some((line) => line.text === text && !line.stale)));
  assert.deepEqual(linesToKeep(store.state, told, 'en'), [], 'a second time, he has them already');
});
