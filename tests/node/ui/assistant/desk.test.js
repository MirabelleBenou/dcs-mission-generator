/** What goes on between the user and the assistant: nothing changes without « Apply », and the key is nowhere but in its header. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveMiz } from '../../../../src/core/miz.js';
import { createStore } from '../../../../src/core/store.js';
import { groupById, groups, weather } from '../../../../src/core/views.js';
import { exportWork } from '../../../../src/export/work.js';
import { createApp } from '../../../../src/ui/app.js';
import { createChoices } from '../../../../src/ui/assistant/choices.js';
import { createDesk } from '../../../../src/ui/assistant/desk.js';
import { createKeyring } from '../../../../src/ui/assistant/key.js';
import { KEY, TANKS, answer, change, blankDraft, fakeFetch, freshState, syria, tables, use, words } from './kit.js';

const RAIN = { op: 'set_weather', input: { mode: 'simple', sky: 'rain' } };
const proposes = (...operations) => [answer(use('change_mission', { operations })), answer(words('C’est fait.'))];

/** What a browser keeps. */
function storage(kept = {}) {
  const setItem = (key, value) => { kept[key] = String(value); }, removeItem = (key) => { delete kept[key]; };
  return { kept, getItem: (key) => kept[key] ?? null, setItem, removeItem };
}

/** A desk on a mission that has a group of tanks, with a service that gives these answers. */
function deskOn(answers, { state = change(blankDraft(), [TANKS.op, TANKS.input]).draft.state, kept = storage() } = {}) {
  const app = createApp(), fetch = fakeFetch(...answers), keyring = createKeyring(kept), shown = [], applied = [];
  app.setTerrain(syria);
  if (state) app.openMission(createStore(state, { terrain: syria, tables }));
  const desk = createDesk(app, { keyring, choices: createChoices(kept), fetch, terrainReady: async () => {}, pause: async () => {},
    wait: async () => {}, freshState, show: (draft) => shown.push(draft), onApplied: (before) => applied.push(before) });
  keyring.take(KEY, false);
  return { app, desk, keyring, kept, sent: fetch.sent, shown, applied };
}

test('a proposal changes nothing until « Apply », which is one step of undo', async () => {
  const { app, desk, applied } = deskOn(proposes(TANKS, RAIN)), { state } = app.store;
  await desk.ask('Des chars et la pluie.');
  assert.equal(app.store.state, state, 'the mission has not moved');
  assert.deepEqual([app.store.canUndo, app.isTouched(), desk.isWaiting], [false, false, true]);
  assert.equal(groups(app.draft.store.state).length, 2, 'the map has the draft to show');
  assert.equal(desk.thread.at(-1).status, 'waiting');
  desk.apply();
  assert.deepEqual([groups(app.store.state).length, weather(app.store.state).preset], [2, 'RainyPreset1']);
  assert.equal(app.store.undoLabel, 'op.assistant');
  assert.deepEqual([app.draft, desk.isWaiting, desk.thread.at(-1).status, applied], [null, false, 'applied', [state]]);
  app.store.undo();
  assert.equal(app.store.state, state);
  assert.equal(app.store.canUndo, false);
});

test('« Drop » leaves the mission as it was, and he is told at the next request', async () => {
  const { app, desk, sent } = deskOn([...proposes(RAIN), answer(words('D’accord.'))]), { state } = app.store;
  await desk.ask('La pluie.');
  desk.drop();
  assert.deepEqual([app.store.state === state, app.draft, desk.thread.at(-1).status], [true, null, 'dropped']);
  await desk.ask('Autre chose.');
  assert.match(sent.at(-1).json.messages.at(-1).content[0].text, /^\[The person dropped your last proposal/);
});

test('an answer to a proposal goes on from it, and « Apply » takes both', async () => {
  const { app, desk } = deskOn([...proposes(RAIN), ...proposes({ op: 'set_unit', input: { unitId: 1, type: 'T-72B' } })]);
  await desk.ask('La pluie.');
  await desk.ask('Et un T-72.');
  assert.deepEqual(desk.thread.filter(({ proposal }) => proposal).map(({ status }) => status), ['old', 'waiting']);
  desk.apply();
  assert.deepEqual([weather(app.store.state).preset, groupById(app.store.state, 1).units[0].type], ['RainyPreset1', 'T-72B']);
});

test('with no mission open, a draw starts one when it is applied, and not before', async () => {
  const draws = answer(use('draw_mission', { genre: 'strike', date: '2006-03-04' }));
  const { app, desk } = deskOn([draws, answer(words('Voilà.'))], { state: null });
  await desk.ask('Une mission pour ce soir.');
  assert.equal(app.store, null);
  assert.ok(app.draft);
  desk.apply();
  assert.ok(app.store.state.meta.generator && app.store.canUndo);
  app.store.undo();
  assert.equal(groups(app.store.state).length, 0);
});

test('the mission changes by hand under a proposal: it follows, or it says that it no longer holds', async () => {
  const { app, desk } = deskOn([...proposes({ op: 'set_unit', input: { unitId: 1, type: 'T-72B' } }), ...proposes(RAIN)]);
  await desk.ask('Un T-72.');
  app.store.run('set_briefing', { title: 'À la main' }, 'op.title');
  assert.deepEqual([desk.isWaiting, app.draft.base === app.store.state], [true, true]);
  app.store.run('delete_objects', { refs: [{ kind: 'group', id: 1 }] }, 'op.delete');
  assert.deepEqual([desk.isWaiting, app.draft, desk.thread.at(-1).status], [false, null, 'lost']);
  assert.ok(desk.thread.at(-1).why);
  await desk.ask('La pluie.');
  app.closeMission();
  assert.deepEqual([app.draft, desk.isWaiting], [null, false]);
});

test('with no mission open, another map takes the proposal away: it was drawn on this one', async () => {
  const { app, desk } = deskOn([answer(use('draw_mission', { genre: 'strike' })), answer(words('Voilà.'))], { state: null });
  await desk.ask('Une frappe.');
  app.setTerrain(syria);
  assert.ok(desk.isWaiting, 'the same map');
  app.setTerrain(null);
  assert.deepEqual([desk.isWaiting, app.draft], [false, null]);
});

test('what breaks or is stopped leaves the proposal that waits, and can be asked again', async () => {
  const { app, desk, sent } = deskOn([...proposes(RAIN), { status: 401 }, answer(words('Ah.'))]);
  await desk.ask('La pluie.');
  const { draft } = app;
  await desk.ask('Plus de pluie.');
  assert.deepEqual([desk.thread.at(-1).code, app.draft === draft, desk.working], ['BAD_KEY', true, null]);
  await desk.retry(desk.thread.at(-1));
  assert.deepEqual(desk.thread.map(({ kind }) => kind), ['ask', 'answer', 'ask', 'answer']);
  assert.equal(sent.length, 4);
});

test('by copy and paste: the same draft, the same card, and nothing goes out', async () => {
  const { app, desk, sent } = deskOn([]), { state } = app.store;
  await desk.prepare('La pluie.');
  const { kind, text } = desk.thread.at(-1);
  assert.ok(kind === 'paste' && text.includes('La pluie.') && text.includes('set_weather {'));
  assert.ok(desk.paste('Je ne sais pas.').length > 0, 'says why');
  assert.equal(desk.paste(`Voici : ${JSON.stringify({ say: 'Il pleut.', operations: [RAIN] })}`), '');
  assert.deepEqual([app.store.state === state, desk.isWaiting, desk.thread.at(-1).say], [true, true, 'Il pleut.']);
  desk.apply();
  assert.equal(weather(app.store.state).preset, 'RainyPreset1');
  assert.equal(sent.length, 0);
});

test('nothing goes out as long as nothing is sent', async () => {
  const { app, desk, sent } = deskOn([]);
  app.store.run('set_briefing', { title: 'x' }, 'op.title');
  desk.drop();
  desk.forget();
  assert.equal(sent.length, 0);
});

// ---- the key

test('the key is in the header of the service, and nowhere else', async () => {
  const errors = ['BAD_REQUEST'], { app, desk, kept, sent } = deskOn([...proposes(TANKS, RAIN),
    { status: 400, body: { error: { message: `bad key ${KEY}` } } }]);
  await desk.ask(`Des chars.`);
  desk.apply();
  await desk.ask('Et puis ?');
  assert.deepEqual(desk.thread.filter(({ kind }) => kind === 'error').map(({ code }) => code), errors);
  for (const { address, body, headers } of sent) {
    assert.equal(new URL(address).origin, 'https://api.anthropic.com');
    assert.ok(!body.includes(KEY) && !address.includes(KEY));
    assert.deepEqual(Object.keys(headers).filter((name) => headers[name].includes(KEY)), ['x-api-key']);
  }
  const bytes = await saveMiz(app.store.state), { file } = exportWork(app.store.state, { intel: 'exact', side: 'blue', lang: 'fr',
    terrain: syria, seed: 's', createdAt: '2027-01-01T00:00:00Z' });
  const out = { thread: JSON.stringify(desk.thread), kept: JSON.stringify(kept.kept), work: JSON.stringify(file), meta: JSON.stringify(
    app.store.state.meta), app: JSON.stringify(Object.keys(app)), miz: Buffer.from(bytes).toString('latin1') };
  for (const [what, text] of Object.entries(out)) assert.ok(!text.includes(KEY) && !text.includes(KEY.slice(10)), what);
});

test('it is kept on the device only when it is asked, and goes away at a touch', () => {
  const kept = storage(), ring = createKeyring(kept);
  assert.ok(ring.take(` ${KEY}\n`, false) && ring.has() && !ring.isKept());
  assert.deepEqual(kept.kept, {});
  assert.equal(createKeyring(kept).has(), false, 'the next page does not have it');
  assert.ok(ring.take(KEY, true) && ring.isKept());
  assert.equal(createKeyring(kept).read(), KEY);
  ring.forget();
  assert.deepEqual([ring.has(), ring.read(), kept.kept], [false, null, {}]);
  for (const wrong of ['', 'hello', 'sk-ant-', `${KEY}é`, 'sk-ant-api03 with spaces in the middle of it'])
    assert.equal(ring.take(wrong, true), false);
  const refuses = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
  const poor = createKeyring(refuses);
  assert.ok(poor.take(KEY, true) && poor.has() && !poor.isKept(), 'a browser that keeps nothing');
});

test('what the device remembers of the choices is checked', () => {
  const kept = storage({ assistant_v1: '{"way":"paste","model":"gpt","limit":7}' });
  assert.deepEqual(createChoices(kept).get(), { way: 'paste', model: 'claude-sonnet-5-6', limit: 0.5 });
  assert.equal(createChoices(storage({ assistant_v1: 'x' })).get().way, 'key');
});
