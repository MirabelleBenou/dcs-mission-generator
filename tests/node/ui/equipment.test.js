/** What the screens of a flight propose for its objective, and what goes from one of its aircraft to the others. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assign, fromJS, get, list, parseLua, serialize, setIn } from '../../../src/core/lua.js';
import { saveGroup } from '../../../src/core/edit.js';
import { radiosOf } from '../../../src/core/equipment.js';
import { createStore } from '../../../src/core/store.js';
import { roleFor, targetKind } from '../../../src/core/job-roles.js';
import { mayDo } from '../../../src/core/jobs.js';
import { entriesOf, deedOf } from '../../../src/core/entries.js';
import { groupById } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { fittingsIn, radiosIn } from '../../../src/ui/panels/equipment/carried.js';
import { whatPasses } from '../../../src/ui/panels/equipment/copy.js';
import { ASKED, FAMILIES, givingOf, suggestions } from '../../../src/ui/panels/equipment/jobs.js';
import { cutName, shortNames } from '../../../src/ui/panels/equipment/weapon_names.js';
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

const NO_GROUND_ATTACK = 17, INTO_THE_GROUND = ['attackGroup', 'attackUnit', 'attackScenery', 'bombPoint', 'bombRunway', 'engageGroup'];
/** What the file says of a flight: its task, and whether it is told to leave the ground alone. */
function inTheFile(state, id) {
  const { table } = indexOf(parseLua(serialize(state.docs.mission)).root).groups.get(id);
  const deeds = list(get(table, 'route', 'points')).flatMap(entriesOf).map(deedOf);
  const sparesGround = deeds.some(({ id: name, params }) => name === 'Option' && get(params, 'name') === NO_GROUND_ATTACK
    && get(params, 'value'));
  return { task: get(table, 'task'), sparesGround };
}

test('a target says the role: close support, against a radar, or a fighter; and nothing when no role can', async () => {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() });
  const put = given => does('add_flight', { side: 'blue', country: 'CJTF Blue', count: 1, player: false, start: 'air', pos: at(0, 0),
    route: [{ pos: at(9000, 0) }], ...given }).groupId;
  const theirs = put({ side: 'red', country: 'CJTF Red', type: 'MiG-21Bis' });
  const phantom = put({ type: 'F-4E-45MC' }), eagle = put({ type: 'F-15C' });
  const roleOf = (id, target) => roleFor(tables, store.state, groupById(store.state, id), 'attackGroup',
    target ? targetKind(tables, store.state, { targetId: target }) : null);
  const [armour, radar] = [3, 4], all = id => [null, armour, radar, theirs].map(target => roleOf(id, target));
  assert.deepEqual(all(phantom), ['CAS', 'CAS', 'SEAD', 'Intercept']);
  assert.deepEqual(all(eagle), ['Intercept', undefined, undefined, 'Intercept']);
  // an interceptor may attack a group, says DCS, but ours is told to leave the ground alone
  does('set_task', { groupId: phantom, task: 'Intercept' });
  assert.deepEqual(all(phantom), ['CAS', 'CAS', 'SEAD', null]);
  does('set_ai_option', { groupId: phantom, option: 'noGroundAttack', value: false });
  assert.deepEqual(all(phantom), [null, null, null, null]);
});

test('every playable type takes, for each task, a role that serves it, and never leaves alone the ground that it attacks', async t => {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() });
  const put = given => does('add_flight', { side: 'blue', country: 'CJTF Blue', count: 1, player: false, start: 'air', pos: at(0, 0),
    route: [{ pos: at(9000, 0) }, { pos: at(9000, 9000) }], ...given }).groupId;
  const theirs = put({ side: 'red', country: 'CJTF Red', type: 'MiG-21Bis' });
  const friend = put({ type: 'UH-1H' }), wing = put({ type: 'F-15C' });
  const start = store.state, types = Object.entries(tables.aircraft.types).filter(([, info]) => info.task).map(([type]) => type);
  const wrong = [], roles = {};
  for (const type of types) {
    const id = put({ type }), flight = groupById(store.state, id), ready = store.state;
    for (const job of Object.values(FAMILIES).flat()) {
      const shown = { targetId: [3, 4, theirs], unitId: [31], airbaseId: [14], pos: [at(500, 500)], groupIds: [[5]] }[ASKED[job]] ?? [null];
      for (const what of ['escort', 'follow'].includes(job) ? [flight.category === 'plane' ? wing : friend] : shown) {
        const target = what === null ? {} : { [ASKED[job]]: what }, { role, operations } = givingOf(tables, store, flight, job, target);
        const isOnGround = INTO_THE_GROUND.includes(job) && what !== theirs;
        if (role === undefined) {
          const can = tables.aircraft.types[type].tasks.filter(task => mayDo(job, flight.category, task) && !['Intercept', 'CAP',
            'Fighter Sweep'].includes(task));
          if (can.length && isOnGround && !['fac', 'designate'].includes(job)) wrong.push(`${type}, ${job}: nothing, but ${can}`);
          continue;
        }
        const result = store.run('apply_batch', { label: 'op', operations }, 'op');
        // a place, or a troop that waits for nobody: it is not the role that is refused
        if (!result.ok && result.error.params.code === 'TASK_NOT_FOR_ROLE') wrong.push(`${type}, ${job}: ${result.error.params.code}`);
        if (!result.ok) continue;
        const after = store.state;
        store.undo();
        assert.ok(store.state === ready);
        if (!role) continue;
        const { task, sparesGround } = inTheFile(after, id);
        if (task !== role || !mayDo(job, flight.category, task)) wrong.push(`${type}, ${job}: ${task} for ${role}`);
        if (isOnGround && sparesGround) wrong.push(`${type}, ${job}: ${task} leaves the ground alone`);
        (roles[`${job}${what === theirs ? ' of a flight' : ''}`] ??= new Set()).add(role);
      }
    }
    store.undo();
    assert.ok(store.state === start);
  }
  assert.deepEqual(wrong, []);
  const best = Object.fromEntries(Object.entries(roles).map(([job, some]) => [job, [...some].sort()]));
  t.diagnostic(JSON.stringify(best));
});

test('a loadout that somebody changed keeps short names: ours, or that of DCS without what it is made of', () => {
  assert.equal(shortNames(['{B919B0F4-7C25-455E-9A02-CEA51DB895E3}', '{6A4B9E69-64FE-439a-9163-3A87FB6A4D81}']),
    '2 × 9M114 Chtourm, panier de S-8');
  const cut = name => Object.values(cutName(name)).join(' × ');
  assert.equal(cut('TER-9/A - 2 x Mk-82 - 500lb GP Bomb LD'), '2 × Mk-82');
  assert.equal(cut('3x M117 - 750lb GP Bomb LD (MER)'), '3 × M117');
  assert.equal(cut('LAU-115C - AIM-7P Sparrow Semi-Active Radar'), '1 × AIM-7P Sparrow');
  assert.equal(cut('LAU-3 - 19 x UnGd Rkts, 70 mm Mk 4 FFAR M156 SM'), '1 × LAU-3');
  assert.equal(cut('MICA IR'), '1 × MICA IR');
});
