/** The training that « Finish… » gives: in the language and at the level of the work, and the mission that is open does not move. */
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { createStore } from '../../../src/core/store.js';
import { briefing } from '../../../src/core/views.js';
import { createRandom } from '../../../src/engine/random.js';
import { createApp } from '../../../src/ui/app.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { trainingOutput, trainingToGive } from '../../../src/ui/training.js';
import { blank, orderWith, play, tables } from '../engine/mission_kit.js';
import { syria } from '../engine/syria.js';

beforeEach(() => useLanguage('fr', {}));

function pageWith(state, terrain = syria) {
  const app = createApp();
  app.setTerrain(terrain);
  app.openMission(createStore(state, { terrain, tables }));
  return app;
}
const drawn = () => play(orderWith({ seed: 'REAL-9', lang: 'fr' }), syria).after;
const wanted = { around: 'twin', easier: false, random: createRandom('chance') };

test('it is written at the level and in the language that the work has, and the mission stays as it is', async () => {
  const app = pageWith(drawn()), { state } = app.store;
  app.setWork({ intel: 'none' });
  const given = await openMiz(await saveMiz(trainingToGive(app, wanted).state));
  assert.match(briefing(given).title, /^Entraînement – /);
  assert.match(briefing(given).blueTask, /La défense de l’objectif n’est pas renseignée/);
  app.setWork({ lang: 'en' });
  assert.match(briefing(trainingToGive(app, wanted).state).title, /^Training – /);
  assert.equal(app.store.state, state);
});

test('it waits for a draw, then for the terrain', () => {
  assert.equal(trainingOutput.missing(pageWith(blank())), 'output.training.none');
  assert.equal(trainingOutput.missing(pageWith(drawn(), null)), 'output.training.terrain');
  assert.equal(trainingOutput.missing(pageWith(drawn())), undefined);
});
