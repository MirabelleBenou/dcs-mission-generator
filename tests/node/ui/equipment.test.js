/** What the screens of a flight propose for its objective, and what goes from one of its aircraft to the others. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assign, fromJS, get, list, setIn } from '../../../src/core/lua.js';
import { saveGroup } from '../../../src/core/edit.js';
import { radiosOf } from '../../../src/core/equipment.js';
import { createStore } from '../../../src/core/store.js';
import { groupById } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { fittingsIn, radiosIn } from '../../../src/ui/panels/equipment/carried.js';
import { whatPasses } from '../../../src/ui/panels/equipment/copy.js';
import { suggestions } from '../../../src/ui/panels/equipment/jobs.js';
import { handMadeTerrain, smallStore, tables } from '../core/helpers.js';

useLanguage('fr', JSON.parse(readFileSync(new URL('../../../src/i18n/fr.json', import.meta.url), 'utf8')));
const at = (x, y) => ({ x, y });

test('for a bridge, a flight is proposed to attack it; a runway only for an airfield of the others', async () => {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() });
  const jobs = () => suggestions(store.state, groupById(store.state, 13), () => true).map(({ job, params }) => [job, params])
    .filter(([job]) => job !== 'escort');
  const { targetId } = does('add_target', { kind: 'bridge', pos: at(500, 500), headingDeg: 30, lengthM: 90, widthM: 10 });
  does('set_objective', { targetId });
  assert.deepEqual(jobs(), [['attackScenery', { pos: at(500, 500) }], ['bombPoint', { pos: at(500, 500) }]]);
  for (const job of ['attackScenery', 'bombPoint']) {
    does('set_task', { groupId: 13, task: 'Ground Attack' });
    does('add_task', { groupId: 13, index: 0, task: job, params: jobs().find(([name]) => name === job)[1] });
  }
  const { targetId: theirs } = does('add_target', { kind: 'free', pos: at(500, 900), airfieldId: 14 });
  does('set_objective', { targetId: theirs });
  assert.deepEqual(jobs(), [['bombRunway', { airbaseId: 14 }]]);
});

test('the channels that we give are in the bands of their own radio', () => {
  for (const type of Object.keys(tables.aircraft.types)) {
    for (const { bandsMhz, channels } of radiosOf(tables, type)) {
      const out = Object.values(channels).filter(mhz => bandsMhz.length && !bandsMhz.some(([low, high]) => mhz >= low && mhz <= high));
      assert.deepEqual(out, [], type);
    }
  }
});

/** A new flight of two, and its first aircraft as a file could give it. */
async function flightOf(type, change = unit => unit) {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() });
  const { groupId } = does('add_flight', { side: 'red', country: 'CJTF Red', type, count: 2, player: true, start: 'air', pos: at(0, 0),
    route: [{ pos: at(9000, 0) }] });
  const placement = indexOf(store.state.docs.mission.root).groups.get(groupId);
  const table = setIn(placement.table, ['units', 1], change(list(get(placement.table, 'units'))[0]));
  const app = { store: createStore(saveGroup(store.state, placement, table), { terrain: handMadeTerrain(), tables }) };
  const flight = () => groupById(app.store.state, groupId), ALL = ['load', 'livery', 'radio', 'fittings'];
  const copy = () => {
    const { operations, left } = whatPasses(app, flight(), flight().units[0], ALL);
    const result = app.store.run('apply_batch', { label: 'op', operations }, 'op');
    assert.ok(result.ok, JSON.stringify(result.error));
    return left;
  };
  return { app, flight, copy };
}

test('all that an aircraft has goes to the others, for the types whose channels were out of band too', async () => {
  for (const type of ['MiG-21Bis', 'M-2000C', 'Mi-24P']) assert.deepEqual(await (await flightOf(type)).copy(), [], type);
});

test('a channel or a setting that cannot be written stays behind, is named, and does not keep the rest', async () => {
  const strange = unit => assign(unit, {
    Radio: fromJS({ 1: { channels: { 1: 125, 2: 150, 3: 121.5 }, modulations: {} } }),
    AddPropAircraft: assign(get(unit, 'AddPropAircraft') ?? fromJS({}), { IFFMode2Code: '1234' }),
  });
  const { app, flight, copy } = await flightOf('MiG-21Bis', strange), [, second] = flight().units;
  const had = radiosIn(app, flight(), second)[0].channels[1].mhz;
  assert.deepEqual(copy(), ['canal 2 de R-832 (VHF/UHF) (150 MHz)', 'réglage IFFMode2Code']);
  const [{ channels }] = radiosIn(app, flight(), second);
  assert.deepEqual(channels.slice(0, 3).map(({ mhz }) => mhz), [125, had, 121.5]);
  assert.equal(fittingsIn(app, flight(), second).IFFMode2Code, undefined);
});
