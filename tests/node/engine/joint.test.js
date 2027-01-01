/** Several flights together, each in its part: who opens the way, who keeps the sky, and everybody at his hour. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { hasFrequency } from '../../../src/core/fitness.js';
import { get } from '../../../src/core/lua.js';
import { FLIGHT_ROLES } from '../../../src/core/roles.js';
import { standsFor } from '../../../src/core/stands.js';
import { groups, tasksAt } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { createRandom, pick } from '../../../src/engine/random.js';
import { LEVELS } from '../../../src/engine/templates.js';
import { flatland } from './flatland.js';
import { judgeJoint } from './judge_joint.js';
import { DATES, apply, blank, firstMission, inSlot, orderWith, play, tables } from './mission_kit.js';
import { startMinAt } from './judge.js';
import { terrain as syria } from './theatre.js';

const SAID_BY_THE_DRAW = { ROUTE_UNDER_FIRE: 'WAY_UNDER_FIRE', BASE_UNDER_FIRE: 'BASE_UNDER_THREAT' };
const DRAWS = Number(process.env.MG_DRAWS || 1);
const MIRAGES = { type: 'Mirage-F1CE', count: 2, role: 'cap' };
const PHANTOMS = { type: 'F-4E-45MC', count: 2, role: 'strike' };
const HINDS = { type: 'Mi-24P', count: 4, role: 'strike' };
const FALCONS = { type: 'F-16C_50', count: 2, role: 'sead' };
const EAGLES = { type: 'F-15C', count: 2, role: 'escort' };
const byAi = (flight) => ({ ...flight, crew: 'ai' });
/** The set that this is all about: fighters over the objective, planes that open the way for helicopters, and somebody for the radars. */
const joint = (changes = {}, crew = (flight) => flight) => orderWith({
  period: 'modern', sessionMin: 90, extras: { fighters: true }, ...changes,
  players: { flights: [crew(MIRAGES), crew(PHANTOMS), HINDS, crew(FALCONS)], ...changes.players },
});
const teamIn = (state) => state.meta.generator.summary.package;
const codes = ({ refused }) => refused.map((r) => r.code);
const flightIn = (state, slot) => teamIn(state).flights.find((f) => f.slot === slot);

test('Mirages in the sky, Phantoms that open the way of four Hinds, Falcons for the radars: everybody in his place, whoever flies', () => {
  for (const sessionMin of [60, 90, 120]) for (const crew of [undefined, byAi]) for (let i = 0; i < 5 * DRAWS; i++) {
    const order = joint({ sessionMin, seed: `J${i}`, difficulty: LEVELS[i % 3], side: i % 2 ? 'red' : 'blue' }, crew);
    const { after, result } = play(order, syria);
    assert.ok(result.summary, JSON.stringify(result.refused));
    const { atS, flights } = teamIn(after);
    assert.deepEqual(flights.map((f) => f.role), ['cap', 'strike', 'strike', 'sead']);
    const [cap, attack, main, sead] = flights;
    assert.equal(main.atS, atS);
    assert.ok(cap.onStationS < attack.onStationS && sead.onStationS < attack.onStationS && attack.onStationS < atS);
    assert.ok(!codes(result).includes('TOO_SHORT_TOGETHER'), `${sessionMin} min are enough`);
    // what a check of the mission finds in a team, the draw has said itself
    const found = check(after, { terrain: syria, tables }).filter((c) => c.state === 'toSee').map((c) => c.code);
    assert.deepEqual(found.filter((code) => !codes(result).includes(SAID_BY_THE_DRAW[code])), []);
  }
});

test('helicopters leave first, and each one is told when to start its engines', () => {
  // to an objective that is far for them: nearer, they fly for less than the quarter of an hour that the cover is there before them
  const isFar = ({ result }) => result.summary.distanceM > 75000;
  for (let i = 0, isFound = false; !isFound; i++) {
    const mission = play(joint({ seed: i ? `S1x${i}` : 'S1' }), syria), [cap, attack, main] = teamIn(mission.after).flights;
    const hinds = groups(mission.after).find(({ id }) => id === main.groupId), at = { after: mission.after, terrain: syria };
    assert.deepEqual([main, attack].map((f) => f.takeOffS - f.startS), [startMinAt(hinds, at) * 60, 900]);
    isFound = isFar(mission);
    if (isFound) assert.ok(main.takeOffS < cap.takeOffS && cap.takeOffS < attack.takeOffS);
    assert.ok(i < 20, 'no objective is far');
  }
});

test('in 1985 the Falcon of the game is too recent: it is said, and the Phantoms can hunt radars instead', () => {
  const date = '1985-06-15';
  const { result } = play(joint({ period: 'coldWar', date }), syria);
  assert.ok(result.refused.some((r) => r.code === 'AIRCRAFT_TOO_RECENT' && r.params.type === FALCONS.type));
  const flights = [MIRAGES, PHANTOMS, HINDS, { ...PHANTOMS, role: 'sead' }];
  const { after, result: old } = play(joint({ period: 'coldWar', date, players: { flights } }), syria);
  assert.deepEqual(codes(old), []);
  assert.equal(inSlot(after, 'flight4')[0].task, 'SEAD');
});

test('without a role, each type does what nobody does yet, and what it can do that year', () => {
  const rolesOf = (genre, flights, changes) => {
    const { after } = play(orderWith({ genre, players: { flights }, ...changes }), flatland);
    return teamIn(after)?.flights.map((f) => f.role);
  };
  const plain = [MIRAGES, PHANTOMS, HINDS, FALCONS].map(({ type, count }) => ({ type, count }));
  assert.deepEqual(rolesOf('strike', plain, { period: 'modern' }), ['strike', 'cap', 'strike', 'sead']);
  assert.deepEqual(rolesOf('airDefence', [plain[2], plain[1]]), ['strike', 'sead']);
  assert.deepEqual(rolesOf('support', [plain[2], plain[1]]), ['support', 'support']);
  assert.equal(rolesOf('strike', [plain[1], plain[3]]), undefined, 'planes that nobody told apart go together, as before');
});

test('a flight alone, or several of the same kind without a role, are drawn as before: no team, no hour told', () => {
  const plain = { type: 'Mi-24P', count: 4 };
  for (const flights of [[plain], [plain, plain]]) {
    const { summary, operations } = play(orderWith({ players: { flights } }), flatland).result;
    assert.ok(!('package' in summary));
    assert.ok(!operations.some(({ op }) => op === 'add_task'));
    const same = flights.map((f) => ({ ...f, role: null, crew: 'players' }));
    assert.deepEqual(draw(orderWith({ players: { flights: same } }), { terrain: flatland, state: blank(), tables }).operations.slice(0, -1),
      operations.slice(0, -1));
  }
});

test('the enemy answers what comes: the fighters that were asked for, one for one at most; a radar for who hunts one; else neither', () => {
  const foes = (flights, changes) => {
    const { after, result } = play(joint({ players: { flights }, ...changes }), syria);
    const fighters = inSlot(after, 'fighters').reduce((sum, g) => sum + g.units.length, 0);
    return { fighters, radars: ['short', 'medium'].flatMap((slot) => inSlot(after, slot)).length, budget: result.summary.budget };
  };
  const objective = { kind: 'depot' };
  const unasked = { objective, extras: {} };
  const alone = foes([HINDS], unasked);
  assert.equal(foes([HINDS, MIRAGES], unasked).fighters, 0, 'nobody comes who was not asked for');
  const covered = foes([HINDS, MIRAGES], { objective });
  assert.deepEqual([alone.fighters, covered.fighters], [0, 2]);
  assert.equal(covered.budget - alone.budget, 4, 'the air cover brings its fighters, and no tank');
  assert.equal(foes([HINDS, MIRAGES], { objective, difficulty: 'easy' }).fighters, 1);
  assert.equal(foes([HINDS, MIRAGES], { objective, difficulty: 'hard' }).fighters, 3);
  for (let i = 0; i < 6; i++) assert.ok(foes([HINDS, FALCONS], { objective, seed: `F${i}` }).radars > 0);
});

test('a site that is silenced before the others come is told to them, and is no alert; one that nobody hunts still is', () => {
  const alerts = ['INITIAL_POINT_UNDER_FIRE', 'WAY_OUT_UNDER_FIRE', 'WAY_UNDER_FIRE'];
  const seeds = Array.from({ length: 20 }, (_, i) => `J${i}`);
  const over = (flights) => seeds.map((seed) => play(joint({ seed, sessionMin: 60, players: { flights } }), syria));
  const hunted = over([MIRAGES, PHANTOMS, HINDS, FALCONS]);
  const told = hunted.filter(({ after }) => teamIn(after).flights.some((f) => f.why.some((w) => w.code === 'SILENCED_BEFORE')));
  assert.ok(told.length > 10);
  const alerted = (missions) => missions.filter(({ result }) => alerts.some((code) => codes(result).includes(code))).length;
  assert.ok(alerted(hunted) <= hunted.length / 4, `${alerted(hunted)} alerts, for a second site that nobody hunts`);
  // before the hunters are on station, it is as dangerous as ever
  const unhunted = ({ meta, ...state }) => {
    const { generator } = meta, { summary } = generator;
    const flights = summary.package.flights.map((f) => (f.role === 'sead' ? { ...f, onStationS: f.untilS } : f));
    return { ...state, meta: { ...meta, generator: { ...generator, summary: { ...summary, package: { ...summary.package, flights } } } } };
  };
  const found = (one) => check(one, { terrain: syria, tables }).some((c) => c.code === 'ROUTE_UNDER_FIRE' && c.state === 'toSee');
  const quiet = told.filter(({ result }) => !alerts.some((code) => codes(result).includes(code))).map(({ after }) => after);
  assert.ok(quiet.length && !quiet.some(found));
  // most of these sites cover the objective too, and there is no way round those: on some maps it takes more draws to meet another
  const isDangerous = (state) => found(unhunted(state));
  const flights = [MIRAGES, PHANTOMS, HINDS, FALCONS];
  const oneMore = (_, i) => play(joint({ seed: `K${i}`, sessionMin: 90, players: { flights } }), syria);
  assert.ok(quiet.some(isDangerous) || Array.from({ length: 40 }, oneMore).some(({ after }) => isDangerous(after)));
});

test('each flight has its own frequency, and all of them one: in the bands of their radios, on the first channels of the players', () => {
  const { after } = play(joint({}, (flight) => (flight === FALCONS ? byAi(flight) : flight)), syria);
  const { commonMhz, flights } = teamIn(after);
  const all = flights.map(({ name }) => groups(after).find((g) => g.name === name));
  const mhz = [...all.map((g) => g.frequencyMhz), commonMhz].sort((a, b) => a - b);
  assert.ok(mhz.every((one, i) => i === 0 || one - mhz[i - 1] >= 1), mhz.join());
  all.forEach((g) => [g.frequencyMhz, commonMhz].forEach((one) => assert.ok(hasFrequency(tables, g.category, g.units[0].type, one))));
  const tableOf = ({ id }) => indexOf(after.docs.mission.root).groups.get(id).table;
  const channels = (g) => [1, 2].map((n) => get(tableOf(g), 'units', 1, 'Radio', 1, 'channels', n));
  assert.deepEqual(all.slice(0, 3).map(channels), all.slice(0, 3).map((g) => [g.frequencyMhz, commonMhz]));
  // where our tables do not know the radios, everybody stays around what DCS gives such an aircraft
  const unknown = teamIn(play(joint({ players: { flights: [HINDS, { ...EAGLES, role: 'cap' }] } }), syria).after);
  assert.ok(unknown.commonMhz >= 118 && unknown.commonMhz <= 148);
});

test('an escort goes with the attack, not with helicopters: over these, it keeps the sky', () => {
  const { after } = play(joint({ players: { flights: [PHANTOMS, EAGLES].map(byAi) } }), syria);
  const [led, escort] = ['flight1', 'flight2'].map((slot) => inSlot(after, slot)[0]);
  const { params } = tasksAt(after, escort.id, 1).find((t) => t.task === 'escort');
  assert.equal(params.targetId, led.id);
  assert.equal(led.route[params.untilIndex - 1].name, 'OBJ', 'as far as the first point after the objective');
  const { after: slow, result } = play(joint({ players: { flights: [HINDS, EAGLES] } }), syria);
  assert.ok(codes(result).includes('ESCORT_AS_CAP'));
  assert.equal(flightIn(slow, 'flight2').role, 'cap');
});

test('what does not go together is said, and the mission is drawn all the same', () => {
  const said = (flights, changes) => {
    const { result } = play(joint({ players: { flights }, ...changes }), syria);
    assert.ok(result.summary);
    return codes(result);
  };
  assert.ok(said([MIRAGES]).includes('NOBODY_TO_COVER'));
  assert.ok(said([FALCONS]).includes('NOBODY_STRIKES'));
  assert.ok(!said([FALCONS], { genre: 'airDefence' }).includes('NOBODY_STRIKES'));
  assert.ok(said([HINDS, { ...MIRAGES, role: 'sead' }]).includes('ROLE_NOT_POSSIBLE'));
  assert.ok(said([MIRAGES, PHANTOMS, HINDS, FALCONS], { sessionMin: 45 }).includes('TOO_SHORT_TOGETHER'));
  assert.ok(said([MIRAGES, byAi(HINDS)], { objective: { kind: 'bridge' } }).includes('AI_CANNOT_STRIKE'));
});

/** Has the airfield of the fighters stands for all those of the team who are there, and for two more, whatever their type? */
function hasRoomForTwoMore({ after }) {
  const team = ['flight1', 'flight2', 'flight3', 'flight4'].flatMap((slot) => inSlot(after, slot)), { airbaseId } = team[0].route[0];
  const guests = team.filter(({ route: [{ airbaseId: theirs }] }) => theirs === airbaseId);
  const wanted = guests.reduce((sum, { units }) => sum + units.length, 2);
  return guests.every(({ category, units: [{ type }] }) => (
    standsFor({ state: blank(), terrain: syria, tables }, airbaseId, category, type).length >= wanted));
}

test('another number of fighters, or another crew, leaves everybody else where they were', () => {
  const order = (seed, flights) => joint({ seed, players: { flights } });
  // where the fighters have room for two more: an airfield that is full sends the next flight to another one, and its way changes
  const first = firstMission((i) => order(i ? `S1n${i}` : 'S1', [MIRAGES, PHANTOMS, HINDS, FALCONS]), syria, hasRoomForTwoMore);
  const placesIn = ({ after }) => (slot) => inSlot(after, slot)[0].route.map(({ x, y }) => [Math.round(x), Math.round(y)]);
  const placesOf = (flights) => placesIn(play(order(first.order.seed, flights), syria));
  const before = placesIn(first);
  const after = placesOf([byAi(MIRAGES), PHANTOMS, HINDS, FALCONS]);
  ['flight1', 'flight2', 'flight3', 'flight4', 'fighters'].forEach((slot) => assert.deepEqual(after(slot), before(slot), slot));
  const more = placesOf([{ ...MIRAGES, count: 4 }, PHANTOMS, HINDS, FALCONS]);
  // the first point is a stand
  ['flight2', 'flight3', 'flight4'].forEach((slot) => assert.deepEqual(more(slot).slice(1), before(slot).slice(1), slot));
});

test('the same order gives the same team again, on the mission that it was drawn in', () => {
  const order = joint();
  const first = play(order, syria);
  const second = play(order, syria, first.after);
  assert.deepEqual(teamIn(second.after).flights.map(({ targetId, ...f }) => f), teamIn(first.after).flights.map(({ targetId, ...f }) => f));
  assert.equal(groups(second.after).length, groups(first.after).length);
});

test('one of the team was given other weapons or another name: it keeps them, and its part in the next draw, whoever flies it', () => {
  for (const crew of [(flight) => flight, byAi]) {
    const { after } = play(joint({}, crew), syria);
    const [cap] = inSlot(after, 'flight1');
    const named = apply(after, [{ op: 'set_group', input: { groupId: cap.id, name: 'Sabre' } }], syria);
    const flights = [{ groupId: cap.id }, crew(PHANTOMS), HINDS, crew(FALCONS)];
    const { after: next, result } = play(joint({ seed: 'other', players: { flights } }), syria, named);
    assert.ok(!codes(result).includes('ROUTE_KEPT'));
    const { name, role, crew: flownBy, startS } = flightIn(next, 'flight1');
    assert.deepEqual([name, role, flownBy], ['Sabre', 'cap', crew(MIRAGES).crew ?? 'players']);
    const { id, route } = groups(next).find((g) => g.id === cap.id);
    assert.equal(tasksAt(next, id, 1).filter((t) => t.task === 'orbit').length, 1);
    if (flownBy === 'ai') assert.equal(Math.round(route[0].etaS), startS);
    assert.equal(teamIn(next).flights.length, 4);
  }
});

test('any set of one to six flights, any genre: everybody has his place, or it is said', () => {
  const types = ['Mi-24P', 'UH-1H', 'Ka-50', 'AH-64D_BLK_II', 'F-4E-45MC', 'F-16C_50', 'Mirage-F1CE', 'A-10C_2', 'Su-25T', 'MiG-21Bis',
    'F-15C', 'AJS37', 'M-2000C', 'FA-18C_hornet'];
  const [without, said] = [{}, {}];
  const count = 60 * DRAWS;
  for (let i = 0; i < count; i++) {
    const random = createRandom('team', i);
    const genre = pick(random, Object.keys(GENRES));
    const period = pick(random, Object.keys(DATES));
    const flights = Array.from({ length: 1 + Math.floor(random() * 6) }, () => {
      const [role, crew] = [pick(random, [undefined, ...FLIGHT_ROLES]), pick(random, ['players', 'players', 'ai'])];
      return { type: pick(random, types), count: 1 + Math.floor(random() * 4), crew, ...(role && { role }) };
    });
    // in a mission of transport, somebody has room for the men
    if (genre === 'transport') flights[0] = { type: pick(random, ['Mi-8MT', 'UH-1H']), count: flights[0].count };
    const order = orderWith({ genre, period, seed: `T${i}`, side: pick(random, ['blue', 'red']), difficulty: pick(random, LEVELS),
      sessionMin: pick(random, [60, 90, 120, 180]), players: { flights }, extras: { fighters: random() < 0.4, patrols: random() < 0.4 } });
    const { result } = play(order, syria);
    codes(result).forEach((code) => { said[code] = (said[code] ?? 0) + 1; });
    if (!result.summary) without[result.refused[0].code] = (without[result.refused[0].code] ?? 0) + 1;
  }
  console.log(`# ${count} sets of flights; not drawn: ${JSON.stringify(without)}; said: ${JSON.stringify(said)}`);
  assert.ok(Object.values(without).reduce((a, b) => a + b, 0) <= count / 20, JSON.stringify(without));
});

// ---- the judge must see what is wrong too: each case spoils a good mission in one way

test('the judge of the teams sees who is late, who comes too close, who flies under fire and who has nothing to do', () => {
  const order = joint({}, byAi);
  const { before, after, result } = play(order, syria);
  const verdict = (state) => judgeJoint({ before, after: state }, order, result, { terrain: syria, tables });
  const says = (state, rule) => assert.ok(verdict(state).some((line) => line.startsWith(rule)), `${rule}: ${verdict(state)}`);
  assert.deepEqual(verdict(after), []);
  const told = (slot, change) => {
    const { generator } = after.meta;
    const { package: team } = generator.summary;
    const flights = team.flights.map((f) => (f.slot === slot ? { ...f, ...change(f) } : f));
    const summary = { ...generator.summary, package: { ...team, flights } };
    return { ...after, meta: { ...after.meta, generator: { ...generator, summary } } };
  };
  says(told('flight1', (f) => ({ onStationS: f.onStationS + 180 })), 'J2');
  says(told('flight3', (f) => ({ takeOffS: f.takeOffS - 300, startS: f.startS - 300 })), 'J2 take-off');
  says(told('flight2', (f) => ({ startS: f.takeOffS - 60 })), 'J2 no time to start');
  const anywhere = { ...syria, ground: () => 'free' };
  const rerouted = (slot, change) => {
    const { id, route } = inSlot(after, slot)[0];
    const points = route.slice(1).map((p, i) => change({ pos: { x: p.x, y: p.y }, name: p.name, altM: p.altM, altRef: p.altRef,
      ...(p.timeLocked ? { etaS: p.etaS } : { speedKmh: p.speedKmh }) }, i));
    return apply(after, [{ op: 'set_route', input: { groupId: id, points, touch: false } }], anywhere);
  };
  const at = ({ x, y }) => ({ x, y });
  const over = (p, i) => (i === 0 ? { ...p, pos: at(after.meta.generator.summary.objective) } : p);
  says(rerouted('flight1', over), 'J6 cap in range');
  const hinds = inSlot(after, 'flight3')[0].route;
  says(rerouted('flight2', (p) => (p.name === 'IP' ? { ...p, pos: at(hinds.find((q) => q.name === 'IP')) } : p)), 'J5 passes close');
  const { id } = inSlot(after, 'flight4')[0];
  const [first] = tasksAt(after, id, 1);
  assert.equal(first.task, 'engageGroup');
  says(apply(after, [{ op: 'remove_task', input: { groupId: id, index: 1, taskIndex: 0 } }], syria), 'J12');
});
