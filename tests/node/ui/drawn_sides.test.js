/** With players on both sides, what is drawn for one never reaches the other, in any of the files; and who it is for is written once. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { beforeEach, test } from 'node:test';
import { get, list } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { withMeta } from '../../../src/core/state.js';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { MAP_KEY, dcsMaps } from '../../../src/export/in_dcs.js';
import { exportLayers } from '../../../src/export/layers.js';
import { exportPackages } from '../../../src/export/packages.js';
import { toLatLon } from '../../../src/export/projection.js';
import { exportWork } from '../../../src/export/work.js';
import { createApp } from '../../../src/ui/app.js';
import { missionToGive } from '../../../src/ui/finish.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { sidedLayers } from '../../../src/ui/layer_sides.js';
import { whoSees } from '../../../src/ui/panels/briefing/drawings.js';
import { f10Drawings } from '../../../src/export/f10.js';
import { toldWith } from '../../../src/ui/told.js';
import { GOAL, PLACES, ROUTE, strike } from '../export/missions.js';

const tables = loadTables();
beforeEach(() => useLanguage('fr', JSON.parse(fs.readFileSync('src/i18n/fr.json', 'utf8'))));

const text = words => ({ id: words, type: 'text', name: '', text: words, fg: '#112233', bg: '#ffffff', size: 40,
  ...toLatLon('Syria', { x: GOAL.x + 3000, y: GOAL.y + 2000 }) });
const layer = (id, words, more) => ({ id, name: `Calque ${id}`, visible: true, source: { kind: 'drawn', file: '' }, items: [text(words)],
  ...more });
const WORDS = { blue: 'POUR LES BLEUS', red: 'POUR LES ROUGES', all: 'POUR TOUS', nobody: 'POUR PERSONNE' };
const said = Object.entries(WORDS).map(([to, words]) => layer(to, words, { to }));

/** The mission of the tests: `reds` aircraft of players against four blue ones. */
function mission(reds, layers) {
  const m = strike();
  if (reds) m.flight('red', 'KRASNY', 'Mi-24P', reds, ROUTE);
  return withMeta(m.state, { drawings: layers, briefing: { [MAP_KEY]: { text: 'yes', from: '' } } });
}
function page(state, work) {
  const app = createApp();
  app.setTerrain(PLACES);
  app.openMission(createStore(state, { terrain: PLACES, tables }), work);
  return app;
}
/** The words that each file has, the .miz by the layer of the F10 map that shows them. */
function wordsIn(app) {
  const { state } = missionToGive(app), told = toldWith(app), files = {};
  for (const one of list(get(state.docs.mission.root, 'drawings', 'layers'))) files[`F10 ${get(one, 'name')}`] = list(get(one, 'objects'))
    .map(object => get(object, 'text'));
  Object.assign(files, dcsMaps(state, told));
  for (const [name, write] of Object.entries({ work: exportWork, layers: exportLayers, packages: exportPackages })) {
    for (const side of ['blue', 'red']) files[`${name} ${side}`] = write(app.store.state, { ...told, side });
  }
  const all = [...Object.values(WORDS), 'SANS CHOIX'], wordsOf = file => all.filter(words => JSON.stringify(file)?.includes(words));
  return Object.fromEntries(Object.entries(files).map(([name, file]) => [name, wordsOf(file)]));
}
const [BLUE, RED, ALL] = [WORDS.blue, WORDS.red, WORDS.all];
const EACH_TO_ITS_OWN = {
  'F10 Red': [RED], 'F10 Blue': [BLUE], 'F10 Neutral': [], 'F10 Common': [ALL], 'F10 Author': [],
  blue: [BLUE, ALL], red: [RED, ALL],
  'work blue': [BLUE, ALL], 'work red': [RED, ALL],
  'layers blue': [BLUE, ALL], 'layers red': [RED, ALL],
  'packages blue': [], 'packages red': [],
};

const CASES = [[1, 'more blue players than red ones'], [4, 'as many on both sides'], [4, 'the red side chosen in the settings']];
for (const [reds, what] of CASES) {
  test(`${what}: each file has what is for its side and for all, and nothing else`, () => {
    const app = page(mission(reds, [...said, layer('none', 'SANS CHOIX')]));
    if (what.includes('settings')) app.setWork({ side: 'red' });
    assert.deepEqual(wordsIn(app), EACH_TO_ITS_OWN);
  });
}

test('a layer is born for the only side that plays; with two sides, or none that is known, it waits for a choice', () => {
  const born = (reds, work = {}, state = mission(reds, [])) => {
    const app = page(state);
    app.setWork(work);
    return sidedLayers(app, [layer('new', 'A')])[0].to;
  };
  assert.deepEqual([born(0), born(1), born(4), born(4, { side: 'red' })], ['blue', null, null, null]);
  assert.equal(born(0, { side: 'red' }), 'blue', 'the players that are there, not the setting');
  const kept = sidedLayers(page(mission(0, said)), said.map(({ to, ...one }) => one));
  assert.deepEqual(kept.map(({ to }) => to), ['blue', 'red', 'all', 'nobody'], 'the Route Planner forgets it: we do not');
});

test('a copy is for whom its layer was for', () => {
  const app = page(mission(0, [...said, layer('none', 'X', { to: null })])), { drawings } = app.store.state.meta;
  const copyOf = id => sidedLayers(app, [...drawings, layer('copy', 'X')], id).at(-1).to;
  assert.deepEqual([...Object.keys(WORDS), 'none', 'unknown', null].map(copyOf), ['blue', 'red', 'all', 'nobody', null, 'blue', 'blue']);
});

test('a file that somebody changed by hand never opens a layer, and never stops the next stroke', () => {
  const sidesWith = (...sides) => {
    const app = page(mission(0, sides.map(to => layer('twin', 'A', { to })))), { drawings } = app.store.state.meta;
    const drawn = drawings.map(({ to, ...one }) => one);
    assert.ok(app.store.run('set_drawings', { layers: sidedLayers(app, [...drawn, layer('new', 'B')]) }).ok, String(sides));
    return app.store.state.meta.drawings.map(({ to }) => to);
  };
  for (const [one, other, both] of [['nobody', 'all', 'nobody'], ['blue', 'all', 'blue'], ['blue', 'red', 'nobody'], [null, 'red', null]]) {
    assert.deepEqual(sidesWith(one, other), [both, both, 'blue']);
    assert.deepEqual(sidesWith(other, one), [both, both, 'blue']);
  }
  for (const wrong of ['neutrals', 5, '', {}]) assert.deepEqual(sidesWith(wrong), ['nobody', 'blue']);
});

test('neither the setting of the side nor a flight that comes later sends a layer to the other side', () => {
  const app = page(mission(0, [layer('a', WORDS.blue)])), before = wordsIn(app);
  assert.deepEqual([before['F10 Blue'], before.blue], [[WORDS.blue], [WORDS.blue]]);
  app.setWork({ side: 'red' });
  assert.deepEqual([wordsIn(app)['F10 Blue'], wordsIn(app)['F10 Red']], [[WORDS.blue], []]);
});

test('an old mission has its side written once: the players that it had when it was opened', async () => {
  const sidesOf = app => app.store.state.meta.drawings.map(({ to }) => to);
  const old = [layer('a', 'A'), layer('b', 'B', { visible: false }), layer('c', 'C', { source: { kind: 'combatflite', file: 'a.cf' } })];
  assert.deepEqual(sidesOf(page(mission(0, old))), ['blue', null, null]);
  assert.deepEqual(sidesOf(page(mission(1, old))), [null, null, null]);
  // the file that nobody touched is still the same, and the work that the device keeps does not guess again
  const file = await openMiz(await saveMiz(mission(0, old))), app = page(file, { fileName: 'old' });
  assert.ok(!app.isTouched() && !app.store.canUndo);
  assert.equal(missionToGive(app).state, file);
  assert.equal(app.stateToWrite(), file);
  app.setWork({ side: 'red' });
  const later = page(await openMiz(await saveMiz(app.stateToWrite())), app.work);
  assert.deepEqual(sidesOf(later), ['blue', null, null]);
  assert.ok(later.store.run('show_drawings', { layerId: 'b', to: 'nobody' }).ok);
  const again = page(await openMiz(await saveMiz(later.stateToWrite())), { side: 'red' });
  assert.deepEqual(sidesOf(again), ['blue', 'nobody', null], 'from then on, the file says it');
});

test('the page counts what goes, to whom, and what stays', () => {
  assert.equal(whoSees(f10Drawings(mission(0, said))), '1 pour les bleus, 1 pour les rouges, 1 pour tous, 1 reste ici');
  assert.equal(whoSees(f10Drawings(mission(0, []))), 'rien à donner');
});
