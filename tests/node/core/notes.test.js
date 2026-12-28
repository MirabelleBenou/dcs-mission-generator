/** What the mission remembers for us, and that DCS never sees: the draw, the corrections of the briefing, who changed a group. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { listOperations } from '../../../src/core/ops/registry.js';
import { canRestore } from '../../../src/core/ops/restore.js';
import { withMeta } from '../../../src/core/state.js';
import { check } from '../../../src/core/checks.js';
import { smallStore, tables, textsOf } from './helpers.js';

const reopened = async (state) => openMiz(await saveMiz(state));
const TANKS = { side: 'red', country: 'USSR', pos: { x: 1000, y: 2000 }, units: [{ type: 'T-55' }] };

test('the order of the generator goes with the mission, with what it said', async () => {
  const { store, does } = await smallStore(),
    before = textsOf(store.state);
  const order = { period: 'coldWar', seed: 'A' },
    notes = { order, tries: { close: 2 }, slots: { close: 3 }, refused: [{ role: 'convoy', code: 'NO_ROAD' }], summary: { budget: 12 } };
  does('set_generator', notes);
  assert.deepEqual((await reopened(store.state)).meta.generator, notes);
  assert.deepEqual(textsOf(store.state), before);
  does('set_generator', { order });
  assert.deepEqual(store.state.meta.generator, { order, tries: {}, slots: {}, refused: [], summary: null });
});

test('what is drawn on the map of the page goes with the mission, is undone like the rest, and nothing of it is for DCS', async () => {
  const { store, does } = await smallStore(),
    before = textsOf(store.state),
    layers = [{ id: 'l1', name: 'Drawn', visible: true, source: { kind: 'drawn' }, items: [{ id: 'i1', type: 'circle', radiusNm: 5 }] }];
  assert.deepEqual(store.state.meta.drawings, []);
  does('set_drawings', { layers });
  assert.deepEqual((await reopened(store.state)).meta.drawings, layers);
  assert.deepEqual(textsOf(store.state), before);
  store.undo();
  assert.deepEqual(store.state.meta.drawings, []);
});

test('a line of the briefing that was corrected keeps what it corrects, and can be given back', async () => {
  const { store, does } = await smallStore(),
    before = textsOf(store.state),
    line = { key: 'fr.known.situation.when', text: 'La veille.', from: 'Le jour.' };
  assert.deepEqual(does('set_briefing_line', line).corrections, { [line.key]: { text: line.text, from: line.from } });
  assert.deepEqual((await reopened(store.state)).meta.briefing, { [line.key]: { text: line.text, from: line.from } });
  assert.deepEqual(textsOf(store.state), before, 'nothing in the mission of DCS');
  const { state } = store;
  does('set_briefing_line', line);
  assert.equal(store.state, state);
  assert.deepEqual(does('set_briefing_line', { key: line.key, text: null }).corrections, {});
  assert.deepEqual(store.state.meta.briefing, {});
});

test('the session that the mission is for goes with it, and nobody is named; one that is not well formed is worth none', async () => {
  const { store, does, refuses } = await smallStore(),
    before = textsOf(store.state);
  const event = {
    event_id: '7c1f0c52-6a0e-4b7e-9f0e-2f1f5f0a9d11',
    occ_date: '2027-01-06',
    titre: '<img src=x onerror=alert(1)>',
    debut: '2027-01-06T20:00:00+00:00',
  };
  assert.equal('event' in store.state.meta, false, 'a mission without a Ready Room says nothing of it');
  refuses('set_event', { event: { ...event, inscrits: [{ nom: 'Pilote 1' }] } }, 'UNKNOWN_FIELD');
  refuses('set_event', { event: { ...event, event_id: '../../api/me' } }, 'BAD_VALUE');
  refuses('set_event', { event: { ...event, titre: 'x'.repeat(121) } }, 'BAD_VALUE');
  does('set_event', { event });
  assert.deepEqual((await reopened(store.state)).meta.event, event);
  assert.deepEqual(textsOf(store.state), before, 'nothing in the mission of DCS');
  const { state } = store;
  does('set_event', { event });
  assert.equal(store.state, state, 'the same one again changes nothing');
  does('set_event', { event: null });
  assert.equal((await reopened(store.state)).meta.event, undefined);
  const strange = await reopened(withMeta(state, { event: { ...event, occ_date: '?', more: 1 }, objective: { group: 4 } }));
  assert.equal(strange.meta.event, undefined);
  assert.deepEqual(strange.meta.objective, { group: 4 }, 'the rest stays');
});

test('a note of a later version of this program stays in the mission', async () => {
  const { store, does } = await smallStore();
  const later = await reopened(withMeta(store.state, { future: { a: 1 } }));
  assert.deepEqual(later.meta.future, { a: 1 });
  store.replace(later, 'x');
  does('set_objective', { groupId: 4 });
  assert.deepEqual((await reopened(store.state)).meta.future, { a: 1 });
});

test('a group remembers which one of the draw it is', async () => {
  const { store, does } = await smallStore();
  const { groupId } = does('add_group', { ...TANKS, meta: { source: 'generated', role: 'close', slot: 'close' } });
  assert.equal((await reopened(store.state)).meta.groups[groupId].slot, 'close');
});

test('who puts by batch can change a group without taking it in hand', async () => {
  const { store, does } = await smallStore();
  const notes = { source: 'generated', role: 'patrol' },
    { groupId } = does('add_group', { ...TANKS, meta: notes });
  const { formation, spacingM } = store.state.meta.groups[groupId];
  does('set_route', { groupId, points: [{ pos: { x: 5000, y: 2000 } }], touch: false });
  does('set_group', { groupId, hiddenOnMap: true, touch: false });
  assert.deepEqual(store.state.meta.groups[groupId], { ...notes, formation, spacingM });
  assert.equal(canRestore(store.state, groupId), false);
  // a group of the file that is changed so is not touched, but the checks look at it
  does('set_route', { groupId: 5, points: [{ pos: { x: -400000, y: 2000 } }], touch: false });
  assert.deepEqual(store.state.meta.groups[5], { touched: false });
  does('set_group', { groupId: 5, hiddenOnMap: true });
  assert.equal(store.state.meta.groups[5].touched, true);
  does('set_group', { groupId: 5, hiddenOnMap: false, touch: false });
  assert.equal(store.state.meta.groups[5].touched, true, 'what the user took in hand stays so');
  assert.ok(check(store.state, { terrain: null, tables }).length > 0);
});

test('every operation that changes a group that is there takes it', () => {
  const takes = listOperations()
    .filter(({ input }) => input.properties.touch)
    .map(({ name }) => name);
  assert.deepEqual(takes.length, 24);
  assert.ok(['set_group', 'set_route', 'move_objects', 'delete_objects'].every((name) => takes.includes(name)));
});
