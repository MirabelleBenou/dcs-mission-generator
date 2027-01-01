/** What a training keeps of its mission: who flies, from where, with what, on which day; and what it says of itself. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setIn } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { withMeta, withRoot } from '../../../src/core/state.js';
import { briefing, clock, groups, rawGroup, weather, zones } from '../../../src/core/views.js';
import { createRandom } from '../../../src/engine/random.js';
import { trainingFrom } from '../../../src/engine/training.js';
import { withDcsTexts } from '../../../src/export/in_dcs.js';
import { EVERYTHING, apply, blank, inSlot, named, orderWith, play, tables } from './mission_kit.js';
import { withFileRules } from '../triggers/helpers.js';
import { flatland } from './flatland.js';
import { clearNear, far as FAR, ours, terrain, theirs } from './theatre.js';

const HINDS = { type: 'Mi-24P', count: 4 };
const FOUR = [HINDS, { type: 'Mirage-F1CE', count: 2, role: 'cap', crew: 'ai' }, { type: 'F-4E-45MC', count: 2, role: 'strike' },
  { type: 'F-16C_50', count: 2, role: 'sead' }];
const SLOTS = FOUR.map((_, i) => `flight${i + 1}`);
const context = { terrain, tables };
const real = (changes = {}, before) => play(orderWith({ period: 'modern', sessionMin: 90, seed: 'REAL-3', lang: 'fr', extras: EVERYTHING,
  ...changes, players: { flights: FOUR, ...changes.players } }), terrain, before).after;
const train = (state, wanted = {}) => {
  const made = trainingFrom(state, { ...context, random: createRandom('chance'), ...wanted });
  assert.ok(made.state, JSON.stringify(made.problem));
  return made;
};
const flights = (state) => groups(state).filter((g) => g.meta?.role === 'flight' || g.players);
const teamOf = (state) => state.meta.generator.summary.package;
const objectiveOf = (state) => state.meta.generator.summary.objective;
const roundedOf = ({ x, y }) => ({ x: Math.round(x), y: Math.round(y) });
const away = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** What the crew finds when it climbs in. The mission has every aircraft look to its first point: that is no longer the same. */
const IN_IT = ['name', 'type', 'x', 'y', 'payload', 'livery_id', 'parking', 'Radio'];
const cockpits = (state) => flights(state).map((g) => ({ name: g.name, players: g.players, frequencyMhz: g.frequencyMhz,
  base: g.route[0].airbaseId, units: Object.values(rawGroup(state, g.id).units).map((unit) => IN_IT.map((key) => [key, unit[key]])) }));

test('the same crews in the same aircraft on the same stands, on the same day under the same sky', () => {
  const before = apply(blank(), [{ op: 'set_date_time', input: { date: '2008-03-04', startS: 20000 } },
    { op: 'set_weather', input: { temperatureC: 3, qnhHpa: 1002, winds: [{ altM: 0, fromDeg: 210, speedKmh: 20 }] } }], terrain);
  const mission = real({ date: '2008-03-04', startS: 20000 }, before);
  const hinds = inSlot(mission, 'flight1')[0];
  const own = apply(mission, [{ op: 'set_group', input: { groupId: hinds.id, name: 'Taureau 1' } },
    { op: 'set_payload', input: { groupId: hinds.id, fuelShare: 0.6 } }], terrain);
  for (const around of ['same', 'twin']) {
    const { state } = train(own, { around });
    assert.deepEqual(cockpits(state), cockpits(own), around);
    assert.deepEqual([clock(state), weather(state)], [clock(own), weather(own)]);
  }
});

test('a team keeps its parts, its hours among them and its common frequency', () => {
  const mission = real(), { state } = train(mission);
  const [was, is] = [mission, state].map(teamOf);
  const partOf = ({ name, role, crew, count }) => ({ name, role, crew, count });
  assert.deepEqual(is.flights.map(partOf), was.flights.map(partOf));
  assert.equal(is.commonMhz, was.commonMhz);
  // the patrol and those who open the way are there as long before the main flight as they were
  const hours = (team) => team.flights.map(({ role, onStationS, untilS }) => ({
    cap: [onStationS - team.atS, untilS - team.atS], sead: [untilS - team.atS] }[role] ?? [onStationS - team.atS]));
  assert.deepEqual(hours(is), hours(was));
});

test('an hour that somebody gave to a flight is still his; the others are in their aircraft from the start', () => {
  const mission = real(), jets = inSlot(mission, 'flight3')[0];
  const later = apply(mission, [{ op: 'set_start', input: { groupId: jets.id, start: 'parkingCold', startS: 1500 } }], terrain);
  const startOf = (state) => named(state, jets.name).route[0].etaS;
  assert.equal(startOf(train(later).state), 1500);
  assert.equal(startOf(train(mission).state), 0);
});

test('helicopters that left from a pad of the draw have another one, near the new objective', () => {
  // all that is held is in the south, and what is asked in the north
  const far = apply(blank(), flatland.airfields.map((a) => (
    { op: 'set_airbase', input: { airbaseId: a.id, side: a.name === 'South' ? 'blue' : 'red' } })), flatland);
  const { after: mission } = play(orderWith({ sessionMin: 90, objective: { near: { x: 60000, y: 20000 } },
    players: { flights: [HINDS], farp: true } }), flatland, far);
  const { state } = train(mission, { terrain: flatland });
  const [was, is] = [mission, state].map((s) => inSlot(s, 'farp')[0]);
  assert.ok(was && is && away(was, is) > 1000);
  assert.ok(away(inSlot(state, 'flight1')[0], is) < 1000, 'they start from it');
});

test('what somebody made the objective stays the objective around the same place, and only there', () => {
  const units = [{ type: 'T-55' }, { type: 'Ural-375' }], pos = clearNear(roundedOf(objectiveOf(real())));
  const depot = { side: 'red', country: 'CJTF Red', pos, name: 'Le dépôt', units };
  const before = apply(blank(), [{ op: 'add_group', input: depot }], terrain);
  const { id } = named(before, 'Le dépôt'), mission = real({ objective: { groupId: id }, players: { flights: [HINDS] } }, before);
  const [same, twin] = ['same', 'twin'].map((around) => train(mission, { around }));
  assert.equal(same.state.meta.objective.group, named(same.state, 'Le dépôt').id);
  assert.deepEqual([same.stays.groups, same.stays.aim, same.left.aim], [['Le dépôt'], { group: 'Le dépôt' }, null], 'it is said');
  assert.ok(away(named(same.state, 'Le dépôt'), pos) < 1);
  // elsewhere, it would be the answer: it does not go, and that is said
  assert.deepEqual([twin.stays.groups, twin.stays.aim, twin.left.aim], [[], null, { group: 'Le dépôt' }]);
  assert.equal(named(twin.state, 'Le dépôt'), undefined);
  assert.ok(away(objectiveOf(twin.state), objectiveOf(mission)) >= 5000);
});

test('around the same place, another bridge is taken when there is one as near', () => {
  // over the river of the made-up map there is one every 10 km, less than that from most places of the ring
  const bridges = flatland.bridges.flatMap((b) => [b, { ...b, id: b.id + 100, y: b.y + 5000 }]), map = { ...flatland, bridges };
  const others = Array.from({ length: 12 }, (_, i) => {
    const { after } = play(orderWith({ seed: `B${i}`, lang: 'fr', objective: { kind: 'bridge' }, players: { flights: [HINDS] } }), map);
    const { state } = train(after, { terrain: map, around: 'same', random: createRandom('bridge', i) });
    return away(objectiveOf(state), objectiveOf(after));
  });
  const isOther = (metres) => metres > 300 && metres <= 10000;
  assert.ok(others.filter(isOther).length >= 11, others.map(Math.round).join());
});

test('one step easier, down to the easiest', () => {
  const easier = (difficulty) => train(real({ difficulty, players: { flights: [HINDS] } }), { easier: true }).state;
  const levels = ['hard', 'normal', 'easy'].map((level) => easier(level).meta.generator.order.difficulty);
  assert.deepEqual(levels, ['normal', 'easy', 'easy']);
});

test('its title and its briefing say that it is a training, in the language that was asked', () => {
  const mission = real();
  const said = { fr: [/^Entraînement – ./, /^Entraînement : mêmes vols/m], en: [/^Training – ./, /^Training: the same/m] };
  for (const [lang, [title, line]] of Object.entries(said)) {
    const { state } = train(mission, { lang });
    assert.match(briefing(state).title, title);
    assert.notEqual(briefing(state).title.split(' – ')[1], briefing(mission).title);
    const { state: written } = withDcsTexts(state, { tables, terrain, lang, intel: 'known' });
    assert.match(briefing(written).situation, line);
  }
});

test('it is a mission like any other: it opens again, and the next draw makes it anew', async () => {
  const state = await openMiz(await saveMiz(train(real()).state));
  const { order, summary } = state.meta.generator;
  ['form', 'players', 'objective', 'extras'].forEach((key) => assert.ok(!(key in order), `nothing to play it back from: ${key}`));
  const there = summary.package.flights.map(({ name, role, crew }) => ({ groupId: named(state, name).id, role, crew }));
  const next = { ...orderWith(), ...order, seed: 'NEXT', date: clock(state).date, players: { flights: there } };
  const again = play(next, terrain, state);
  assert.ok(again.result.summary);
  assert.equal(flights(again.after).length, 4);
});

test('a zone and a target that somebody placed stay; without a draw, there is nothing to train for', () => {
  const his = [{ op: 'add_zone', input: { name: 'Attente', shape: 'circle', pos: FAR, radiusM: 500 } },
    { op: 'add_target', input: { kind: 'building', pos: { x: FAR.x + 900, y: FAR.y }, name: 'La grange' } }];
  const { state, stays } = train(real({ players: { flights: [HINDS] } }, apply(blank(), his, terrain)));
  assert.ok(zones(state).some((z) => z.name === 'Attente'));
  assert.ok(state.meta.targets.some((t) => t.name === 'La grange' || t.source !== 'generated'));
  assert.ok(stays.zones >= 1);
  assert.deepEqual(trainingFrom(blank(), { ...context, random: createRandom('chance') }), { problem: { code: 'NOT_DRAWN' } });
});

/** What a crew has that is a number or a name given in the order of the mission. */
const NUMBERS = ['unitId', 'callsign', 'onboard_num'];
const numbersOf = (state) => flights(state).toSorted((a, b) => a.name.localeCompare(b.name)).map((g) => [g.id, g.frequencyMhz,
  ...Object.values(rawGroup(state, g.id).units).flatMap((unit) => NUMBERS.map((key) => JSON.stringify(unit[key])))]);

test('the numbers, the callsigns and the frequencies of the flights are those of any training: they say nothing of the enemy', () => {
  const missions = ['easy', 'normal', 'hard'].map((difficulty, i) => real({ difficulty, seed: `N${i}`, side: 'blue' }));
  const counted = missions.map((mission) => groups(mission).filter((g) => g.side === 'red').length);
  assert.ok(new Set(counted).size > 1, 'these missions do not have as many groups');
  const [first, ...others] = missions.map((mission) => numbersOf(train(mission).state));
  others.forEach((numbers) => assert.deepEqual(numbers, first));
  // from the first number that nothing says: the data link of a type says 1
  assert.deepEqual(first.map(([id]) => id).sort(), [2, 3, 4, 5]);
});

test('a number that somebody painted, a callsign that he chose and a flight that a trigger names by its number stay', () => {
  const mission = real(), [hinds, , jets] = SLOTS.map((slot) => inSlot(mission, slot)[0]);
  const his = apply(mission, [{ op: 'set_unit', input: { unitId: hinds.units[0].id, onboard: '26', callsign: 'Uzi31' } }], terrain);
  const watched = withFileRules(his, [{ predicate: 'triggerOnce', eventlist: '', comment: 'Rentrés', actions: [],
    rules: [{ predicate: 'c_group_dead', group: jets.id }] }]);
  const { state } = train(watched), [unit] = Object.values(rawGroup(state, named(state, hinds.name).id).units);
  assert.deepEqual([unit.onboard_num, unit.callsign.name], ['026', 'Uzi31']);
  assert.notEqual(named(state, hinds.name).id, hinds.id);
  assert.equal(named(state, jets.name).id, jets.id, 'the trigger would no longer find it');
});

test('the seed that a training holds does not say where it was drawn from: the chance that chose the place is written nowhere', () => {
  const mission = real({ players: { flights: [HINDS] } });
  // the same first numbers, those of the seed, then others
  const chance = (then) => {
    const same = createRandom('seed'), other = createRandom(then);
    let n = 0;
    return () => (n++ < 6 ? same : other)();
  };
  // one that was tried again took another seed, and that is most of them where half of the places are in the sea: five of one seed are
  // looked for; two of them may meet within a kilometre, by chance: they do not all
  const bySeed = new Map(), names = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', ...Array.from({ length: 40 }, String)];
  for (const [i, then] of names.entries()) {
    if (i >= 8 && [...bySeed.values()].some((list) => list.length >= 5)) break;
    const { state } = train(mission, { random: chance(then) }), { seed } = state.meta.generator.order;
    bySeed.set(seed, [...(bySeed.get(seed) ?? []), state]);
  }
  const [a, ...alike] = [...bySeed.values()].reduce((best, list) => (list.length > best.length ? list : best));
  assert.ok(alike.length >= 4, `${alike.length} with the same seed`);
  const spreadM = Math.max(...alike.map((one) => away(objectiveOf(a), objectiveOf(one))));
  assert.ok(spreadM > 10000, `the same seed, and places ${Math.round(spreadM)} m apart at the most`);
  assert.match(a.meta.generator.order.seed, /^[2-9A-Z]{4}-[2-9A-Z]{2}$/, 'and nothing says how many times it was tried');
});

test('frequencies come from the rank of the flights and not from the seed; those of an older draw are given again, and it is said', () => {
  const heard = (state) => [teamOf(state).commonMhz, ...flights(state).map((g) => g.frequencyMhz)];
  const [one, two] = ['F1', 'F2'].map((seed) => real({ seed }));
  assert.deepEqual(heard(one), heard(two));
  const { generator } = one.meta, { tuned, ...summary } = generator.summary, team = summary.package;
  assert.deepEqual([tuned.commonMhz, ...flights(one).map(({ id }) => tuned.flights.find((f) => f.groupId === id).mhz)], heard(one),
    'the notes say so of each');
  const jets = inSlot(one, 'flight3')[0];
  const older = withMeta(apply(one, [{ op: 'set_group', input: { groupId: jets.id, frequencyMhz: 333, touch: false } }], terrain),
    { generator: { ...generator, summary: { ...summary, package: { ...team, commonMhz: 249.5 } } } });
  const { state, left } = train(older);
  assert.equal(left.radios, 4);
  assert.deepEqual(heard(state), heard(two));
});

test('a runway that somebody chose is not in a training elsewhere, and is said to be the objective around the same place', () => {
  const field = terrain.airfields.find((a) => a.name === theirs), [{ x, y, headingDeg, lengthM, widthM }] = field.runways;
  const runway = { kind: 'runway', pos: { x, y }, headingDeg, lengthM, widthM, airfieldId: field.id };
  const before = apply(blank(), [{ op: 'add_target', input: runway }], terrain), [target] = before.meta.targets;
  const mission = real({ objective: { targetId: target.id }, players: { flights: [HINDS] } }, before);
  const [same, twin] = ['same', 'twin'].map((around) => train(mission, { around }));
  assert.ok(!twin.state.meta.targets.some((t) => away(t, target) < 100));
  assert.deepEqual([twin.left.aim.target.id, twin.stays.aim, twin.stays.targets], [target.id, null, []]);
  assert.deepEqual([same.stays.aim.target.id, same.left.aim, same.state.meta.objective], [target.id, null, { target: target.id }]);
});

test('elsewhere, a runway is only the objective where others could be the real one', () => {
  const ways = terrain.airfields.filter((a) => a.runways.length);
  const near = (place) => ways.filter((a) => away(a, place) >= 5000 && away(a, place) <= 40000).length;
  const [crowded] = ways.toSorted((a, b) => near(b) - near(a)), kinds = new Set();
  for (let i = 0; i < 16; i++) {
    const where = i % 2 ? { near: { x: crowded.x, y: crowded.y } } : {};
    const { after } = play(orderWith({ seed: `W${i}`, lang: 'fr', sessionMin: 180, objective: { kind: 'runway', ...where } }), terrain);
    if (after.meta.generator?.summary.kind !== 'runway') continue;
    const { state } = train(after, { random: createRandom('way', i) }), { kind, objective } = state.meta.generator.summary;
    kinds.add(kind);
    if (kind === 'runway') assert.ok(near(objective) >= 2, `W${i}: ${near(objective)} others`);
  }
  assert.ok(kinds.has('runway') && kinds.size > 1, [...kinds].join());
});

test('in a file of before the version 19 of the format, where names are keys, every flight keeps its name', async () => {
  const older = withRoot(blank(), 'mission', setIn(blank().docs.mission.root, ['version'], 18));
  const base = terrain.airfields.find((a) => a.name === ours);
  const flight = { side: 'blue', country: 'CJTF Blue', type: 'Mi-24P', count: 2, player: true, start: 'parkingCold', airbaseId: base.id };
  const placed = await openMiz(await saveMiz(apply(older, [{ op: 'add_flight', input: { ...flight, name: 'Taureau 1' } }], terrain)));
  const mission = real({ players: { flights: [{ groupId: groups(placed)[0].id }] } }, placed);
  const state = await openMiz(await saveMiz(train(mission).state));
  assert.deepEqual(groups(state).filter((g) => g.players).map((g) => g.name), ['Taureau 1']);
  const names = groups(state).map((g) => g.name);
  assert.ok(new Set(names).size === names.length && !names.some((name) => name.startsWith('DictKey')), names.join());
});

test('a flight of the user that went for the enemy of the draw is an arrow to it: it is named', () => {
  const mission = real({ genre: 'interdiction', players: { flights: [HINDS] } }), { x, y } = objectiveOf(mission);
  const from = x - 60000 > terrain.bounds.minX ? -1 : 1; // from the south, unless the map ends there
  const [aim] = inSlot(mission, 'objective').toSorted((a, b) => a.id - b.id);
  const his = { side: 'blue', country: 'CJTF Blue', type: 'F-16C_50', count: 2, player: false, role: 'cas', name: 'Faucon 1' };
  const way = { start: 'air', pos: { x: x + from * 60000, y }, route: [{ pos: { x: x + from * 9000, y } }] };
  const sent = apply(mission, [{ op: 'add_flight', input: { ...his, ...way } },
    { op: 'add_task', input: { groupId: '$0.groupId', index: 1, task: 'attackGroup', params: { targetId: aim.id } } }], terrain);
  const { state, stays } = train(sent);
  assert.deepEqual([stays.groups, stays.aiming], [['Faucon 1'], ['Faucon 1']]);
  assert.equal(aim.id, 1);
  assert.ok(!groups(state).some((g) => g.id === aim.id), 'its task finds nobody: neither the players nor their new enemy');
});

test('without the terrain, a training says so', () => {
  assert.deepEqual(trainingFrom(real({ players: { flights: [HINDS] } }), { tables, terrain: null, random: createRandom('chance') }),
    { problem: { code: 'NO_TERRAIN' } });
});
