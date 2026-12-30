/** The same flights and another enemy. The heart of it: nothing of the real mission can be read in the file of its training. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { withMeta } from '../../../src/core/state.js';
import { createStore } from '../../../src/core/store.js';
import { briefing, clock, groups, rawGroup, weather } from '../../../src/core/views.js';
import { storedEntry } from '../../../src/core/zip.js';
import { GENRES } from '../../../src/engine/genres.js';
import { createRandom, pick } from '../../../src/engine/random.js';
import { trainingFrom } from '../../../src/engine/training.js';
import { withDcsTexts } from '../../../src/export/in_dcs.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { textsOf, placesIn, toldIn, wordsIn } from './leaks.js';
import { STAYS, livedIn } from './lived_in.js';
import { EVERYTHING, inSlot, judged, orderWith, play, tables } from './mission_kit.js';
import { syria } from './syria.js';

const ON_AIRFIELD_M = 3000;
const DRAWS = Number(process.env.MG_DRAWS || 1);
const HINDS = { type: 'Mi-24P', count: 4 };
const FOUR = [HINDS, { type: 'Mirage-F1CE', count: 2, role: 'cap', crew: 'ai' }, { type: 'F-4E-45MC', count: 2, role: 'strike' },
  { type: 'F-16C_50', count: 2, role: 'sead' }];
const context = { terrain: syria, tables };
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const objectiveOf = (state) => state.meta.generator.summary.objective;
const flightNames = (state) => groups(state).filter((g) => g.meta?.role === 'flight').map((g) => g.name);
const realOrder = (changes = {}) => orderWith({ period: 'modern', sessionMin: 90, seed: 'REAL-7', lang: 'fr',
  players: { flights: FOUR }, ...changes });
const real = (changes = {}) => play(realOrder(changes), syria).after;
/** As « Sauvegarder… » gives it: with its briefing in it. */
const fileOf = async (state, intel = 'known') => {
  const written = withDcsTexts(state, { tables, terrain: syria, lang: 'fr', intel });
  assert.ok(written.ok, JSON.stringify(written.error));
  return saveMiz(written.state);
};
const train = (state, wanted = {}) => {
  const made = trainingFrom(state, { ...context, random: createRandom('chance'), ...wanted });
  assert.ok(made.state, JSON.stringify(made.problem));
  return made;
};

test('nothing of the real mission is in the file of its training: no place, no name, no seed', async () => {
  for (const genre of Object.keys(GENRES)) for (let i = 0; i < 2 * DRAWS; i++) {
    const mission = real({ genre, seed: `REAL-${i}`, side: i % 2 ? 'red' : 'blue', extras: EVERYTHING });
    const spared = flightNames(mission);
    const secrets = { places: placesIn(mission, { spared }), words: wordsIn(mission, { spared }) };
    assert.ok(toldIn(await textsOf(await saveMiz(mission)), secrets).length > 50, 'the search finds the real one in its own file');
    for (const around of ['same', 'twin']) {
      const { state } = train(mission, { around, random: createRandom('chance', genre, i) });
      const away = distance(objectiveOf(mission), objectiveOf(state));
      // the same runway is the same runway: around it, only what stands on the map itself may be alike
      const isSameTarget = away < 1 && state.meta.generator.summary.success.targetId !== undefined;
      const isHidden = (p) => !isSameTarget || distance(p, objectiveOf(mission)) > ON_AIRFIELD_M;
      const hidden = { ...secrets, places: secrets.places.filter(isHidden) };
      for (const intel of ['known', 'exact']) {
        assert.deepEqual(toldIn(await textsOf(await fileOf(state, intel)), hidden), [], `${genre} ${i} ${around} ${Math.round(away)}`);
      }
      assert.ok(around === 'same' ? away < 10000 : away >= 5000 && away <= 40000, `${genre} ${i} ${around}: ${Math.round(away)} m`);
    }
  }
});

test('nor what somebody wrote, drew or renamed; what he placed himself stays, and both are said', async () => {
  for (const genre of Object.keys(GENRES)) for (const around of ['same', 'twin']) {
    const lived = await livedIn(real({ genre, seed: `LIVED-${around}` })), { state: mission } = lived;
    const spared = flightNames(mission), stays = [...STAYS.groups, STAYS.zone];
    const secrets = { places: [...placesIn(mission, { spared, stays }), ...lived.places],
      words: wordsIn(mission, { spared, stays, more: lived.words }) };
    const inReal = toldIn(await textsOf(await saveMiz(mission)), secrets);
    lived.words.forEach((word) => assert.ok(inReal.some((line) => line.endsWith(word)), `${word} is in the file of the real one`));

    const { state, stays: kept, left } = train(mission, { around });
    assert.deepEqual(toldIn(await textsOf(await fileOf(state, 'exact')), secrets), [], `${genre} ${around}`);
    const his = { groups: STAYS.groups, zones: 1, scripts: [STAYS.script], triggers: 1, targets: [], aim: null, aiming: [],
      radios: [], numbered: [], files: 0 };
    assert.deepEqual(kept, his, genre);
    const { sentences, ...others } = left;
    assert.ok(sentences > 0);
    assert.deepEqual(others, { aim: null, radios: 0, triggers: 3, goals: 1, scripts: ['veille.lua'], touched: 1, drawings: 2, files: 3 });
  }
});
