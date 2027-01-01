/** Who goes aboard what, and what an aircraft can take: what is known, and what nobody knows. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { check } from '../../../src/core/checks.js';
import { entriesOf } from '../../../src/core/entries.js';
import { roleFor } from '../../../src/core/job-roles.js';
import { get, list, setIn } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { taskParams } from '../../../src/core/ops/jobs.js';
import { pointsOf } from '../../../src/core/route.js';
import { withRoot } from '../../../src/core/state.js';
import { indexOf } from '../../../src/core/walk.js';
import { carriageOf } from '../../../src/core/carriage.js';
import { distance } from '../../../src/core/geo.js';
import { sentencesOf } from '../../../src/core/triggers/ours.js';
import { climbsAboard, crateRange, hasCabin, hasHook, isInfantry, liftersOf } from '../../../src/core/transport.js';
import { massLeft, menFor, menRoom, sharedOut, squadSizes, toShed } from '../../../src/core/transport.js';
import { groupById, groups, tasksAt } from '../../../src/core/views.js';
import { withAircraft, withTroops } from '../triggers/helpers.js';
import { ON_FOOT, handMadeTerrain, smallStore, tables } from './helpers.js';

const at = (x, y) => ({ x, y });
const RED = { side: 'red', country: 'USSR' },
  BLUE = { side: 'blue', country: 'CJTF Blue' };
const tableOf = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;

test('infantry and the shooters of portable missiles wait for a helicopter, a tank and a missile post do not', async () => {
  const types = ['Soldier M4', 'T-55', 'Soldier stinger', 'SA-18 Igla manpad', 'Stinger comm', 'SA-18 Igla-S comm', 'Mod soldier'];
  assert.deepEqual(types.map((type) => climbsAboard(tables, type)), [true, false, true, true, false, false, null]);
  const { does, refuses, store } = await smallStore();
  const wait = { index: 0, task: 'waitForTransport' };
  assert.equal(refuses('add_task', { groupId: 5, ...wait }, 'NOT_ON_FOOT').type, 'T-55');
  const put = (type) => does('add_group', { side: 'red', country: 'CJTF Red', pos: at(-22000, 80000), units: [{ type }] }).groupId;
  for (const type of ['Soldier AK', 'Soldier stinger']) does('add_task', { groupId: put(type), ...wait });
  assert.equal(refuses('add_task', { groupId: put('Stinger comm'), ...wait }, 'NOT_ON_FOOT').type, 'Stinger comm');
  assert.equal(isInfantry(tables, groupById(store.state, 5)), false);
});

test('a tank that waits for a helicopter already keeps what the file says, and it can be changed', async () => {
  const { does, store } = await smallStore(),
    point = { groupId: 5, index: 0 };
  for (const step of ON_FOOT) does(...step);
  const { taskIndex } = does('add_task', { ...point, task: 'waitForTransport' });
  does('set_unit', { unitId: 51, type: 'T-55' });
  does('change_task', { ...point, taskIndex, params: { radiusM: 300 } });
  assert.equal(tasksAt(store.state, 5, 0)[taskIndex].params.radiusM, 300);
});

test('what nobody knows is null, never no, and DCS says it of every helicopter of our tables', () => {
  const [known, lacking, unknown] = ['UH-1H', 'Ka-50', 'Mod helicopter'];
  assert.deepEqual([known, lacking, unknown].map((type) => hasCabin(tables, type)), [true, false, null]);
  assert.deepEqual(['SA342L', 'Mi-24V', unknown].map((type) => hasHook(tables, type)), [true, false, null]);
  assert.deepEqual([known, lacking, unknown].map((type) => menRoom(tables, type)), [14, 0, null]);
  const read = { ...tables, transports: { ...tables.transports, aircraft: { 'Mi-8MT': { roomKg: 2450 } } } };
  assert.equal(menRoom(read, 'Mi-8MT'), 24);
  const helicopters = Object.keys(tables.aircraft.types).filter((type) => tables.aircraft.types[type].helicopter);
  for (const type of helicopters) {
    const { cabin, hook, roomKg } = tables.transports.aircraft[type];
    assert.ok(typeof hook === 'boolean' && typeof cabin === 'boolean' && cabin === roomKg > 0, type);
  }
  // what DCS answered in flight for those that were tried
  assert.deepEqual(['UH-1H', 'Mi-8MT', 'Mi-24P', 'CH-47Fbl1'].map((type) => menRoom(tables, type)), [14, 24, 8, 44]);
});

test('no more men go in an aircraft than its cabin takes, whatever is asked; without a known cabin, as many as are asked', () => {
  const asked = (type, men) => menFor(tables, type, men);
  assert.deepEqual(['SH-60B', 'Ka-27', 'Mi-24P', 'UH-1H', 'Ka-50', 'Mod helicopter'].map((type) => asked(type, 8)), [4, 3, 8, 8, 8, 8]);
  assert.deepEqual([asked('CH-53E', 37), asked('UH-1H', 99)], [35, 14]);
});

test('a helicopter without a cabin takes nobody: no task for it, no transport, and nothing that tells it in another way', async () => {
  const { does, refuses, store } = await placed();
  const put = (type) => does('add_flight', { ...BLUE, type, count: 1, player: false, start: 'groundCold', pos: at(21500, 10000) }).groupId;
  does('carry_troops', { groupIds: [FIRST], flightId: LIFT, to: DROP });
  for (const type of ['Ka-50', 'AH-64D', 'SA342L', 'OH58D']) {
    const groupId = put(type),
      flight = groupById(store.state, groupId);
    for (const task of ['pickUp', 'dropOff']) {
      assert.equal(refuses('add_task', { groupId, index: 0, task, params: { groupIds: [FIRST] } }, 'NO_CABIN').type, type);
      assert.equal(roleFor(tables, store.state, flight, task), undefined);
    }
    refuses('carry_troops', { groupIds: [SECOND], flightId: groupId, to: DROP }, 'NO_CABIN');
  }
  // the triggers need no cabin: a flight of players takes them all the same
  const pilots = does('add_flight', { ...BLUE, type: 'SA342L', count: 1, player: true, start: 'groundCold', pos: at(21500, 10300) });
  assert.equal(does('carry_troops', { groupIds: [SECOND], flightId: pilots.groupId, to: DROP }).how, 'sentence');
});

test('a file that tells it to a helicopter without a cabin keeps it, a check says it and takes it away in one step', async () => {
  const { does, store } = await placed();
  does('carry_troops', { groupIds: [FIRST, SECOND], flightId: LIFT, to: DROP });
  const opened = await openMiz(await saveMiz(withAircraft(store.state, LIFT, 'Ka-50')));
  store.replace(opened, 'opened');
  const noCabin = () => check(store.state, { terrain: null, tables }).find(({ code }) => code === 'NO_CABIN');
  const { state, params: { found: [{ type, fix }, ...others] }, refs } = noCabin();
  assert.deepEqual([state, type, others, refs], ['toSee', 'Ka-50', [], [{ kind: 'group', id: LIFT }]]);
  assert.deepEqual(jobs(store.state, LIFT).slice(-2), [['pickUp'], ['dropOff']]);
  does('move_objects', { refs: [{ kind: 'group', id: LIFT }], byBearingDeg: 90, byDistanceM: 100 });
  assert.deepEqual(jobs(store.state, LIFT).slice(-2), [['pickUp'], ['dropOff']]);
  does(fix.op, fix.input);
  assert.deepEqual([noCabin().state, jobs(store.state, LIFT).flat()], ['good', []]);
});

test('the AI gets no more men than its cabin takes, before anything is shared out; players get what somebody says', async () => {
  const { does, store } = await placed();
  const sizes = (squads) => squads.map((id) => groupById(store.state, id).units.length);
  const byAi = does('carry_troops', { groupIds: [FIRST], flight: { type: 'SH-60B', count: 2, player: false }, to: DROP, menEach: 99 });
  assert.deepEqual(sizes(byAi.squads), [4, 4]);
  const few = does('carry_troops', { groupIds: [SECOND], flight: { type: 'SH-60B', count: 2, player: false }, to: DROP });
  assert.deepEqual(sizes(few.squads), [4, 4]);
  store.undo();
  const said = does('carry_troops', { groupIds: [SECOND], flight: { type: 'UH-1H', count: 1, player: true }, to: DROP, menEach: 5 });
  assert.deepEqual(sizes(said.squads), [4, 4]);
  // each aircraft has the squads that go in it
  const { route } = groupById(store.state, byAi.flightId),
    [{ params }] = tasksAt(store.state, byAi.flightId, 1).filter(({ task }) => task === 'pickUp');
  assert.deepEqual([route.length, params.groupIds], [4, byAi.squads]);
});

test('how long a flight is to wait for the men is no setting: DCS does not heed it, and what a file says stays', async () => {
  const { does, refuses, store } = await placed();
  does('carry_troops', { groupIds: [FIRST], flightId: LIFT, to: DROP });
  const index = jobs(store.state, LIFT).findIndex((all) => all.includes('pickUp')),
    taskIndex = tasksAt(store.state, LIFT, index).findIndex(({ task }) => task === 'pickUp'),
    point = { groupId: LIFT, index, taskIndex };
  assert.ok(!('durationS' in taskParams().pickUp.properties) && 'durationS' in taskParams().land.properties);
  refuses('change_task', { ...point, params: { durationS: 180 } }, 'UNKNOWN_FIELD');
  const entry = () => entriesOf(pointsOf(tableOf(store.state, LIFT))[index])[taskIndex],
    { path } = indexOf(store.state.docs.mission.root).groups.get(LIFT),
    way = [...path, 'route', 'points', index + 1, 'task', 'params', 'tasks', taskIndex + 1, 'params'];
  const root = setIn(setIn(store.state.docs.mission.root, [...way, 'durationFlag'], true), [...way, 'duration'], 180);
  store.replace(withRoot(store.state, 'mission', root), 'opened');
  does('change_task', { ...point, params: { pos: at(25000, 12000) } });
  assert.deepEqual(['durationFlag', 'duration', 'x'].map((name) => get(entry(), 'params', name)), [true, 180, 25000]);
});

test('an hour that somebody fixed after a stop is the one that the flight keeps: what it waited before is in it', async () => {
  const { does, store } = await placed();
  does('carry_troops', { groupIds: [FIRST], flight: { type: 'UH-1H', count: 1, player: false }, to: DROP });
  const { flightId, hours } = carriageOf(store.state, tables, FIRST),
    drop = () => groupById(store.state, flightId).route[2];
  assert.equal(Math.round(hours.toS - drop().etaS), 60 + 56 + 60);
  does('set_waypoint', { groupId: flightId, index: 2, etaS: Math.round(drop().etaS) + 180 });
  const now = carriageOf(store.state, tables, FIRST).hours;
  assert.ok(drop().timeLocked);
  assert.deepEqual([now.fromS, Math.round(now.toS - drop().etaS)], [hours.fromS, 60]);
});

test('the hours of a flight of the AI count its approach and its time on the ground, near those that were measured in DCS', async () => {
  // men, aircraft; then, in seconds after the hour of the point: the wheels down for them, and the wheels down to put them off
  const MEASURED = [['UH-1H', 1, 6, 65, 165], ['UH-1H', 1, 11, 65, 177], ['UH-1H', 1, 14, 65, 226], ['Mi-24P', 1, 8, 58, 157],
    ['Mi-8MT', 1, 24, 65, 256], ['CH-47Fbl1', 1, 30, 65, 396], ['UH-1H', 2, 16, 58, 228]];
  for (const [type, count, men, downS, offS] of MEASURED) {
    const { does, store } = await placed();
    const add = { ...BLUE, name: 'MEN', pos: at(25000, 10000), units: [{ type: 'Soldier M4', count: men }], spacingM: 8 },
      { groupId } = does('add_group', add),
      flight = { type, count, player: false };
    const { flightId } = does('carry_troops', { groupIds: [groupId], flight, to: DROP, menEach: men / count });
    const { hours } = carriageOf(store.state, tables, groupId),
      [, pick, drop] = groupById(store.state, flightId).route;
    assert.ok(Math.abs(hours.fromS - pick.etaS - downS) < 10, `${type}, ${men}: ${hours.fromS - pick.etaS} s`);
    // the hours of the route alone were wrong by 160 to 400 s
    const gapS = hours.toS - drop.etaS - offS;
    assert.ok(Math.abs(gapS) < 70 && Math.abs(gapS) < offS / 4, `${type}, ${men}: ${gapS} s`);
  }
});

test('men make as few squads as can be, and as even', () => {
  assert.deepEqual([squadSizes(8, 8), squadSizes(20, 8), squadSizes(9, 8), squadSizes(3, 1)], [[8], [7, 7, 6], [5, 4], [1, 1, 1]]);
});

test('troops are shared out one after the other, and by room as soon as the room of each is known', () => {
  const groups = [
    { id: 1, men: 4 },
    { id: 2, men: 8 },
    { id: 3, men: 8 },
    { id: 4, men: 3 },
  ];
  assert.deepEqual(sharedOut([{ id: 71, room: null }, { id: 72, room: 24 }], groups), { 71: [1, 3], 72: [2, 4] });
  // the largest first, each in the aircraft with the most room left
  assert.deepEqual(sharedOut([{ id: 71, room: 8 }, { id: 72, room: 24 }], groups), { 71: [1], 72: [2, 3, 4] });
  assert.deepEqual(sharedOut([{ id: 71, room: 12 }, { id: 72, room: 12 }], groups), { 71: [1, 2], 72: [3, 4] });
});

test('eight men are too many for a Huey with full tanks: what must come off is said', async () => {
  const { does, store } = await smallStore();
  const huey = { side: 'blue', country: 'USA', type: 'UH-1H', count: 1, player: true, start: 'groundCold', pos: at(20000, 0) };
  const { groupId } = does('add_flight', huey);
  does('set_payload', { groupId, pylons: {}, fuelShare: 1 });
  const table = tableOf(store.state, groupId),
    { leftKg } = massLeft(tables, list(get(table, 'units'))[0]);
  assert.equal(Math.round(leftKg), 796); // 4 310 − 2 883 − 631
  assert.equal(toShed(tables, 'helicopter', table, 700), null);
  const light = toShed(tables, 'helicopter', table, 800);
  assert.deepEqual(light, { type: 'UH-1H', overKg: 4, weaponsKg: 0, fuelShare: 0.99, bareShare: null, mostKg: light.mostKg });
  // a third of its fuel is 210 kg: the other two thirds may come off for the men
  assert.ok(light.mostKg > 1200 && light.mostKg < 1230, `${light.mostKg} kg`);
  const heavy = toShed(tables, 'helicopter', table, 1300);
  assert.deepEqual([heavy.fuelShare, heavy.bareShare], [null, null]);
  does('set_payload', { groupId, fuelShare: 0.99 });
  assert.equal(toShed(tables, 'helicopter', tableOf(store.state, groupId), 800), null);
  assert.equal(toShed(tables, 'vehicle', tableOf(store.state, 5), 800), null);
});

test('the stocks of a new mission let their goods out as crates, those of a file stay as they are', async () => {
  const fresh = blankMission(tables, { theatre: 'Syria', date: { Year: 1985, Month: 6, Day: 1 }, startS: 28800 }),
    airports = get(fresh.docs.warehouses.root, 'airports');
  assert.ok(airports.keys.length && airports.keys.every((id) => get(airports, id, 'dynamicCargo') === true));
  const { store, does } = await smallStore(),
    before = store.state.docs.warehouses.root;
  const said = (root) => get(root, 'airports').keys.map((id) => get(root, 'airports', id, 'dynamicCargo'));
  const { unitId } = does('add_static', { ...RED, type: 'Invisible FARP', pos: at(-22000, 70000) });
  assert.deepEqual(said(store.state.docs.warehouses.root), said(before));
  assert.equal(get(store.state.docs.warehouses.root, 'warehouses', unitId, 'dynamicCargo'), true);
});

// ---------------------------------------------------------------- the gesture

const DROP = at(30000, 20000);
const [FIRST, SECOND, LIFT] = [15, 16, 17];
/** What each point of a group tells it, by name; what DCS puts there by itself is left out. */
function jobs(state, id) {
  const own = (i) => tasksAt(state, id, i).filter(({ auto }) => !auto);
  return groupById(state, id).route.map((_, i) => own(i).map(({ task }) => task));
}
const placed = async () => withTroops(await smallStore({ terrain: handMadeTerrain() }));

test('a flight of the AI gets two points and its orders, the men wait where it lands, and all of it goes away again', async () => {
  const { does, store } = await placed();
  does('add_waypoint', { groupId: LIFT, point: { pos: at(25000, 15000) } });
  const before = [FIRST, SECOND, LIFT].map((id) => JSON.stringify([groupById(store.state, id).route.length, jobs(store.state, id)]));
  const input = { groupIds: [FIRST, SECOND], flightId: LIFT, to: DROP, language: 'fr' },
    { how, squads, sentenceId, warnings } = does('carry_troops', input);
  assert.deepEqual([how, squads, sentenceId, warnings], ['ai', [FIRST, SECOND], null, []]);
  const { route } = groupById(store.state, LIFT);
  assert.deepEqual(route.map(({ name }) => name).slice(-2), ['PRISE', 'DÉPOSE']);
  assert.deepEqual(jobs(store.state, LIFT).slice(-2), [['pickUp'], ['dropOff']]);
  assert.deepEqual(jobs(store.state, FIRST), [['waitForTransport']]);
  const [{ params }] = tasksAt(store.state, LIFT, route.length - 2).filter(({ task }) => task === 'pickUp'),
    men = [FIRST, SECOND].flatMap((id) => groupById(store.state, id).units);
  assert.ok(men.every((man) => distance(man, params.pos) > 30 && distance(man, params.pos) < 300));
  const { from, to, hours, ...carriage } = carriageOf(store.state, tables, SECOND);
  assert.deepEqual([carriage, from, to], [{ how: 'ai', flightId: LIFT, troops: [FIRST, SECOND] }, params.pos, DROP]);
  assert.ok(hours.fromS > route.at(-2).etaS && hours.toS > route.at(-1).etaS + hours.fromS - route.at(-2).etaS);
  // one of them stays: the other is still taken
  does('leave_troops', { groupIds: [FIRST] });
  assert.deepEqual(carriageOf(store.state, tables, SECOND).troops, [SECOND]);
  assert.equal(carriageOf(store.state, tables, FIRST), undefined);
  does('leave_troops', { groupIds: [SECOND] });
  const after = [FIRST, SECOND, LIFT].map((id) => JSON.stringify([groupById(store.state, id).route.length, jobs(store.state, id)]));
  assert.deepEqual(after, before);
});

test('a flight of players gets the sentence; another gesture changes the flight, and leaves nothing of the first one', async () => {
  const { does, store } = await placed();
  const flight = { type: 'UH-1H', count: 1, player: true };
  const made = does('carry_troops', { groupIds: [FIRST], flight, to: DROP, manKg: 90, language: 'fr' });
  assert.equal(made.how, 'sentence');
  const pilots = groupById(store.state, made.flightId),
    middle = groupById(store.state, FIRST);
  assert.ok(pilots.players === 1 && distance(pilots, middle) < 250);
  const [sentence] = sentencesOf(store.state, tables);
  assert.deepEqual([sentence.values.troops, sentence.values.manKg, sentence.name], [[FIRST], 90, 'Emmener des troupes']);
  assert.ok(Object.values(sentence.values).includes('Dépose'));
  does('carry_troops', { groupIds: [FIRST], flightId: LIFT, to: DROP });
  assert.deepEqual(sentencesOf(store.state, tables), []);
  assert.deepEqual(carriageOf(store.state, tables, FIRST).flightId, LIFT);
  does('carry_troops', { groupIds: [FIRST, SECOND], flightId: made.flightId, to: DROP });
  assert.deepEqual(jobs(store.state, FIRST), [[]]);
  assert.equal(sentencesOf(store.state, tables).length, 1);
  store.undo();
  assert.equal(carriageOf(store.state, tables, FIRST).flightId, LIFT);
});

test('a group that is too large is made into squads where it stands, and no man is lost or doubled', async () => {
  const { does, store } = await placed();
  const many = { ...BLUE, name: 'MANY', pos: at(25000, 10000), units: [{ type: 'Soldier M4', count: 20 }], spacingM: 8 },
    { groupId } = does('add_group', many),
    men = groupById(store.state, groupId).units;
  const { squads, warnings } = does('carry_troops', { groupIds: [groupId], flightId: LIFT, to: DROP });
  const parts = squads.map((id) => groupById(store.state, id));
  assert.deepEqual(parts.map(({ units }) => units.length), [7, 7, 6]);
  assert.deepEqual(parts.map(({ name }) => name), ['MANY', 'MANY-2', 'MANY-3']);
  assert.deepEqual(parts.flatMap(({ units }) => units.map(({ id, x, y }) => [id, x, y])), men.map(({ id, x, y }) => [id, x, y]));
  assert.ok(parts.every(({ x, y, units: [first] }) => x === first.x && y === first.y));
  assert.deepEqual(warnings.map(({ code }) => code), ['MORE_SQUADS_THAN_AIRCRAFT']);
});

test('a new flight of the AI comes from a few kilometres away, takes them and goes on', async () => {
  const { does, store } = await placed();
  const flight = { type: 'Mi-8MT', count: 1, player: false, country: 'CJTF Blue' },
    { flightId } = does('carry_troops', { groupIds: [FIRST], flight, to: DROP });
  assert.deepEqual(jobs(store.state, flightId), [[], ['pickUp'], ['dropOff'], []]);
  const [start] = groupById(store.state, flightId).route;
  assert.ok(start.altM > 0 && distance(start, groupById(store.state, FIRST)) > 5000);
});

test('a crate has the mass of its type, or the one that it is given, and keeps it in the file', async () => {
  const { does, store, refuses } = await smallStore();
  const { groupId } = does('add_static', { ...BLUE, type: 'ammo_cargo', pos: at(20000, 0) });
  const lookNow = () => groupById(store.state, groupId).units[0].look;
  assert.deepEqual([lookNow().mass, lookNow().canCargo, lookNow().shape_name], [1500, true, 'ammo_box_cargo']);
  does('set_load', { groupId, massKg: 900 });
  assert.equal(lookNow().mass, 900);
  const heavy = does('add_static', { ...BLUE, type: 'barrels_cargo', pos: at(20100, 0), massKg: 320 });
  assert.equal(groupById(store.state, heavy.groupId).units[0].look.mass, 320);
  // another type has its own mass, and a building has none
  does('set_unit', { unitId: groupById(store.state, groupId).units[0].id, type: 'm117_cargo' });
  assert.equal(lookNow().mass, 840);
  does('set_unit', { unitId: groupById(store.state, groupId).units[0].id, type: 'FARP Tent' });
  assert.deepEqual([lookNow().mass, lookNow().canCargo], [undefined, undefined]);
  assert.deepEqual(refuses('set_load', { groupId: heavy.groupId, massKg: 20000 }, 'BAD_VALUE').maximum, 10000);
  assert.deepEqual(crateRange(tables, 'barrels_cargo'), { minKg: 100, maxKg: 480, known: true });
  assert.deepEqual(crateRange(tables, 'Mod crate'), { minKg: 100, maxKg: 10000, known: false });
  const crates = Object.entries(tables.statics.types).filter(([, { category }]) => category === 'Cargos');
  assert.equal(crates.length, 24);
  for (const [type, { massKg, rangeKg: [least, most] }] of crates) assert.ok(massKg >= least && massKg <= most, type);
});

test('who can lift a load is told by what each can still take, and what nobody knows is said', async () => {
  const { does, store } = await smallStore();
  const put = (type) => does('add_flight', { ...BLUE, type, count: 1, player: false, start: 'groundCold', pos: at(20000, 0) }).groupId;
  for (const type of ['Mi-8MT', 'SA342L']) does('set_payload', { groupId: put(type), fuelShare: 1, pylons: {} });
  put('CH-53E');
  const flights = groups(store.state).filter(({ side }) => side === 'blue');
  const all = liftersOf(tables, flights, (id) => tableOf(store.state, id), 1500);
  assert.deepEqual(
    all.map(({ type, hook, lifts }) => [type, hook, lifts]),
    [
      ['Mi-8MT', true, true],
      ['SA342L', true, false],
      ['CH-53E', true, null],
    ],
  );
  assert.equal(all[0].leftKg, 2205);
  // without a hook nobody lifts anything, and DCS gives some hooks a limit
  for (const type of ['Mi-24V', 'CH-47Fbl1']) does('set_payload', { groupId: put(type), fuelShare: 0.3, pylons: {} });
  const two = groups(store.state).filter(({ side }) => side === 'blue').slice(-2),
    lifts = (massKg) => liftersOf(tables, two, (id) => tableOf(store.state, id), massKg).map((one) => [one.hook, one.hookKg, one.lifts]);
  assert.deepEqual(lifts(500), [[false, null, false], [true, 5000, true]]);
  assert.deepEqual(lifts(5500), [[false, null, false], [true, 5000, false]]);
});

test('set_unit refuses a type without a cabin as set_flight_type does, and neither holds a flight that already has one', async () => {
  const { does, refuses, store } = await placed();
  const flight = does('add_flight', { ...BLUE, type: 'UH-1H', count: 1, player: false, start: 'groundCold', pos: at(21500, 10000) });
  const [{ id: unitId }] = groupById(store.state, flight.groupId).units;
  does('carry_troops', { groupIds: [FIRST], flightId: flight.groupId, to: DROP });
  assert.equal(refuses('set_unit', { unitId, type: 'Ka-50' }, 'NO_CABIN').type, 'Ka-50');
  store.replace(withAircraft(store.state, flight.groupId, 'SA342L'), 'opened');
  does('set_unit', { unitId, type: 'Ka-50' });
  does('set_flight_type', { groupId: flight.groupId, type: 'SA342L' });
});
