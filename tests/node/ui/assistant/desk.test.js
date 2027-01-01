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
import { KEY, TANKS, answer, change, blankDraft, fakeFetch, freshState, run, syria, tables, use, words } from './kit.js';

const RAIN = { op: 'set_weather', input: { mode: 'simple', sky: 'rain' } };
const proposes = (...operations) => [answer(use('change_mission', { operations })), answer(words('C’est fait.'))];

/** What a browser keeps. */
function storage(kept = {}) {
  const setItem = (key, value) => { kept[key] = String(value); }, removeItem = (key) => { delete kept[key]; };
  return { kept, getItem: (key) => kept[key] ?? null, setItem, removeItem };
}

/** A desk on a mission that has a group of tanks, with a service that gives these answers. */
function deskOn(answers, { state = change(blankDraft(), [TANKS.op, TANKS.input]).draft.state, kept = storage(),
  pause = async () => {} } = {}) {
  const app = createApp(), fetch = fakeFetch(...answers), keyring = createKeyring(kept), shown = [], applied = [];
  app.setTerrain(syria);
  if (state) app.openMission(createStore(state, { terrain: syria, tables }));
  const desk = createDesk(app, { keyring, choices: createChoices(kept), fetch, terrainReady: async () => {}, pause,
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

test('what was applied and then undone says so, and can be taken again; a redo makes it applied once more', async () => {
  const { app, desk } = deskOn(proposes(TANKS, RAIN)), { state } = app.store, status = () => desk.thread.at(-1).status;
  await desk.ask('Des chars et la pluie.');
  desk.apply();
  const after = app.store.state;
  app.store.run('set_briefing', { title: 'À la main' }, 'op.title');
  app.store.undo();
  assert.deepEqual([status(), desk.canTake(desk.thread.at(-1))], ['applied', false], 'what came later was undone, and not this');
  app.store.undo();
  assert.deepEqual([status(), desk.canTake(desk.thread.at(-1)), app.draft], ['undone', true, null]);
  app.store.redo();
  assert.deepEqual([status(), app.store.state === after], ['applied', true]);
  app.store.undo();
  const { changes } = desk.thread.at(-1).proposal;
  desk.takeAgain(desk.thread.at(-1));
  assert.deepEqual([status(), desk.isWaiting, app.store.state === state, app.store.canRedo], ['waiting', true, true, true]);
  assert.deepEqual(desk.thread.at(-1).proposal.changes, changes, 'the same card');
  desk.apply();
  assert.deepEqual([status(), groups(app.store.state).length, weather(app.store.state).preset], ['applied', 2, 'RainyPreset1']);
  app.store.undo();
  assert.equal(status(), 'undone', 'as often as one wants');
});

test('a proposal that was undone is taken again on what the mission is now, or says that it no longer holds', async () => {
  const retype = { op: 'set_unit', input: { unitId: 1, type: 'T-72B' } };
  const { app, desk } = deskOn([...proposes(retype), ...proposes(RAIN)]);
  const undone = () => desk.thread.find(({ status }) => status === 'undone');
  await desk.ask('Un T-72.');
  desk.apply();
  app.store.undo();
  app.store.run('set_briefing', { title: 'À la main' }, 'op.title');
  desk.takeAgain(undone());
  assert.deepEqual([app.draft.base === app.store.state, groupById(app.draft.store.state, 1).units[0].type], [true, 'T-72B']);
  desk.apply();
  app.store.undo();
  await desk.ask('La pluie.');
  desk.takeAgain(undone());
  assert.equal(weather(app.draft.store.state).preset, 'RainyPreset1', 'what waits is answered first');
  desk.drop();
  app.store.run('delete_objects', { refs: [{ kind: 'group', id: 1 }] }, 'op.delete');
  desk.takeAgain(undone());
  const { status, why } = desk.thread.find(({ request }) => request === 'Un T-72.');
  assert.deepEqual([status, Boolean(why), desk.isWaiting], ['lost', true, false]);
});

test('a redo while it waits again, or once it was dropped, is the proposal applied, and there is nothing left to answer', async () => {
  const { app, desk } = deskOn(proposes(TANKS)), entry = () => desk.thread.at(-1);
  await desk.ask('Des chars.');
  desk.apply();
  const after = app.store.state;
  for (const then of [() => {}, () => desk.drop()]) {
    app.store.undo();
    desk.takeAgain(entry());
    then();
    app.store.redo();
    const { status, why } = entry();
    assert.deepEqual([status, why, desk.isWaiting, app.draft, app.store.state === after], ['applied', undefined, false, null, true]);
  }
  assert.equal(groups(app.store.state).length, 2, 'once, and not twice');
  app.store.undo();
  assert.deepEqual([entry().status, desk.canTake(entry())], ['undone', true]);
});

test('once its mission is closed, what was undone cannot be taken again', async () => {
  const { app, desk } = deskOn(proposes(RAIN));
  await desk.ask('La pluie.');
  desk.apply();
  app.store.undo();
  app.closeMission();
  const [, entry] = desk.thread;
  assert.deepEqual([entry.status, desk.canTake(entry)], ['undone', false]);
  desk.takeAgain(entry);
  assert.equal(app.draft, null);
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

// ---- a mission that changes meanwhile

const handMade = { side: 'red', country: 'USSR', pos: { x: -30000, y: 60000 }, units: [{ type: 'T-72B', count: 4 }], name: 'À LA MAIN' };
const madeIn = ({ sent }, turn) => JSON.parse(sent[turn].json.messages.at(-1).content[0].content.replace(/^[^{]*/, '')).returned;

test('what was put by hand is never taken for what the proposal put', async () => {
  const { app, desk, sent } = deskOn([...proposes(TANKS)]);
  await desk.ask('Quatre T-55.');
  const [{ groupId }] = madeIn({ sent }, 1);
  const follow = [{ op: 'move_objects', input: { refs: [{ kind: 'group', id: groupId }], byBearingDeg: 0, byDistanceM: 5000 } },
    { op: 'set_group_type', input: { groupId, type: 'T-72B' } },
    { op: 'delete_objects', input: { refs: [{ kind: 'group', id: groupId }] } }];
  for (const operation of follow) {
    const more = deskOn([...proposes(TANKS), ...proposes(operation)]), { store } = more.app;
    await more.desk.ask('Quatre T-55.');
    await more.desk.ask('Et ceci.');
    const mine = store.run('add_group', handMade), before = groupById(store.state, mine.groupId);
    assert.ok(mine.ok && mine.groupId !== groupId);
    if (more.app.draft) assert.deepEqual(groupById(more.app.draft.store.state, mine.groupId).units, before.units, operation.op);
    more.desk.apply();
    assert.deepEqual(groupById(store.state, mine.groupId).units, before.units, operation.op);
  }
  assert.ok(app.draft);
});

test('a group that the proposal changes and that a hand moved meanwhile: it no longer holds, says so, and can be asked again', async () => {
  const move = { op: 'move_objects', input: { refs: [{ kind: 'group', id: 1 }], byBearingDeg: 0, byDistanceM: 5000 } };
  const { app, desk } = deskOn([...proposes(move), ...proposes(move)]), { store } = app;
  await desk.ask('Plus au nord.');
  assert.ok(store.run('move_objects', { refs: [{ kind: 'group', id: 1 }], byBearingDeg: 90, byDistanceM: 3000, nearbyM: 2000 }).ok);
  const { status, why, request } = desk.thread.at(-1);
  assert.deepEqual([desk.isWaiting, status, request], [false, 'lost', 'Plus au nord.']);
  assert.match(why, /T-55/, 'what changed has its name');
  await desk.again(desk.thread.at(-1));
  assert.ok(desk.isWaiting);
});

test('a group of a draw that a hand moved is not taken away by the next draw that waits', async () => {
  const first = run(blankDraft(), 'draw_mission', { genre: 'strike', objective: { kind: 'depot' } }).draft.state;
  const mine = groups(first).find(({ category, meta }) => category === 'vehicle' && meta.slot !== 'objective');
  const draws = answer(use('draw_mission', { difficulty: 'hard' }));
  const { app, desk } = deskOn([draws, answer(words('Plus dur.'))], { state: first });
  await desk.ask('Plus dur.');
  const by = { byBearingDeg: 90, byDistanceM: 60, nearbyM: 500 };
  assert.ok(app.store.run('move_objects', { refs: [{ kind: 'group', id: mine.id }], ...by }).ok);
  assert.deepEqual([desk.isWaiting, desk.thread.at(-1).status], [false, 'lost']);
});

test('a draw that waits follows what has nothing to do with it, and does the very same thing', async () => {
  const draws = answer(use('draw_mission', { genre: 'strike', objective: { kind: 'depot', near: { place: 'Homs' } } }));
  const { app, desk } = deskOn([draws, answer(words('Voilà.'))]);
  await desk.ask('Une frappe.');
  const isDrawn = ({ meta }) => meta.source === 'generated';
  const placesIn = (state) => groups(state).filter(isDrawn).map(({ id, name, x, y }) => [id, name, x, y]);
  const before = placesIn(app.draft.store.state), far = { ...handMade, pos: { x: 150000, y: 100000 } };
  const mine = app.store.run('add_group', far);
  assert.ok(mine.ok, JSON.stringify(mine.error));
  assert.deepEqual([desk.isWaiting, placesIn(app.draft.store.state)], [true, before], desk.thread.at(-1).why);
  desk.apply();
  assert.equal(groupById(app.store.state, mine.groupId).units[0].type, 'T-72B');
});

test('what is put where the proposal puts something, or what it measures from and that moves, takes it away', async () => {
  const { app, desk } = deskOn(proposes(TANKS)), { store } = app;
  await desk.ask('Quatre T-55.');
  const [{ x, y }] = groups(app.draft.store.state).at(-1).units;
  store.run('add_group', { ...handMade, pos: { x: x + 3, y } });
  assert.deepEqual([desk.isWaiting, /À LA MAIN/.test(desk.thread.at(-1).why)], [false, true]);
  const near = { op: 'add_zone', input: { name: 'Z', shape: 'circle', pos: { place: 'group 1', towards: 'N', km: 5 }, radiusM: 500 } };
  const other = deskOn(proposes(near));
  await other.desk.ask('Une zone à 5 km au nord des chars.');
  const by = { byBearingDeg: 90, byDistanceM: 9000, nearbyM: 2000 };
  assert.ok(other.app.store.run('move_objects', { refs: [{ kind: 'group', id: 1 }], ...by }).ok);
  assert.equal(other.desk.thread.at(-1).status, 'lost');
});

test('while he works on what comes next, neither « Apply » nor « Drop »: nothing is doubled, nothing comes back', async () => {
  for (const deed of ['apply', 'drop']) {
    let does = null;
    const { app, desk } = deskOn([...proposes(TANKS), ...proposes(RAIN)], { pause: async () => does?.() }), { state } = app.store;
    await desk.ask('Quatre chars.');
    does = () => desk[deed]();
    await desk.ask('Et la pluie.');
    does = null;
    assert.equal(app.store.state, state, deed);
    assert.equal(groups(app.draft.store.state).length, 2);
    desk[deed]();
    assert.equal(groups(app.store.state).length, deed === 'apply' ? 2 : 1);
    assert.equal(desk.isWaiting, false);
  }
});

test('the card keeps what it had to say when something else changes by hand', async () => {
  const { app, desk } = deskOn([answer(use('draw_mission', { genre: 'interdiction', difficulty: 'hard' })),
    ...proposes({ op: 'lock_groups', input: {} })], { state: run(blankDraft(), 'draw_mission', {}).draft.state });
  await desk.ask('Une interdiction.');
  const { notDone, refused } = desk.thread.at(-1).proposal;
  app.store.run('set_briefing', { title: 'À la main' });
  assert.deepEqual([desk.thread.at(-1).proposal.notDone, desk.thread.at(-1).proposal.refused], [notDone, refused]);
  assert.ok(refused.length === 1 && !/lock_groups/.test(refused[0]), refused.join());
});

test('an answer that comes back by copy and paste is read on the mission that its text was about', async () => {
  const { app, desk } = deskOn([]), { store } = app, type = { op: 'set_group_type', input: { groupId: 1, type: 'T-72B' } };
  await desk.prepare('Des T-72.');
  store.run('delete_objects', { refs: [{ kind: 'group', id: 1 }] });
  const mine = store.run('add_group', { ...handMade, units: [{ type: 'T-55', count: 1 }] });
  assert.equal(desk.paste(JSON.stringify({ say: 'Voilà.', operations: [type] })), '');
  assert.deepEqual([desk.isWaiting, desk.thread.at(-1).status], [false, 'lost']);
  assert.equal(groupById(store.state, mine.groupId).units[0].type, 'T-55');
  await desk.prepare('La pluie.');
  const before = desk.thread.at(-1).text;
  assert.equal(desk.paste(JSON.stringify({ operations: [RAIN] })), '');
  await desk.prepare('Et autre chose.');
  desk.drop();
  assert.ok(desk.paste(JSON.stringify({ operations: [RAIN] })).length > 20, 'what it was about was dropped');
  assert.ok(desk.paste(before).length > 20, 'the text of the page is no answer');
  assert.equal(desk.isWaiting, false);
});

// ---- the key

test('a key that is pasted in a request goes nowhere', async () => {
  const { desk, sent } = deskOn([]);
  await desk.ask(`Voici ma clé : ${KEY}`);
  await desk.prepare(KEY);
  assert.equal(sent.length, 0);
  assert.ok(!JSON.stringify(desk.thread).includes(KEY) && desk.thread.every(({ code }) => code === 'KEY_IN_REQUEST'));
});

test('« Erase the key » erases it in every window of the page, kept or not', () => {
  const kept = storage(), windows = [], set = kept.setItem;
  kept.setItem = (key, value) => {
    set(key, value);
    windows.forEach((hear) => hear({ key, newValue: String(value) }));
  };
  const told = [], open = () => createKeyring(kept, { hear: (listener) => windows.push(listener), onForgotten: () => told.push(1) });
  const first = open(), second = open();
  first.take(KEY, false);
  second.take(KEY, false);
  first.forget();
  assert.deepEqual([first.has(), second.has(), second.read(), told.length], [false, false, null, 1]);
  assert.ok(!JSON.stringify(kept.kept).includes('forgotten') && !JSON.stringify(kept.kept).includes(KEY));
});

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
