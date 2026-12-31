/** Each group under way has its own line; what waits is told at rest; the course is that of the first leg that is long enough. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { findGroup, saveGroup } from '../../../src/core/edit.js';
import { assign, get, relist, setIn } from '../../../src/core/lua.js';
import { pointsOf } from '../../../src/core/route.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { loadTables } from '../../../src/core/tables.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { readMission } from '../../../src/engine/mission.js';
import { wordsOf } from '../../../src/export/words.js';
import { handMadeTerrain, smallMission } from '../core/helpers.js';

const tables = loadTables(), terrain = handMadeTerrain();
const TOR = [{ type: 'Tor 9A331' }];

async function scene() {
  let state = await smallMission();
  const run = (name, input) => {
    const result = runOperation({ state, terrain, tables }, name, input);
    state = result.state;
    return result;
  };
  const battery = (x, route) => {
    const { groupId } = run('add_group', { side: 'red', country: 'Russia', pos: { x, y: 0 }, units: TOR });
    if (route) run('set_route', { groupId, points: route.map(([dx, dy]) => ({ pos: { x: x + dx, y: dy }, speedKmh: 33 })) });
    return groupId;
  };
  const enemy = (intel = 'known', lang = 'fr') =>
    writeBriefing(state, { lang, intel, terrain }).sections.find(({ id }) => id === 'enemy').lines;
  // no operation delays the departure of a ground group: a mission made in the DCS editor does
  const later = (groupId) => {
    const placement = findGroup(state, groupId), [first, ...rest] = pointsOf(placement.table);
    const points = relist(get(placement.table, 'route', 'points'), [assign(first, { ETA: 1800 }), ...rest]);
    state = saveGroup(state, placement, setIn(placement.table, ['route', 'points'], points));
  };
  return { run, battery, later, enemy, state: () => state };
}

test('a group under way has its own line, and those that stand stay together', async () => {
  const { battery, enemy } = await scene();
  battery(0, [[0, 20000]]);
  battery(30000);
  battery(60000);
  const lines = enemy().filter(({ key }) => key.includes('sa-15'));
  assert.equal(lines.length, 2);
  const [under, still] = [lines.find((l) => /Cap/.test(l.text)), lines.find((l) => !/Cap/.test(l.text))];
  assert.match(under.text, /^Site SA-15.*Cap 090°/);
  assert.match(still.text, /^2\s+sites SA-15/);
  assert.equal(new Set(lines.map(({ key }) => key)).size, 2);
  assert.deepEqual(lines.map((l) => l.threats.length), [1, 1]);
});

const WAITS = {
  'a task to hold for ever': ({ run }, groupId) => run('add_task', { groupId, index: 0, task: 'hold' }),
  'a later departure': ({ later }, groupId) => later(groupId),
};
for (const [what, wait] of Object.entries(WAITS))
  for (const intel of ['known', 'exact'])
    test(`with ${what}, a group is told at rest at « ${intel} »`, async () => {
      const made = await scene(), { battery, enemy } = made;
      wait(made, battery(0, [[0, 20000]]));
      const text = enemy(intel).map((l) => l.text).join('\n');
      assert.match(text, /SA-15/);
      assert.doesNotMatch(text, /Cap \d/);
    });

test('halted by a trigger, a group is told at rest at « exact », and not at all at « known »', async () => {
  const { run, battery, enemy } = await scene();
  run('add_trigger', { recipe: 'convoyLeaves', values: { groupId: battery(0, [[0, 20000]]), distanceM: 20000, afterS: 1800 } });
  assert.match(enemy('exact')[0].text, /SA-15/);
  assert.doesNotMatch(enemy('exact').map((l) => l.text).join(), /Cap \d/);
  assert.doesNotMatch(enemy('known').map((l) => l.text).join(), /SA-15/);
});

test('the course is that of the first leg of 500 m or more', async () => {
  const { battery, enemy } = await scene();
  battery(0, [[100, 0], [100, 20000]]);
  assert.match(enemy()[0].text, /Cap 090°/);
});

test('at « known », only a fixed defence is said to be none', async () => {
  const empty = blankMission(tables),
    enemy = (intel, lang = 'fr') => writeBriefing(empty, { lang, intel, terrain }).sections.find(({ id }) => id === 'enemy').lines;
  assert.equal(enemy('known')[0].text, 'Aucune défense antiaérienne fixe n’est signalée.');
  assert.equal(enemy('known', 'en')[0].text, 'No fixed air defence is reported.');
  assert.equal(enemy('exact')[0].text, 'Aucune défense antiaérienne n’est signalée.');
});

test('the Marianas of 1944 have their own name', () => {
  assert.equal(wordsOf('fr').text('theatres', 'MarianaIslandsWWII'), 'Mariannes 1944');
  assert.equal(wordsOf('en').text('theatres', 'MarianaIslandsWWII'), 'Marianas 1944');
});

test('ships that the author placed take nothing from the ground budget of a draw', async () => {
  const { run, state } = await scene();
  run('add_ships', { side: 'red', country: 'Russia', pos: { x: -340000, y: 0 }, units: [{ type: 'MOSCOW' }] });
  const read = readMission({ state: state(), kept: [], last: {}, heldSides: new Set(), signals: [] }, terrain, tables, 'red');
  assert.equal(read.threatPointsAround({ x: -340000, y: 0 }), 0);
  assert.equal(read.threatsOver({ x: -340000, y: 0 }).length, 1);
});
