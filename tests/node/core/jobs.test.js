/** What a group is told at a point: the forms of DCS, the order of the list, and what is refused rather than taken away in silence. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list, toJS } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { JOBS, JOB_NAMES, jobsFor, mayDo } from '../../../src/core/jobs.js';
import { optionsFor } from '../../../src/core/options.js';
import { taskParams } from '../../../src/core/ops/jobs.js';
import { groupById, tasksAt } from '../../../src/core/views.js';
import { referencesTo } from '../../../src/core/references.js';
import { indexOf } from '../../../src/core/walk.js';
import { ON_FOOT, changedLines, handMadeTerrain, smallStore, tables, textsOf, undoesAll } from './helpers.js';

const at = (x, y) => ({ x, y });
const entries = (state, id, index = 0) =>
  toJS(get(list(get(indexOf(state.docs.mission.root).groups.get(id).table, 'route', 'points'))[index], 'task', 'params', 'tasks'));
const last = (state, id, index) => entries(state, id, index).at(-1);

/** For each job: who is told, with which task of DCS, what he is told, and the form that the DCS editor writes. */
const AIM = {
  expend: 'Auto',
  attackQtyLimit: false,
  attackQty: 1,
  groupAttack: false,
  directionEnabled: false,
  direction: 0,
  altitudeEnabled: false,
};
const high = { ...AIM, altitude: 3000 };
const HIND = { side: 'red', country: 'USSR', type: 'Mi-24P', count: 2, player: false, start: 'air', pos: at(0, 0) };
const WAY = {
  route: [
    { pos: at(0, 20000), altRef: 'MSL', altM: 300 },
    { pos: at(0, 40000), altRef: 'MSL', altM: 300 },
  ],
};
const TARGETS = [
  'Fighters',
  'Multirole fighters',
  'Bombers',
  'Helicopters',
  'UAVs',
  'Infantry',
  'Fortifications',
  'Tanks',
  'IFV',
  'APC',
  'Artillery',
  'Unarmed vehicles',
  'AAA',
  'SR SAM',
  'MR SAM',
  'LR SAM',
  'Aircraft Carriers',
  'Cruisers',
  'Destroyers',
  'Frigates',
  'Corvettes',
  'Light armed ships',
  'Unarmed ships',
  'Submarines',
  'Cruise missiles',
  'Antiship Missiles',
  'AA Missiles',
  'AG Missiles',
  'SA Missiles',
];
const FORMS = {
  attackGroup: [13, 'CAS', { targetId: 4 }, { id: 'AttackGroup', params: { groupId: 4, weaponType: 9663676414, ...high } }],
  attackUnit: [13, 'CAS', { unitId: 61, weapon: 'guidedBombs' }, { id: 'AttackUnit', params: { unitId: 61, weaponType: 14, ...high } }],
  attackScenery: [
    'f16',
    'Pinpoint Strike',
    { pos: at(1, 2) },
    { id: 'AttackMapObject', params: { x: 1, y: 2, weaponType: 4030478, ...AIM, attackQtyLimit: true, altitude: 300 } },
  ],
  bombPoint: [
    13,
    'Ground Attack',
    { pos: at(1, 2), groupAttack: true, altM: 4000, fromDeg: 180 },
    {
      id: 'Bombing',
      params: {
        x: 1,
        y: 2,
        weaponType: 9663676414,
        ...AIM,
        groupAttack: true,
        directionEnabled: true,
        direction: Math.PI,
        altitudeEnabled: true,
        altitude: 4000,
        altitudeEdited: true,
      },
    },
  ],
  bombRunway: [
    13,
    'Runway Attack',
    { airbaseId: 14 },
    { id: 'BombingRunway', params: { runwayId: 14, ...high, expend: 'All', attackQtyLimit: true, groupAttack: true } },
  ],
  orbit: [
    13,
    'CAS',
    { pattern: 'raceTrack', altM: 7000, speedKmh: 720 },
    { id: 'Orbit', params: { pattern: 'Race-Track', altitude: 7000, speed: 200, altitudeEdited: true, speedEdited: true } },
  ],
  escort: [
    'f16',
    'Escort',
    { targetId: 12 },
    {
      id: 'Escort',
      params: {
        groupId: 12,
        pos: { x: -500, y: 0, z: 200 },
        lastWptIndexFlag: true,
        lastWptIndexFlagChangedManually: true,
        lastWptIndex: 2,
        engagementDistMax: 60000,
        targetTypes: ['Planes'],
        noTargetTypes: TARGETS.slice(3),
        value: 'Planes;',
      },
    },
  ],
  follow: [
    13,
    'CAS',
    { targetId: 12, offsetM: [-100, 10, 50] },
    {
      id: 'Follow',
      params: {
        groupId: 12,
        pos: { x: -100, y: 10, z: 50 },
        lastWptIndexFlag: true,
        lastWptIndexFlagChangedManually: true,
        lastWptIndex: 2,
      },
    },
  ],
  land: [
    'hind',
    'CAS',
    { pos: at(1, 2), durationS: 60 },
    {
      id: 'Land',
      params: { x: 1, y: 2, durationFlag: true, duration: 60, combatLandingFlag: false, directionEnabled: false, direction: 0 },
    },
  ],
  refuel: [13, 'CAS', {}, { id: 'Refueling', params: {} }],
  waitForTransport: [
    5,
    null,
    { radiusM: 300, carrier: 'Mi-8MT' },
    { id: 'EmbarkToTransport', params: { x: -22000, y: 64000, zoneRadius: 300, selectedType: 'Mi-8MT' } },
  ],
  pickUp: [
    'hind',
    'Transport',
    { groupIds: [5], pos: at(1, 2) },
    {
      id: 'Embarking',
      params: {
        x: 1,
        y: 2,
        durationFlag: false,
        duration: 300,
        groupsForEmbarking: [5],
        distributionFlag: false,
        distribution: { 142: [5], 143: {} },
        onStartMission: false,
      },
    },
  ],
  dropOff: ['hind', 'Transport', { groupIds: [5], pos: at(1, 2) }, { id: 'Disembarking', params: { x: 1, y: 2, groupsForEmbarking: [5] } }],
  fireAtPoint: [
    4,
    null,
    { pos: at(1, 2), radiusM: 50, rounds: 12 },
    {
      id: 'FireAtPoint',
      params: {
        x: 1,
        y: 2,
        zoneRadius: 50,
        templateId: '',
        expendQtyEnabled: true,
        expendQty: 12,
        alt_type: 1,
        weaponType: 52613349374,
        counterbattaryRadius: 0,
      },
    },
  ],
  hold: [4, null, {}, { id: 'Hold', params: { templateId: '' } }],
  engageGroup: [
    13,
    'CAS',
    { targetId: 14 },
    { id: 'EngageGroup', params: { visible: false, groupId: 14, priority: 1, weaponType: 1069547520 } },
  ],
  engageInZone: [
    13,
    'CAS',
    { pos: at(1, 2), radiusM: 9000, targets: ['air', 'groundUnits'] },
    {
      id: 'EngageTargetsInZone',
      params: {
        x: 1,
        y: 2,
        zoneRadius: 9000,
        targetTypes: ['Air', 'Ground Units'],
        noTargetTypes: TARGETS.slice(16),
        value: 'Air;Ground Units;',
        priority: 0,
      },
    },
  ],
  engageTargets: [
    13,
    'CAS',
    { targets: ['ships'], maxDistanceKm: 40 },
    {
      id: 'EngageTargets',
      params: {
        maxDistEnabled: true,
        maxDist: 40000,
        targetTypes: ['Ships'],
        noTargetTypes: [...TARGETS.slice(0, 16), ...TARGETS.slice(23)],
        value: 'Ships;',
        priority: 0,
      },
    },
  ],
  cap: ['f16', 'CAP', {}, { id: 'EngageTargets', key: 'CAP', params: { targetTypes: ['Air'], priority: 0 } }],
  sweep: ['f16', 'Fighter Sweep', {}, { id: 'EngageTargets', key: 'FighterSweep', params: { targetTypes: ['Planes'], priority: 0 } }],
  cas: [
    13,
    'CAS',
    {},
    { id: 'EngageTargets', key: 'CAS', params: { targetTypes: ['Helicopters', 'Ground Units', 'Light armed ships'], priority: 0 } },
  ],
  sead: ['f16', 'SEAD', {}, { id: 'EngageTargets', key: 'SEAD', params: { targetTypes: ['Air Defence'], priority: 0 } }],
  antiShip: ['f16', 'Antiship Strike', {}, { id: 'EngageTargets', key: 'AntiShip', params: { targetTypes: ['Ships'], priority: 0 } }],
  tanker: [12, 'Refueling', {}, { id: 'Tanker', params: {} }],
  awacs: ['awacs', 'AWACS', {}, { id: 'AWACS', params: {} }],
  fac: [
    13,
    'AFAC',
    { laserCode: 1688, mhz: 30.5, modulation: 'FM' },
    {
      id: 'FAC',
      params: { designation: 'Laser', datalink: true, laserCode: 1688, number: 1, callname: 1, frequency: 30500000, modulation: 1 },
    },
  ],
  designate: [
    13,
    'AFAC',
    { targetId: 4 },
    {
      id: 'FAC_AttackGroup',
      params: {
        groupId: 4,
        weaponType: 1073741822,
        designation: 'Auto',
        datalink: true,
        number: 1,
        callname: 1,
        frequency: 133000000,
        modulation: 0,
      },
    },
  ],
  setFrequency: [
    13,
    'CAS',
    { mhz: 251.5, modulation: 'AM' },
    { id: 'WrappedAction', params: { action: { id: 'SetFrequency', params: { frequency: 251500000, modulation: 0, power: 10 } } } },
  ],
  tacan: [
    12,
    'Refueling',
    { channel: 4, band: 'Y', callsign: 'TEX' },
    {
      id: 'WrappedAction',
      params: {
        action: {
          id: 'ActivateBeacon',
          params: {
            type: 4,
            system: 5,
            AA: false,
            callsign: 'TEX',
            channel: 4,
            modeChannel: 'Y',
            bearing: true,
            frequency: 1091000000,
            unitId: 121,
          },
        },
      },
    },
  ],
  icls: [
    10,
    null,
    { channel: 7, callsign: 'STN' },
    { id: 'WrappedAction', params: { action: { id: 'ActivateICLS', params: { type: 131584, channel: 7, unitId: 101, name: 'STN' } } } },
  ],
  link4: [
    10,
    null,
    { mhz: 331 },
    { id: 'WrappedAction', params: { action: { id: 'ActivateLink4', params: { unitId: 101, frequency: 331000000 } } } },
  ],
  acls: [10, null, {}, { id: 'WrappedAction', params: { action: { id: 'ActivateACLS', params: { unitId: 101 } } } }],
  switchWaypoint: [
    13,
    'CAS',
    { toIndex: 1 },
    { id: 'WrappedAction', params: { action: { id: 'SwitchWaypoint', params: { goToWaypointIndex: 2, fromWaypointIndex: 1 } } } },
  ],
  runScript: [13, 'CAS', { lua: 'x = 1' }, { id: 'WrappedAction', params: { action: { id: 'Script', params: { command: 'x = 1' } } } }],
};
const PUT = {
  hind: { ...HIND, ...WAY },
  f16: { ...HIND, ...WAY, side: 'blue', country: 'USA', type: 'F-16C_50' },
  awacs: { ...HIND, ...WAY, side: 'blue', country: 'USA', type: 'E-3A', count: 1 },
};

for (const job of JOB_NAMES) {
  test(`${job}: the form of the DCS editor, read back in the words of the API`, async () => {
    const { store, does } = await smallStore();
    const [who, task, params, form] = FORMS[job];
    const groupId = typeof who === 'number' ? who : does('add_flight', PUT[who]).groupId;
    if (task) does('set_task', { groupId, task });
    if (['pickUp', 'dropOff', 'waitForTransport'].includes(job)) for (const step of ON_FOOT) does(...step);
    if (job === 'pickUp' || job === 'dropOff') does('add_task', { groupId: 5, index: 0, task: 'waitForTransport' });
    const { taskIndex, tasks } = does('add_task', { groupId, index: 0, task: job, params });
    const made = entries(store.state, groupId)[taskIndex];
    assert.deepEqual(made, { number: taskIndex + 1, auto: false, enabled: true, ...form });
    // what is read back makes the same thing again
    const said = tasks[taskIndex];
    assert.equal(said.task, job);
    for (const [name, value] of Object.entries(params)) assert.deepEqual(said.params[name], value, name);
    if (!Object.values(JOBS[job]).includes(true) || JOBS[job].takesTime) {
      does('remove_task', { groupId, index: 0, taskIndex });
      does('add_task', { groupId, index: 0, task: job, params: said.params });
      assert.deepEqual(last(store.state, groupId, 0), { ...made, number: entries(store.state, groupId).length });
    }
  });
}

test('each thing to do has its form and its schema, and says it in plain JSON', () => {
  assert.deepEqual(Object.keys(taskParams()), JOB_NAMES);
  assert.deepEqual(JSON.parse(JSON.stringify(taskParams())), taskParams());
  assert.deepEqual(Object.keys(FORMS).sort(), [...JOB_NAMES].sort());
});

test('it goes where it is asked, and what was in the list keeps its text but for its number', async () => {
  const { store, does } = await smallStore(),
    before = textsOf(store.state);
  const { taskIndex, tasks } = does('add_task', { groupId: 12, index: 0, task: 'refuel', position: 0 });
  assert.deepEqual([taskIndex, tasks.map(({ dcs }) => dcs)], [0, ['Refueling', 'Tanker', 'EPLRS']]);
  assert.deepEqual(changedLines(before.mission, textsOf(store.state).mission).gone, []);
  undoesAll(store, before);
});

test('until says when it stops, when says on what it starts, as real missions have it', async () => {
  const { store, does } = await smallStore();
  does('add_task', { groupId: 13, index: 0, task: 'orbit', params: { pattern: 'circle' }, until: { durationS: 900, flag: 'go' } });
  assert.deepEqual(last(store.state, 13, 0), {
    number: 3,
    auto: false,
    enabled: true,
    id: 'ControlledTask',
    params: {
      task: { id: 'Orbit', params: { pattern: 'Circle', altitude: 3000, speed: 130, speedEdited: true } },
      stopCondition: { duration: 900, userFlag: 'go' },
    },
  });
  // it ends, so something can come after it
  const { tasks } = does('add_task', { groupId: 13, index: 0, task: 'switchWaypoint', params: { toIndex: 1 }, when: { chancePct: 50 } });
  assert.deepEqual([tasks[2].until, tasks[3].when, tasks[3].params], [{ durationS: 900, flag: 'go' }, { chancePct: 50 }, { toIndex: 1 }]);
  assert.equal(last(store.state, 13, 0).params.task.id, 'WrappedAction');
  const again = await openMiz(await saveMiz(store.state));
  assert.deepEqual(tasksAt(again, 13, 0), tasksAt(store.state, 13, 0));
});

test('what would never be reached is refused: after an orbit without an end, at its point or at a later one', async () => {
  const { does, refuses } = await smallStore();
  const bomb = { groupId: 13, task: 'attackGroup', params: { targetId: 4 } };
  does('add_task', { groupId: 13, index: 0, task: 'orbit', params: { pattern: 'circle' } });
  assert.deepEqual(refuses('add_task', { ...bomb, index: 0 }, 'NEVER_REACHED'), { after: 'orbit', taskIndex: 2 });
  assert.deepEqual(refuses('add_task', { ...bomb, index: 1 }, 'NEVER_REACHED'), { index: 0 });
  does('add_task', { ...bomb, index: 0, position: 0 });
  // the orbit itself cannot be put before what is there
  does('remove_task', { groupId: 13, index: 0 });
  does('add_task', { ...bomb, index: 0 });
  refuses('add_task', { groupId: 13, index: 0, position: 0, task: 'orbit', params: { pattern: 'circle' } }, 'NEVER_REACHED');
});

test('a flight is refused what the DCS editor would take away, and told which task allows it', async () => {
  const { does, refuses } = await smallStore();
  const bomb = { groupId: 13, index: 0, task: 'bombRunway', params: { airbaseId: 14 } };
  assert.deepEqual(refuses('add_task', bomb, 'TASK_NOT_FOR_ROLE'), { task: 'bombRunway', has: 'CAS', tasks: ['Runway Attack'] });
  does('set_task', { groupId: 13, task: 'Runway Attack' });
  does('add_task', bomb);
  assert.deepEqual(jobsFor('plane', 'Intercept').slice(0, 5), ['attackGroup', 'attackUnit', 'orbit', 'follow', 'refuel']);
  assert.ok(!mayDo('attackGroup', 'plane', 'Ground Attack') && mayDo('bombPoint', 'plane', 'Ground Attack'));
  assert.ok(mayDo('engageTargets', 'helicopter', 'Escort') && !mayDo('engageTargets', 'plane', 'Escort'));
});

test('a target is of the right side and of the right kind', async () => {
  const { does, refuses } = await smallStore({ terrain: handMadeTerrain() });
  const told = (task, params) => ({ groupId: 13, index: 0, task, params });
  const why = (task, params) => refuses('add_task', told(task, params), 'WRONG_TARGET').why;
  assert.equal(why('attackGroup', { targetId: 11 }), 'friendly');
  assert.deepEqual(refuses('add_task', told('attackGroup', { targetId: 6 }), 'WRONG_TARGET'), {
    field: 'targetId',
    why: 'static',
    id: 6,
    unitId: 61,
  });
  assert.equal(why('attackUnit', { unitId: 71 }), 'friendly');
  assert.equal(why('follow', { targetId: 13 }), 'itself');
  assert.equal(why('follow', { targetId: 14 }), 'enemy');
  assert.equal(why('follow', { targetId: 7 }), 'category');
  does('set_task', { groupId: 13, task: 'Runway Attack' });
  assert.equal(why('bombRunway', { airbaseId: 16 }), 'friendly');
  refuses('add_task', told('bombRunway', { airbaseId: 999 }), 'NOT_FOUND');
  const { groupId } = does('add_flight', { ...HIND, ...WAY, role: 'transport' });
  const pick = { groupId, index: 0, task: 'pickUp', params: { groupIds: [5] } };
  assert.equal(refuses('add_task', pick, 'WRONG_TARGET').why, 'notWaiting');
  refuses('add_task', { ...pick, params: { groupIds: [14] } }, 'WRONG_TARGET');
});

test('a weapon that is not for such a target, and a height for a helicopter, are refused', async () => {
  const { does, refuses } = await smallStore();
  const attack = (params) => ({ groupId: 13, index: 0, task: 'attackGroup', params: { targetId: 14, ...params } });
  assert.deepEqual(refuses('add_task', attack({ weapon: 'bombs' }), 'BAD_VALUE').allowed, ['auto', 'guns', 'airToAirMissiles']);
  const { groupId } = does('add_flight', { ...HIND, ...WAY });
  refuses('add_task', { ...attack({ targetId: 7, altM: 300 }), groupId }, 'NOT_FOR_CATEGORY');
  assert.equal(refuses('add_task', attack({ colour: 'red' }), 'UNKNOWN_FIELD').field, 'params.colour');
  refuses('add_task', { ...attack({}), task: 'switchWaypoint', params: { toIndex: 1 }, until: { durationS: 5 } }, 'BAD_VALUE');
});

test('of what a point has once, the new one takes the place of the old; the one of DCS does not come back beside it', async () => {
  const { store, does } = await smallStore();
  const beacon = (channel) => ({ groupId: 12, index: 0, task: 'tacan', params: { channel, band: 'X' } });
  assert.equal(does('add_task', beacon(5)).taskIndex, 2);
  assert.equal(does('add_task', beacon(6)).taskIndex, 2);
  assert.equal(entries(store.state, 12).length, 3);
  does('set_ai_option', { groupId: 11, option: 'noGroundAttack', value: false });
  does('set_task', { groupId: 11, task: 'Escort' });
  const said = entries(store.state, 11).filter(({ params }) => params.action?.params.name === 17);
  assert.deepEqual(
    said.map(({ auto, params }) => [auto, params.action.params.value]),
    [[false, false]],
  );
});

test('what a target is told about is known: it is said before the target goes away', async () => {
  const { store, does } = await smallStore();
  does('add_task', { groupId: 13, index: 0, task: 'attackUnit', params: { unitId: 42 } });
  const cites = (kind, id) => referencesTo(store.state, [{ kind, id }]).filter(({ by }) => by.kind === 'group' && by.id === 13);
  assert.deepEqual(
    cites('group', 4).map(({ field, breaks }) => [field, breaks]),
    [
      ['AttackGroup.groupId', true], // the file had it
      ['AttackUnit.unitId', true],
    ],
  );
  assert.equal(cites('group', 3).length, 0);
});

test('remove_task without a place takes away what somebody added, and leaves what DCS puts by itself', async () => {
  const { store, does } = await smallStore();
  does('set_task', { groupId: 11, task: 'Intercept' });
  const automatic = entries(store.state, 11);
  assert.ok(automatic.length > 3);
  does('add_task', { groupId: 11, index: 0, task: 'attackGroup', params: { targetId: 14 } });
  assert.deepEqual(does('remove_task', { groupId: 11, index: 0 }).tasks.length, automatic.length);
  assert.deepEqual(entries(store.state, 11), automatic);
  assert.equal(does('remove_task', { groupId: 11, index: 0, taskIndex: 0 }).tasks.length, automatic.length - 1);
});

test('an option in the words of the API: given, changed in its place, taken away', async () => {
  const { store, does, refuses } = await smallStore(),
    before = textsOf(store.state);
  const { options } = does('set_ai_option', { groupId: 13, option: 'roe', value: 'designatedOnly' });
  assert.equal(options.roe, 'designatedOnly');
  const count = entries(store.state, 13).length;
  does('set_ai_option', { groupId: 13, option: 'roe', value: 'hold' });
  assert.deepEqual(
    [entries(store.state, 13).length, last(store.state, 13).params.action],
    [count, { id: 'Option', params: { name: 0, value: 4 } }],
  );
  assert.equal(does('set_ai_option', { groupId: 13, option: 'roe', value: null }).options.roe, undefined);
  undoesAll(store, before);
  // a ground group that fires at will: the editor says 0, the scripts 2, the API one word
  assert.equal(tasksAt(store.state, 3, 0)[0].value, 'free');
  does('set_ai_option', { groupId: 3, option: 'roe', value: 'free' });
  assert.equal(entries(store.state, 3)[0].params.action.params.value, 0);
  assert.equal(groupById(store.state, 3).orders.roe, 2);
  assert.deepEqual(refuses('set_ai_option', { groupId: 3, option: 'dispersalS', value: -5 }, 'BAD_VALUE').maximum, 3600);
  assert.deepEqual(refuses('set_ai_option', { groupId: 13, option: 'silence', value: 1 }, 'BAD_VALUE').allowed, [true, false]);
});

test('a screen knows what each kind of group can be told', () => {
  const names = (category) => optionsFor(category).map(({ option }) => option);
  assert.deepEqual(names('ship'), ['roe', 'alarm', 'engageAirWeapons', 'interceptRangePct']);
  assert.ok(!names('helicopter').includes('ecm') && names('helicopter').includes('verticalTakeOff'));
  assert.deepEqual(optionsFor('vehicle').find(({ option }) => option === 'roe').values, ['free', 'returnFire', 'hold']);
  assert.deepEqual(jobsFor('ship', null), ['fireAtPoint', 'hold', 'tacan', 'icls', 'link4', 'acls', 'switchWaypoint', 'runScript']);
  assert.ok(tables.aircraft);
});

test('what we do not know is shown by its name in DCS, and stays to the byte when something is added', async () => {
  const { store, does } = await smallStore(),
    before = textsOf(store.state).mission.replace('["id"] = "Tanker"', '["id"] = "Aerobatics"');
  const strange = await smallStore({ changes: { mission: before } });
  assert.deepEqual(tasksAt(strange.store.state, 12, 0)[0].dcs, 'Aerobatics');
  assert.equal(tasksAt(strange.store.state, 12, 0)[0].task, null);
  strange.does('add_task', { groupId: 12, index: 0, task: 'refuel' });
  assert.deepEqual(changedLines(before, textsOf(strange.store.state).mission).gone, []);
  assert.equal(does('remove_task', { groupId: 12, index: 0 }).tasks.length, 0);
  assert.deepEqual(tasksAt(store.state, 999, 0), []);
});
