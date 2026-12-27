import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fromJS, get, list, serialize, newDoc, setIn, toJS } from '../../../src/core/lua.js';
import { openMiz } from '../../../src/core/miz.js';
import { ROLES, automaticActions, roleOf, taskOf, withTask } from '../../../src/core/tasks.js';
import { typeInfo } from '../../../src/core/tables.js';
import { indexOf } from '../../../src/core/walk.js';
import { handMadeTerrain, smallStore, tables } from './helpers.js';

const FULCRUM = {
  side: 'red',
  country: 'USSR',
  type: 'MiG-29A',
  count: 2,
  player: false,
  start: 'air',
  pos: { x: 0, y: 0 },
  route: [{ pos: { x: 0, y: 90000 } }],
};
const VIPER = { ...FULCRUM, side: 'blue', country: 'USA', type: 'F-16C_50' };
const scene = () => smallStore({ terrain: handMadeTerrain() });
const tableOf = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;
const tasksAt = (state, id, point = 1) => toJS(get(tableOf(state, id), 'route', 'points', point, 'task', 'params', 'tasks'));
const autoOf = (state, id) => Object.values(tasksAt(state, id));

/** An action in one word: `CAP`, `17=true`, `EPLRS`. */
const said = ({ id, key, params }) => {
  const { action } = params;
  if (id !== 'WrappedAction') return key ?? id;
  return action.id === 'Option' ? `${action.params.name}=${action.params.value}` : action.id;
};

/** What the DCS editor writes for a flight of fighters on patrol, by hand. */
const option = (number, name, value, more = {}) => ({
  number,
  auto: true,
  enabled: true,
  id: 'WrappedAction',
  params: { action: { id: 'Option', params: { name, value, ...more } } },
});
const EVERYTHING_SEEN = [
  ...['Fighters', 'Multirole fighters', 'Bombers', 'Helicopters', 'UAVs', 'Infantry', 'Fortifications', 'Tanks', 'IFV', 'APC', 'Artillery'],
  ...['Unarmed vehicles', 'AAA', 'SR SAM', 'MR SAM', 'LR SAM', 'Aircraft Carriers', 'Cruisers', 'Destroyers', 'Frigates', 'Corvettes'],
  ...[
    'Light armed ships',
    'Unarmed ships',
    'Submarines',
    'Cruise missiles',
    'Antiship Missiles',
    'AA Missiles',
    'AG Missiles',
    'SA Missiles',
  ],
];
const PATROL = [
  { number: 1, auto: true, enabled: true, id: 'EngageTargets', key: 'CAP', params: { targetTypes: ['Air'], priority: 0 } },
  option(2, 17, true),
  option(3, 18, 4),
  option(4, 19, true),
  option(5, 21, 'none;', { targetTypes: {}, noTargetTypes: EVERYTHING_SEEN }),
  option(6, 35, true),
];

test('a patrol of fighters has the actions that the DCS editor gives it, field by field', async () => {
  const { store, does } = await scene();
  const { groupId, role } = does('add_flight', FULCRUM);
  assert.deepEqual(toJS(fromJS(PATROL)), tasksAt(store.state, groupId));
  assert.deepEqual([role, get(tableOf(store.state, groupId), 'task')], ['cap', 'CAP']);
});

test('each task has its own actions, in the order of the editor', async () => {
  const { store } = await scene();
  const of = (category, type, task, country = 'USA') =>
    automaticActions({ state: store.state, tables }, { category, type, country, task }).map(said);
  const quiet = '21=none;',
    fighter = ['17=true', '18=4', '19=true', quiet, '35=true'],
    bomber = ['1=1', '3=1', '5=131074', '15=true', quiet, '35=true'];
  assert.deepEqual(of('plane', 'F-4E-45MC', 'CAP'), ['CAP', ...fighter]);
  assert.deepEqual(of('plane', 'F-4E-45MC', 'Fighter Sweep'), ['FighterSweep', ...fighter]);
  assert.deepEqual(of('plane', 'F-4E-45MC', 'Intercept'), fighter);
  assert.deepEqual(of('plane', 'F-4E-45MC', 'Escort'), fighter);
  assert.deepEqual(of('plane', 'F-4E-45MC', 'Ground Attack'), bomber);
  assert.deepEqual(of('plane', 'F-4E-45MC', 'Antiship Strike'), ['AntiShip', ...bomber]);
  assert.deepEqual(of('plane', 'A-10A', 'CAS'), ['CAS', '1=2', '3=1', '5=131074', '15=true', quiet, '19=true', '35=true']);
  assert.deepEqual(of('plane', 'F-16C_50', 'SEAD'), ['SEAD', '1=2', '13=2', '19=true', '21=Air Defence;', 'EPLRS', '35=true']);
  assert.deepEqual(of('plane', 'E-3A', 'AWACS'), ['AWACS', 'EPLRS', '35=true']);
  assert.deepEqual(of('plane', 'KC135MPRS', 'Refueling'), ['Tanker', 'ActivateBeacon', 'EPLRS', '35=true']);
  assert.deepEqual(of('plane', 'IL-78M', 'Refueling', 'USSR'), ['Tanker', '35=true']);
  assert.deepEqual(of('plane', 'C-130', 'Transport'), ['35=true']);
  assert.deepEqual(of('plane', 'Su-24MR', 'Reconnaissance', 'USSR'), ['35=true']);
  assert.deepEqual(of('helicopter', 'Mi-24P', 'CAS', 'USSR'), ['CAS']);
  assert.deepEqual(of('helicopter', 'OH58D', 'AFAC'), ['FAC', 'EPLRS']);
  assert.deepEqual(
    of('helicopter', 'OH58D', 'AFAC', 'USSR'),
    ['EPLRS'],
    'only the countries that speak as NATO does have forward controllers',
  );
  assert.deepEqual(of('helicopter', 'UH-1H', 'Transport'), []);
});

test('each role leads to a task that the type can have, and each task back to its role', () => {
  for (const [type, { helicopter, tasks }] of Object.entries(tables.aircraft.types))
    for (const role of ROLES) {
      const task = taskOf(tables, helicopter ? 'helicopter' : 'plane', type, role);
      assert.ok(task === null || tasks.includes(task), `${type}, ${role}`);
    }
  const back = (tasks) => tasks.map(roleOf);
  assert.deepEqual(back(['CAP', 'Intercept', 'Escort', 'CAS', 'SEAD']), ['cap', 'intercept', 'escort', 'cas', 'sead']);
  assert.deepEqual(back(['Ground Attack', 'Refueling', 'AWACS', 'Nothing']), ['strike', 'tanker', 'awacs', null]);
  assert.equal(taskOf(tables, 'helicopter', 'Mi-24P', 'strike'), 'CAS', 'the one that makes a helicopter engage by itself');
  assert.equal(taskOf(tables, 'plane', 'F-15C', 'strike'), null);
});

test('each flight has its own number on the data link, and one that goes away leaves its number', async () => {
  const { store, does } = await scene();
  const number = (id) => autoOf(store.state, id).find((task) => said(task) === 'EPLRS').params.action.params.groupId;
  const [first, second] = [does('add_flight', VIPER).groupId, does('add_flight', VIPER).groupId];
  assert.notEqual(number(first), number(second));
  const freed = number(first);
  does('delete_objects', { refs: [{ kind: 'group', id: first }] });
  assert.equal(number(does('add_flight', VIPER).groupId), freed);
});

test('another task changes the actions that came with the first one, and never those that somebody added', async () => {
  const { store, does } = await scene();
  const { groupId } = does('add_flight', { ...VIPER, role: 'cap' });
  const placement = indexOf(store.state.docs.mission.root).groups.get(groupId),
    orbit = { number: 8, auto: false, enabled: true, id: 'Orbit', params: { altitude: 5000, pattern: 'Circle', speed: 150 } },
    later = { ...orbit, number: 1 };
  const points = ['route', 'points'];
  const edited = setIn(
    setIn(placement.table, [...points, 1, 'task', 'params', 'tasks', 8], orbit),
    [...points, 2, 'task', 'params', 'tasks', 1],
    later,
  );
  const table = withTask({ state: store.state, tables }, { ...placement, table: edited }, 'SEAD');
  const tasks = list(get(table, ...points, 1, 'task', 'params', 'tasks')).map(toJS);
  assert.deepEqual(tasks.map(said), ['SEAD', '1=2', '13=2', '19=true', '21=Air Defence;', 'EPLRS', '35=true', 'Orbit']);
  assert.deepEqual(
    tasks.map((t) => t.number),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.deepEqual(tasks.at(-1), orbit);
  assert.equal(get(table, ...points, 2), get(edited, ...points, 2), 'a point where nothing was automatic is the same table');
  const back = withTask({ state: store.state, tables }, { ...placement, table }, 'CAP');
  assert.equal(serialize(newDoc('group', back)), serialize(newDoc('group', edited)), 'there and back, nothing has changed');
});

test('the task that a flight has already changes nothing; another one is told to the group', async () => {
  const { store, does } = await scene();
  const { groupId } = does('add_flight', FULCRUM),
    before = store.state;
  does('set_task', { groupId, task: 'CAP' });
  assert.equal(store.state, before);
  assert.equal(does('set_task', { groupId, task: 'Ground Attack' }).role, 'strike');
  assert.equal(get(tableOf(store.state, groupId), 'task'), 'Ground Attack');
  assert.ok(!autoOf(store.state, groupId).some((task) => said(task) === 'CAP'));
});

// ---------------------------------------------------------------- real missions

const folder = process.env.MG_PRIVATE_MISSIONS,
  skip = !folder && 'MG_PRIVATE_MISSIONS is not set';
/** The values that the user sets by hand on an action that came by itself; its fields are still those of the editor. */
const SET_BY_HAND = ['EPLRS', 'ActivateBeacon', 'FAC'];
const shape = (value) =>
  value && typeof value === 'object'
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, shape(value[k])]),
      )
    : typeof value;

/** Two actions are the same, field by field; the kinds of targets are a set, whose order changed from one version of DCS to another. */
function sameAction(real, ours) {
  const { number, ...a } = structuredClone(real),
    { number: ourNumber, ...b } = structuredClone(ours);
  for (const it of [a, b]) {
    const params = it.params.action?.params;
    if (params?.noTargetTypes) params.noTargetTypes = Object.values(params.noTargetTypes).sort();
    // two parts of the value of a formation, which the panel of the editor adds when it was open
    for (const part of ['formationIndex', 'variantIndex']) delete params?.[part];
  }
  if (!SET_BY_HAND.includes(said(real))) return assert.deepEqual(a, b);
  const [inFile, made] = [shape(a), shape(b)];
  if (said(real) === 'FAC') return assert.deepEqual({ ...inFile, params: {} }, { ...made, params: {} });
  delete inFile.params.action.params.unitId; // which aircraft has the beacon, when it was chosen
  return assert.deepEqual(inFile, made);
}

test('the actions of the flights of real missions are the ones we give for the same task, field by field', { skip }, async (t) => {
  const seen = {};
  for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.miz'))) {
    const state = await openMiz(new Uint8Array(fs.readFileSync(path.join(folder, name))));
    for (const { table, category, country } of indexOf(state.docs.mission.root).all) {
      const type = get(table, 'units', 1, 'type'),
        task = get(table, 'task');
      if (!['plane', 'helicopter'].includes(category) || !typeInfo(tables, category, type)) continue;
      const real = list(get(table, 'route', 'points', 1, 'task', 'params', 'tasks'))
        .filter((entry) => get(entry, 'auto') === true)
        .map(toJS);
      const ours = automaticActions({ state, tables }, { category, type, country, task }, get(table, 'groupId')).map((action) =>
        toJS(fromJS(action)),
      );
      const places = real.map((action) => ours.findIndex((mine) => said(mine).split('=')[0] === said(action).split('=')[0]));
      assert.ok(
        places.every((place, i) => place >= 0 && (!i || place > places[i - 1])),
        `${type}, ${task}: ${real.map(said)}, not in the order of ${ours.map(said)}`,
      );
      real.forEach((action, i) => sameAction(action, ours[places[i]]));
      // the option 35 is younger than most of these flights; one that lacks more was changed by hand
      const lacks = ours.filter((action, i) => !places.includes(i) && said(action) !== '35=true');
      const count = (seen[task] ??= { flights: 0, whole: 0, with35: 0 });
      count.flights += 1;
      if (!lacks.length) count.whole += 1;
      if (real.length && real.length === ours.length) count.with35 += 1;
    }
  }
  for (const [task, { flights, whole, with35 }] of Object.entries(seen)) {
    t.diagnostic(`${task}: ${flights} flights, ${whole} with all our actions but perhaps the last, ${with35} with every one`);
    assert.ok(whole > 0, `${task}: no flight has all the actions we give`);
  }
});
