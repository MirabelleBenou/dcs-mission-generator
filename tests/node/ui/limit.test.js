/** The hour by which the men of a transport have to be on the ground: everybody who tells it reads it in the mission as it is. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { before, beforeEach, test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { sentencesOf } from '../../../src/core/triggers/ours.js';
import { clock, groups } from '../../../src/core/views.js';
import { createRandom } from '../../../src/engine/random.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { storyOf } from '../../../src/export/story.js';
import { createApp } from '../../../src/ui/app.js';
import { missionSummary } from '../../../src/ui/assistant/summary.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { limitText } from '../../../src/ui/late.js';
import { sheetOf } from '../../../src/ui/panels/briefing/sheet.js';
import { textOf } from '../../../src/ui/panels/triggers/words.js';
import { trainingToGive } from '../../../src/ui/training.js';
import { reasonsNow, whyText } from '../../../src/ui/why.js';
import { hourText } from '../../../src/ui/words.js';
import { flatland } from '../engine/flatland.js';
import { orderWith, play } from '../engine/mission_kit.js';

const tables = loadTables(), texts = Object.fromEntries(['fr', 'en'].map(lang => [lang,
  JSON.parse(fs.readFileSync(`src/i18n/${lang}.json`, 'utf8'))]));
const HIPS = { type: 'Mi-8MT', count: 2 }, WORDS = { fr: 'avant', en: 'before' };
const HOUR = 3600;
const DRAWN = { alone: [HIPS], team: [HIPS, HIPS], mixed: [HIPS, { ...HIPS, crew: 'ai', role: 'transport' }] };
const stores = {};

/** The library of the map is only in the page: here it writes any place the same, for what is read is the hours. */
const MAP = { state: () => ({ theatre: 'Syria' }), dcsToLl: () => ({ lat: 36, lon: 38 }), toMGRS: () => '37S CA 00000 00000' };

before(() => Object.assign(globalThis, { RPMM: MAP, L: { latLng: (lat, lng) => ({ lat, lng }) } }));
before(() => Object.entries(DRAWN).forEach(([name, flights]) => {
  const { after } = play(orderWith({ genre: 'transport', players: { flights }, seed: 'hl', side: 'red', difficulty: 'hard',
    form: { genre: 'transport', side: 'red', difficulty: 'hard', flights } }), flatland);
  stores[name] = after;
}));
beforeEach(() => useLanguage('fr', texts.fr));

const pageWith = state => {
  const app = createApp();
  app.setTerrain(flatland);
  app.openMission(createStore(state, { terrain: flatland, tables }));
  return app;
};
const does = (app, op, input) => assert.ok(app.store.run(op, input).ok, op);
const liftOf = state => state.meta.generator.summary.lift;

/** Every hour that a text gives after « avant », or « before ». */
function hoursIn(text, lang) {
  const hours = new RegExp(`\\b${WORDS[lang]} (\\d\\d?) ?[:h] ?(\\d\\d)`, 'g');
  return [...text.replace(/[\u00a0\u202f]/g, ' ').matchAll(hours)].map(([, hour, minutes]) => `${hour.padStart(2, '0')}:${minutes}`);
}

/** The hours of the limit in each place that tells it, by its name: one at least, or nobody would know it. */
function told(state, lang) {
  useLanguage(lang, texts[lang]);
  const app = pageWith(state), { side } = state.meta.generator.order, { summary } = state.meta.generator, all = groups(state);
  const reasonsOf = (group, why) => reasonsNow(app.store, group, why).map(whyText).join('\n');
  const limited = sentencesOf(state, tables).filter(({ values }) => values.beforeS);
  const { lastDraw } = missionSummary({ state, terrain: flatland, tables, english: texts.en });
  const places = [['the result', `${WORDS[lang]} ${hourText(clock(state).startS + storyOf(state, all, side).byS)}`],
    ['the draw', reasonsOf(null, summary.objective.why)],
    ['the assistant', lastDraw && `${WORDS[lang]} ${lastDraw.transport.menDownBefore}`],
    ['the briefing', JSON.stringify(
      writeBriefing(state, { intel: 'known', lang, tables, terrain: flatland, seed: 'x' }).sections)],
    ['the sheet', JSON.stringify(sheetOf(app))],
    ...all.filter(({ meta }) => meta?.why?.some(({ code }) => code === 'MEN_IN_TIME'))
      .map(group => [group.name, reasonsOf(group, group.meta.why)]),
    ...limited.map(sentence => [`sentence ${sentence.id}`, textOf(state, sentence)])].filter(([, text]) => text);
  assert.ok(limited.length, 'a sentence holds it');
  assert.equal(Boolean(lastDraw), Boolean(state.meta.generator.order.form), 'the assistant reads the draw of the page');
  return places.map(([place, text]) => [place, hoursIn(text, lang)]);
}

/** All of them say this one hour. */
function sayOnly(state, seconds) {
  const hour = hourText(clock(state).startS + seconds);
  for (const lang of ['fr', 'en']) for (const [place, hours] of told(state, lang))
    assert.deepEqual([place, [...new Set(hours)]], [place, [hour]], lang);
}

for (const name of Object.keys(DRAWN)) {
  test(`${name}: another hour of the mission, and everybody tells the same limit, in the training too`, () => {
    const app = pageWith(stores[name]), { byS } = liftOf(app.store.state), was = clock(app.store.state).startS;
    sayOnly(app.store.state, byS);
    for (const startS of [was + 2 * HOUR, 5 * HOUR + 2400]) {
      does(app, 'set_date_time', { startS });
      assert.equal(clock(app.store.state).startS, startS);
      sayOnly(app.store.state, byS);
      const { state } = trainingToGive(app, { around: 'twin', easier: false, random: createRandom('limit') });
      assert.equal(clock(state).startS, startS);
      sayOnly(state, liftOf(state).byS);
    }
  });
}

test('a limit that somebody changes in the sentence is the one that everybody tells, and H does not move it', () => {
  const app = pageWith(stores.alone), [{ id }] = sentencesOf(app.store.state, tables), { byS } = liftOf(app.store.state);
  const hour = hourText(clock(app.store.state).startS + byS);
  assert.equal(limitText(app.store.state), `Recaler décale aussi l’heure limite des hommes, ${hour}.`);
  does(app, 'set_trigger', { sentenceId: id, values: { beforeS: byS + 1200 } });
  sayOnly(app.store.state, byS + 1200);
  useLanguage('fr', texts.fr);
  assert.equal(limitText(app.store.state), '');
  does(app, 'set_trigger', { sentenceId: id, values: { beforeS: null } });
  useLanguage('fr', texts.fr);
  const without = textOf(app.store.state, sentencesOf(app.store.state, tables)[0]);
  assert.ok(without.includes('Une fois tous les groupes à terre, afficher'), without);
});

test('the patrol that comes after the limit follows the hour of the mission', () => {
  const app = pageWith(stores.alone), hoursOf = () => groups(app.store.state).flatMap(group => (
    reasonsNow(app.store, group, group.meta?.why ?? []).flatMap(({ code, params }) => (code === 'COMES_TOO_LATE' ? [params.atS] : []))));
  const { lateS } = liftOf(app.store.state), { startS } = clock(app.store.state), before = hoursOf();
  assert.deepEqual(before, [startS + lateS]);
  does(app, 'set_date_time', { startS: startS + HOUR });
  assert.deepEqual(hoursOf(), [startS + HOUR + lateS]);
});

test('the men are told with the place where they wait, and without one on a map that names nothing there', () => {
  const { why } = stores.alone.meta.generator.summary.objective, { code, params } = why.find(reason => reason.code === 'MEN_GET_OFF');
  const from = { code, params: { ...params, place: 'Sanliurfa', distanceM: 4000, headingDeg: 0 } };
  assert.equal(whyText(from), '16 hommes, pris à 4 km au nord de Sanliurfa, descendent ici, en 2 groupes');
  assert.equal(whyText({ code, params: { men: 8, groups: 1 } }), '8 hommes descendent ici, en un groupe');
});
