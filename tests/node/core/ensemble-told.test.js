/** What an ensemble keeps of what its groups are told where they start, and of what a crate weighs; and what it says that it leaves. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ensembleOf, goesIn, problemOfEnsemble, requireEnsemble } from '../../../src/core/ensembles.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { groupById, groups, tasksAt } from '../../../src/core/views.js';
import { layOut } from '../../../src/engine/ensembles.js';
import { smallStore, tables } from './helpers.js';
import { withTroops } from '../triggers/helpers.js';

const BLUE = { side: 'blue', country: 'CJTF Blue' },
  HERE = { x: 20000, y: 30000 },
  THERE = { x: 60000, y: -20000, headingDeg: 90 };
const byNorth = ({ x, y }, ahead, right) => ({ x: x + ahead, y: y + right });
const said = (state, id) =>
  tasksAt(state, id, 0).map(({ task, option, dcs, params, value }) => [task ?? option ?? dcs, task ? params : value]);

/** The groups of a mission kept as an ensemble, and put elsewhere, its front to the east. */
function moved(store, ids) {
  const entering = goesIn(store.state, tables, ids),
    kept = ensembleOf(store.state, tables, { id: 'own-1', name: 'Base', groups: entering.groups, middle: HERE });
  assert.equal(problemOfEnsemble(JSON.parse(JSON.stringify(kept))), null);
  const before = new Set(groups(store.state).map(({ id }) => id));
  const whose = { side: 'blue', countryOf: () => 'CJTF Blue' };
  const laid = layOut(kept, THERE, whose, { state: store.state, terrain: null, tables });
  assert.ok(store.run('place_ensemble', laid.input).ok);
  return { entering, kept, laid, put: groups(store.state).filter(({ id }) => !before.has(id)).map(({ id }) => id) };
}

test('a battery still fires on its place, a radar still warns, a ship still has its beacons, and a crate its mass', async () => {
  const kit = withTroops(await smallStore()),
    { store, does } = kit;
  const ground = (type, right) => does('add_group', { ...BLUE, pos: byNorth(HERE, 0, right), units: [{ type, count: 2 }] }).groupId;
  const [battery, radar] = [ground('M-109', 0), ground('Hawk sr', 300)];
  does('add_task', { groupId: battery, index: 0, task: 'fireAtPoint', params: { pos: byNorth(HERE, 9000, 0), radiusM: 200, rounds: 12 } });
  does('add_task', { groupId: battery, index: 0, task: 'hold', until: { durationS: 600 } });
  does('set_ai_option', { groupId: radar, option: 'targets', value: 'aircraft' });
  does('set_ai_option', { groupId: radar, option: 'interceptRangePct', value: 60 });
  does('set_group', { groupId: radar, orders: { alarm: 2 } });
  const { groupId: carrier } = does('add_ships', { ...BLUE, pos: byNorth(HERE, 0, 900), units: [{ type: 'CVN_73' }] });
  does('add_task', { groupId: carrier, index: 0, task: 'tacan', params: { channel: 73, band: 'X', callsign: 'GWN' } });
  does('add_task', { groupId: carrier, index: 0, task: 'icls', params: { channel: 13 } });
  const { groupId: crate } = does('add_static', { ...BLUE, type: 'ammo_cargo', pos: byNorth(HERE, 50, 50), massKg: 2222 });
  const all = [battery, radar, carrier, crate],
    was = all.slice(0, 3).map((id) => said(store.state, id));
  const { entering, put } = moved(store, all);
  assert.deepEqual([entering.starts, entering.tasks], [0, 0]);
  const now = put.map((id) => groupById(store.state, id)),
    of = (type) => now.find(({ units }) => units[0].type === type);
  const aimed = structuredClone(was[0]);
  aimed[0][1] = { ...aimed[0][1], pos: { x: THERE.x, y: THERE.y + 9000 } };
  assert.deepEqual(said(store.state, of('M-109').id), aimed);
  assert.deepEqual(tasksAt(store.state, of('M-109').id, 0)[1].until, { durationS: 600 });
  const sorted = (list) => list.toSorted((a, b) => String(a[0]).localeCompare(b[0]));
  assert.deepEqual(sorted(said(store.state, of('Hawk sr').id)), sorted(was[1]));
  assert.deepEqual(said(store.state, of('CVN_73').id), was[2]);
  assert.equal(of('ammo_cargo').units[0].look.mass, 2222);

  const again = await openMiz(await saveMiz(store.state));
  assert.deepEqual(said(again, of('M-109').id), aimed);
});

test('a radar that somebody has warn its side, and a group on the data link, stay so', async () => {
  const { store, does } = await smallStore();
  const { groupId } = does('add_group', { ...BLUE, pos: HERE, units: [{ type: 'Hawk sr', count: 1 }] });
  const ensemble = ensembleOf(store.state, tables, { id: 'own-1', name: 'Radar', groups: [groupById(store.state, groupId)], middle: HERE });
  const told = { warns: true, link: true };
  requireEnsemble({ ...ensemble, groups: [{ ...ensemble.groups[0], told }] }, tables);
  const input = { category: 'vehicle', ...BLUE, name: 'Radar', units: [{ type: 'Hawk sr', pos: byNorth(HERE, 500, 0) }], told };
  const { groupIds } = does('place_ensemble', { groups: [input] });
  assert.deepEqual(tasksAt(store.state, groupIds[0], 0).map(({ dcs }) => dcs).slice(0, 2), ['EWR', 'EPLRS']);
  const kept = ensembleOf(store.state, tables, { id: 'own-2', name: 'Again', groups: [groupById(store.state, groupIds[0])], middle: HERE });
  assert.deepEqual(kept.groups[0].told, told);
});

test('what names something that stays behind is left, and said; so are the men who appear where others get off', async () => {
  const kit = withTroops(await smallStore()),
    { store, does } = kit,
    [MEN, OTHERS, LIFT] = [15, 16, 17];
  does('add_task', { groupId: MEN, index: 0, task: 'waitForTransport', params: { pos: byNorth(HERE, 0, 0), radiusM: 200 } });
  does('add_task', { groupId: OTHERS, index: 0, task: 'fireAtPoint', params: { pos: HERE }, when: { flag: '12' } });
  const values = { flightId: LIFT, troops: [OTHERS], to: byNorth(HERE, 9000, 0) },
    { sentenceId } = does('add_trigger', { recipe: 'troopsCarried', values });
  const [arrival] = does('list_triggers', {}).sentences.find(({ id }) => id === sentenceId).groupIds;
  const { groups: taken, starts, arrivals } = goesIn(store.state, tables, [MEN, OTHERS, arrival]);
  assert.deepEqual([taken.map(({ id }) => id), starts, arrivals], [[MEN, OTHERS], 2, 1]);
});

test('a file that says what no group can be told is refused before anything is put', async () => {
  const unit = { type: 'M-109', ahead: 0, right: 0, headingDeg: 0 };
  const withTold = (told, more = {}) => ({ id: 'own-1', kind: 'ensemble', name: 'X', side: 'blue', zones: [], drawings: [],
    groups: [{ category: 'vehicle', name: 'G', site: 0, of: 'own', units: [unit], told, ...more }] });
  const spot = { ahead: 100, right: 0 };
  assert.ok(requireEnsemble(withTold({ tasks: [{ task: 'fireAtPoint', params: { rounds: 4 }, spot }] }), tables));
  const wrong = [
    { tasks: [{ task: 'fireAtPoint', params: {} }] },
    { tasks: [{ task: 'fireAtPoint', params: { pos: HERE } }] },
    { tasks: [{ task: 'runScript', params: { lua: 'os.exit()' } }] },
    { tasks: [{ task: 'tacan', params: { channel: 73, band: 'X' } }] },
    { tasks: [{ task: 'hold', params: {} }, { task: 'fireAtPoint', params: {}, spot }] },
    { options: { targets: 'birds' } },
    { options: { toString: true } },
    { options: { interceptRangePct: 400 } },
    { lua: 'x' },
  ];
  for (const told of wrong) assert.throws(() => requireEnsemble(withTold(told), tables), { code: 'BAD_TEMPLATE' }, JSON.stringify(told));
  const points = { template: { id: 't', level: 'hard', points: 1e9 } };
  assert.throws(() => requireEnsemble(withTold({}, points), tables), { code: 'BAD_TEMPLATE' });
});
