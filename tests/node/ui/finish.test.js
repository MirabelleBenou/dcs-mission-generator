/** What « Finish… » does with the briefing of a .miz that was opened: nobody loses a text without having said so. */
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { briefing, groups } from '../../../src/core/views.js';
import { createApp } from '../../../src/ui/app.js';
import { missionToGive } from '../../../src/ui/finish.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { smallMission } from '../core/helpers.js';
import { PLACES, addSecrets, strike } from '../export/missions.js';

const tables = loadTables();
beforeEach(() => useLanguage('fr', {}));

/** The page with this mission open. */
function pageWith(state, work, terrain = PLACES) {
  const app = createApp();
  app.setTerrain(terrain);
  app.openMission(createStore(state, { terrain, tables }), work);
  return app;
}

async function give(app) {
  const { ok, state } = missionToGive(app);
  assert.ok(ok);
  return openMiz(await saveMiz(state));
}

/** A mission made here, that tells nothing of the enemy, as its file has it. */
async function ours() {
  const app = pageWith(addSecrets(strike()).state);
  app.setWork({ intel: 'none' });
  return give(app);
}

const FILE = { fileName: 'strike' };
const written = (state, texts) => createStore(state, { tables }).run('set_briefing', texts).state;
const moved = app => app.store.run('set_date_time', { startS: 3600 * 9 });

test('a file of ours comes out with its briefing to the letter, whatever the page that opens it', async () => {
  const file = await ours(), before = briefing(file);
  assert.match(before.blueTask, /La défense de l’objectif n’est pas renseignée/);
  useLanguage('en', {});
  const app = pageWith(file, FILE, null);
  assert.equal(app.work.intel, 'none', 'the level is that of the file');
  assert.deepEqual(briefing(await give(app)), before);
});

test('once it is changed, its briefing follows, in its own language and at its own level', async () => {
  const file = await ours();
  useLanguage('en', {});
  const app = pageWith(file, FILE);
  moved(app);
  const { situation, blueTask } = briefing(await give(app));
  assert.match(situation, /La mission commence à 9 h/);
  assert.match(blueTask, /La défense de l’objectif n’est pas renseignée/);
  app.setWork({ lang: 'en' });
  assert.match(briefing(await give(app)).situation, /The mission starts at 09:00/);
});

test('a single text that was changed elsewhere, and nothing is written unless the user says so', async () => {
  const file = await ours();
  for (const name of ['situation', 'blueTask', 'redTask', 'title']) {
    const app = pageWith(written(file, { [name]: 'Ordre du chef.' }), FILE), before = briefing(app.store.state);
    moved(app);
    assert.deepEqual(app.work.file.changed, [name]);
    assert.deepEqual(briefing(await give(app)), before, name);
    app.setWork({ ownBriefing: true });
    assert.match(briefing(await give(app)).situation, /La mission commence à 9 h/);
  }
});

test('a file without a briefing gets none by itself, whatever was changed, unless a mission was drawn in it', async () => {
  const { state } = strike(), without = briefing(state);
  const app = pageWith(state, FILE);
  assert.equal(app.work.file.whose, 'none');
  assert.ok(app.store.run('set_group', { groupId: groups(state).find(group => group.players).id, name: 'Renamed' }).ok);
  assert.deepEqual(briefing(await give(app)), without);
  app.setWork({ ownBriefing: true });
  assert.match(briefing(await give(app)).situation, /La mission commence à/);

  const drawIn = (page, seed) =>
    assert.ok(page.store.run('set_generator', { order: { genre: 'strike', side: 'blue', seed }, summary: { budget: 12 } }).ok);
  const drawn = pageWith(state, FILE);
  drawIn(drawn, 'A');
  assert.match(briefing(await give(drawn)).situation, /La mission commence à/);
  drawn.setWork({ ownBriefing: false });
  const refused = await give(drawn);
  assert.deepEqual(briefing(refused), without);

  const again = pageWith(refused, FILE);
  moved(again);
  assert.deepEqual(briefing(await give(again)), without, 'he did not want it the first time');
  drawIn(again, 'B');
  assert.match(briefing(await give(again)).situation, /La mission commence à/, 'another mission, another briefing');
});

test('a file that does not say its level keeps its briefing', async () => {
  const file = await ours(), { 'dcs.intel': level, ...others } = file.meta.briefing;
  assert.equal(level.text, 'none');
  const app = pageWith({ ...file, meta: { ...file.meta, briefing: others } }, FILE);
  moved(app);
  assert.deepEqual(briefing(await give(app)), briefing(file));
});

test('the briefing of somebody else stays, and the level that was chosen is found again', async () => {
  const file = await smallMission(), app = pageWith(file, FILE);
  assert.equal(missionToGive(app).state, file, 'nothing was asked: nothing is written');
  app.setWork({ intel: 'exact' });
  const again = await give(app);
  assert.deepEqual(briefing(again), briefing(file));
  assert.equal(pageWith(again, FILE).work.intel, 'exact');
});

test('a title given here is not a text of somebody else, even after the page was closed', async () => {
  const app = pageWith(await ours(), FILE);
  app.store.run('set_briefing', { title: 'Nouveau nom' });
  const kept = { ...app.work, touched: app.isTouched() }, later = pageWith(await openMiz(await saveMiz(app.store.state)), kept);
  assert.equal(later.work.file.whose, 'ours');
  later.store.run('set_date_time', { startS: 3600 * 9 });
  assert.match(briefing(await give(later)).situation, /La mission commence à 9 h/);
});
