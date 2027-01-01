/** The hours of the flights when somebody gave one, what he changed from one draw to the next, and the net under a draw. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { airbaseSides, groups } from '../../../src/core/views.js';
import { createStore } from '../../../src/core/store.js';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { caught } from '../../../src/engine/net.js';
import { distance } from '../../../src/core/geo.js';
import { settleHours } from '../../../src/engine/hours.js';
import { teamOf } from '../../../src/core/team.js';
import { THEATRE, apply, blank, inSlot, orderWith, play, tables } from './mission_kit.js';
import { largeBases, terrain as syria } from './theatre.js';

const DRAWS = Number(process.env.MG_DRAWS || 1);
const MIN = 60;
const byAi = (type, role) => ({ type, count: 2, crew: 'ai', role });
const FOUR = [{ type: 'Mi-24P', count: 4 }, byAi('Mirage-F1CE', 'cap'), byAi('F-4E-45MC', 'strike'), byAi('F-16C_50', 'sead')];
const with4 = (changes = {}) => orderWith({ period: 'modern', sessionMin: 90, ...changes, players: { flights: FOUR, ...changes.players } });
const SLOTS = FOUR.map((_, i) => `flight${i + 1}`);
const codes = ({ refused }) => refused.map((r) => r.code);
const teamIn = (state) => state.meta.generator.summary.package;
const byId = (state, id) => groups(state).find((g) => g.id === id);
const opens = (state, id) => byId(state, id).route[0].etaS;
/** The order for another draw, with this flight as it is now. */
const again = (order, slot, id, seed) => ({ ...order, seed,
  players: { ...order.players, flights: order.players.flights.map((f, i) => (SLOTS[i] === slot ? { groupId: id } : f)) } });
/** One gesture of the user, or null when the screen itself refuses it. */
function changed(state, operations) {
  const store = createStore(state, { terrain: syria, tables });
  return store.run('apply_batch', { label: 'user', operations }, 'user').ok ? store.state : null;
}
const toPlayers = (state, id) => changed(state, byId(state, id).units
  .map((u) => ({ op: 'set_unit', input: { unitId: u.id, skill: 'Client' } })));
/** The large airfield that is nearest to the middle of the map, and another one than that of a flight. */
const middle = { x: (syria.bounds.minX + syria.bounds.maxX) / 2, y: (syria.bounds.minY + syria.bounds.maxY) / 2 };
const [MIDDLE, ...OTHERS] = largeBases.toSorted((a, b) => distance(a, middle) - distance(b, middle));
const anotherThan = (airbaseId) => [MIDDLE, ...OTHERS].find((a) => a.id !== airbaseId).id;
const startsAt = (state, id, startS) => changed(state,
  [{ op: 'set_start', input: { groupId: id, start: byId(state, id).route[0].type, startS } }]);

test('a team where nobody has found a place has no hour to keep: the draw goes on without it', () => {
  assert.deepEqual(settleHours([], { sessionMin: 90, notBeforeS: 0 }), []);
});

test('a drawn flight that players take over from the AI starts at 0 again, and is told so', () => {
  for (let i = 0; i < 6 * DRAWS; i++) for (const sessionMin of [60, 90]) for (const slot of ['flight2', 'flight3', 'flight4']) {
    const order = with4({ sessionMin, seed: `P${i}`, genre: Object.keys(GENRES)[i % 4], side: i % 2 ? 'red' : 'blue' });
    const first = play(order, syria).after, [{ id }] = inSlot(first, slot), theirs = toPlayers(first, id);
    const { after } = play(again(order, slot, id, `P${i}z`), syria, theirs);
    assert.equal(opens(after, id), 0);
    const told = teamIn(after).flights.find((f) => f.slot === slot);
    assert.ok(told.crew === 'players' && told.startS >= 0);
  }
});

test('the hour that somebody gave to a flight is his: the others wait for it, or it is said that they do not', () => {
  let [waited, left] = [0, 0];
  for (let i = 0; i < 6 * DRAWS; i++) for (const sessionMin of [60, 90]) for (const minutes of [5, 20, 40]) {
    const order = with4({ sessionMin, seed: `G${i}`, genre: Object.keys(GENRES)[i % 4] }), slot = SLOTS[i % 4];
    const first = play(order, syria).after, [{ id }] = inSlot(first, slot), his = startsAt(first, id, minutes * MIN);
    if (!his || opens(first, id) === minutes * MIN) continue; // the screen has refused it: the route of the last draw cannot start so late
    const { after, result } = play(again(order, slot, id, `G${i}z`), syria, his);
    assert.equal(opens(after, id), minutes * MIN, 'nobody else changes it');
    const { atS, flights } = teamIn(after), told = flights.find((f) => f.slot === slot);
    assert.ok(told.startS >= minutes * MIN, `told at ${told.startS}, and its place opens at ${minutes * MIN}`);
    const isAlone = codes(result).includes('OWN_HOUR');
    if (isAlone) assert.ok(byId(after, id).route.slice(1).every((p) => !p.timeLocked));
    else assert.ok(atS >= minutes * MIN + 10 * MIN);
    if (isAlone) left += 1; else waited += 1;
    assert.equal(teamOf(after, groups(after)).members.find((m) => m.group.id === id).isOld, false);
  }
  assert.ok(waited > 5, `${waited} waited for, ${left} not`);
});

test('a flight of players that was placed with an hour of its own: every genre, 60 and 90 minutes, and always a mission', () => {
  const said = [], typesFor = (genre) => (genre === 'transport' ? ['Mi-8MT', 'CH-47Fbl1'] : ['Mi-24P', 'F-4E-45MC']);
  const cases = Object.keys(GENRES).flatMap((genre) => [60, 90].flatMap((sessionMin) => [0, 10, 20, 40].flatMap((minutes) => (
    typesFor(genre).map((type) => ({ genre, sessionMin, minutes, type }))))));
  for (const { genre, sessionMin, minutes, type } of cases) {
    const start = { op: 'add_flight', input: { side: 'blue', country: 'CJTF Blue', type, count: 2, player: true, start: 'parkingCold',
      airbaseId: MIDDLE.id, startS: minutes * MIN } };
    const mine = apply(apply(blank(), [{ op: 'set_date_time', input: { date: '2008-05-12', startS: 28800 } }], syria), [start], syria);
    const { id } = groups(mine)[0];
    const { after, result } = play(with4({ genre, sessionMin, seed: 'H1', players: { flights: [{ groupId: id }] } }), syria, mine);
    assert.ok(result.summary, JSON.stringify(result.refused));
    assert.equal(opens(after, id), minutes * MIN);
    const own = result.refused.find((r) => r.code === 'OWN_HOUR');
    if (own) said.push([sessionMin, minutes, Boolean(own.params.fits)].join());
    const over = byId(after, id).route.find((p) => p.name === (genre === 'transport' ? 'DÉPOSE' : 'OBJ'));
    assert.ok(over.etaS > minutes * MIN);
  }
  assert.ok(said.includes('60,40,false') && !said.includes('60,40,true'), 'forty minutes of an hour leave no time: it is said');
});

test('what the user changed holds at every draw after, not at the next one alone: base, route, hour', () => {
  const elsewhere = (state, id) => changed(state, [{ op: 'set_start', input: { groupId: id, start: 'parkingCold',
    airbaseId: anotherThan(byId(state, id).route[0].airbaseId) } }]);
  const moved = (state, id) => {
    const { x, y } = byId(state, id).route[1];
    return changed(state, [{ op: 'move_waypoint', input: { groupId: id, index: 1, to: { x: x + 3000, y } } }]);
  };
  const late = (state, id) => startsAt(state, id, 4 * MIN);
  const places = (g) => JSON.stringify(g.route.slice(1).map(({ x, y }) => [Math.round(x), Math.round(y)]));
  const looks = { base: [elsewhere, (g) => g.route[0].airbaseId], route: [moved, places], hour: [late, (g) => g.route[0].etaS] };
  for (const [name, [gesture, look]] of Object.entries(looks)) for (const slot of ['flight2', 'flight3', 'flight4']) {
    const order = with4({ seed: 'T1', sessionMin: 120 }), first = play(order, syria).after, [{ id }] = inSlot(first, slot);
    let state = gesture(first, id);
    if (!state) continue;
    const his = look(byId(state, id)), { role } = teamIn(first).flights.find((f) => f.slot === slot);
    assert.notEqual(his, look(byId(first, id)));
    for (const seed of ['T2', 'T3', 'T4']) {
      state = play(again(order, slot, id, seed), syria, state).after;
      assert.equal(look(byId(state, id)), his, `${name} of ${slot}, ${seed}`);
      const told = teamIn(state).flights.find((f) => f.slot === slot);
      if (name !== 'route') assert.equal(told.role, role);
    }
  }
});

test('a drawn flight whose base was given back to the draw follows it again', () => {
  const order = with4({ seed: 'T5' }), first = play(order, syria).after, [{ id, route }] = inSlot(first, 'flight2');
  const go = (state, airbaseId) => changed(state, [{ op: 'set_start', input: { groupId: id, start: 'parkingCold', airbaseId } }]);
  for (const { id: other } of [MIDDLE, ...OTHERS]) {
    const lent = other !== route[0].airbaseId && go(first, other);
    if (!lent) continue;
    const held = play(again(order, 'flight2', id, 'T6'), syria, lent).after;
    const noted = held.meta.generator.summary.routes.find((r) => r.groupId === id).start;
    assert.equal(noted.airbaseId, route[0].airbaseId, 'the note keeps the base that the draw had given');
    const back = go(held, noted.airbaseId);
    if (!back) continue; // the other flights have taken its stands
    assert.ok(!codes(play(again(order, 'flight2', id, 'T7'), syria, back).result).includes('ROUTE_KEPT'));
    return;
  }
  assert.fail('no other airfield would do');
});

test('an airfield that was only lent goes back with the draw, and nobody leaves from there two hundred kilometres away', () => {
  for (let i = 0; i < 8 * DRAWS; i++) {
    const order = with4({ seed: `N${i}` }), first = play(order, syria).after;
    const ids = SLOTS.map((slot) => inSlot(first, slot)[0].id);
    const renamed = apply(first, ids.map((groupId, k) => ({ op: 'set_group', input: { groupId, name: `Mine ${k}` } })), syria);
    const goal = first.meta.generator.summary.objective, awayM = (a) => Math.abs(distance(a, goal) - 300000);
    // with a front line, one of the enemy's that is not too far from ours
    const sides = airbaseSides(first), isNearOurs = (a) => largeBases.some((b) => sides[b.id] === 'blue' && distance(a, b) < 150000);
    const hasLine = Boolean(tables.theatres.theatres[THEATRE].front);
    const [far] = largeBases.filter((a) => !hasLine || (sides[a.id] === 'red' && isNearOurs(a))).toSorted((a, b) => awayM(a) - awayM(b));
    const players = { flights: ids.map((groupId) => ({ groupId })) };
    const next = { ...order, seed: `N${i}z`, objective: { kind: 'any', near: { x: far.x, y: far.y } }, players };
    const { after, result } = play(next, syria, renamed);
    const { objective } = result.summary;
    ids.forEach((id) => {
      const { x, y } = byId(after, id);
      assert.ok(Math.hypot(x - objective.x, y - objective.y) < 200000, `${byId(after, id).name}, draw ${i}`);
    });
  }
});

const isAttack = ({ op, input }) => op === 'add_task' && input.task === 'attackGroup';
/** The operations of the first mission where a flight is told to attack a group: in some, all of them have a place to bomb. */
function withAnAttack(context) {
  for (let i = 0; i < 20; i++) {
    const { operations } = draw(with4({ seed: i ? `F1x${i}` : 'F1' }), context);
    if (operations.some(isAttack)) return operations;
  }
  throw new Error('no mission of these has a flight that attacks a group');
}

test('the net: an operation made impossible costs what it brings to its flight, and never the draw', () => {
  const context = { state: blank(), terrain: syria, tables }, operations = withAnAttack(context);
  const owner = (op) => (op.op === 'add_flight' ? op.input.name : null);
  const spoil = (pick, change) => {
    const at = operations.findIndex(pick);
    const broken = operations.with(at, { op: operations[at].op, input: change(operations[at].input) });
    return caught(broken, broken.map((op, i) => (i === at ? owner(op) ?? 'FLT-02' : owner(op))), context);
  };
  const isFlight = ({ op, input }) => op === 'add_flight' && input.side === 'blue';
  const said = ({ refused }) => refused.map(({ code, params }) => [code, params.name, params.what]);
  const run = (kept) => apply(blank(), kept.operations, syria);
  // an hour before anybody can be there: the flight comes without its hours
  const tooSoon = spoil(isFlight, (input) => ({ ...input, route: input.route.map((p, i) => (i ? p : { ...p, etaS: 5 })) }));
  assert.deepEqual(said(tooSoon), [['FLIGHT_WITHOUT', 'FLT-01', 'hours']]);
  assert.equal(groups(run(tooSoon)).filter((g) => g.side === 'blue').length, 4);
  // an attack on nobody: it goes without
  const onNobody = spoil(isAttack, (input) => ({ ...input, params: { targetId: 9999 } }));
  assert.deepEqual(said(onNobody), [['FLIGHT_WITHOUT', 'FLT-02', 'task']]);
  // a type that nobody has: the flight is left out with all that was for it, and the others keep their tasks
  const nobody = spoil(isFlight, (input) => ({ ...input, type: 'Concorde' }));
  assert.deepEqual(said(nobody).filter(([, name]) => name === 'FLT-01'), [['FLIGHT_WITHOUT', 'FLT-01', 'flight']], 'it is said once');
  const left = run(nobody);
  assert.equal(groups(left).filter((g) => g.side === 'blue').length, 3);
  assert.ok(groups(left).length > 5);
  // what the core takes goes through as it is
  const fine = caught(operations, operations.map(owner), context);
  assert.deepEqual([fine.operations, fine.refused], [operations, []]);
});

test('the net: whoever was to attack a group that is not there is told so, and what is nobody\'s has its own words', () => {
  const context = { state: blank(), terrain: syria, tables }, operations = withAnAttack(context);
  const nameAt = Object.fromEntries(operations.flatMap(({ op, input }, i) => (op === 'add_flight' && input.side === 'blue'
    ? [[`$${i}.groupId`, input.name]] : [])));
  const owners = operations.map(({ input }, i) => nameAt[`$${i}.groupId`] ?? nameAt[input.groupId] ?? null);
  const without = (at, change) => {
    const { op, input } = operations[at], spoiled = operations.with(at, { op, input: { ...input, ...change } });
    return caught(spoiled, owners, context).refused.map(({ code, params }) => [code, params?.what, params?.name]);
  };
  const attack = operations.find(({ op, input }) => op === 'add_task' && input.task === 'attackGroup');
  const aimed = Number(/^\$(\d+)/.exec(attack.input.params.targetId)[1]);
  const said = without(aimed, { side: 'nobody' });
  assert.ok(said.some((one) => one.join() === `FLIGHT_WITHOUT,target,${nameAt[attack.input.groupId]}`), JSON.stringify(said));
  const used = new Set(operations.filter(({ op }) => op === 'add_flight').map(({ input }) => input.airbaseId));
  const airbase = operations.findIndex(({ op, input }) => op === 'set_airbase' && used.has(input.airbaseId));
  assert.deepEqual(without(airbase, { side: 'nobody' })[0], ['DRAW_WITHOUT', 'airbase', undefined]);
});

test('the net: a flight that lost its hours is noted without them, and the next draw still knows its route for ours', () => {
  const order = with4({ seed: 'F2' }), context = { state: blank(), terrain: syria, tables }, { operations } = draw(order, context);
  const { routes, package: team } = operations.at(-1).input.summary, at = operations.findIndex(({ input }) => input.name === 'FLT-04');
  const { route } = operations[at].input, tooSoon = route.map((p, i) => (i ? p : { ...p, etaS: 5 }));
  const owners = operations.map((_, i) => (i === at ? 'FLT-04' : null));
  const spoiled = operations.with(at, { op: 'add_flight', input: { ...operations[at].input, route: tooSoon } });
  const { noted, refused } = caught(spoiled, owners, context);
  assert.deepEqual(refused.map(({ params }) => params.what), ['hours']);
  const notes = noted({ routes, package: team }), its = notes.routes.find((r) => r.groupId === `$${at}.groupId`);
  assert.ok(its.points.every((p) => p.etaS === undefined && p.speedKmh > 0));
  const told = notes.package.flights.find((f) => f.name === 'FLT-04');
  assert.equal(told.lateS, told.takeOffS - told.startS, 'its hours count the engines that the file leaves out');
});

test('hunters who start too late for the others are never late without a word', () => {
  let late = 0;
  const fits = [];
  for (let i = 0; i < 10 * DRAWS; i++) for (const minutes of [10, 15, 20]) {
    const order = with4({ sessionMin: 60, seed: `S${i}` }), first = play(order, syria).after, [{ id }] = inSlot(first, 'flight4');
    const his = startsAt(first, id, minutes * MIN);
    if (!his) continue;
    const { after, result } = play(again(order, 'flight4', id, `S${i}z`), syria, his), { atS, flights } = teamIn(after);
    if (flights.find((f) => f.slot === 'flight4').onStationS <= atS - 8 * MIN + 1) continue;
    late++;
    const own = result.refused.find((r) => r.code === 'OWN_HOUR');
    assert.ok(own, `S${i} at +${minutes}`);
    if (own.params.fits) fits.push(minutes);
    assert.ok(!codes(result).includes('FLIGHT_WITHOUT'));
  }
  assert.ok(late > 5, `${late} of them were late`);
  assert.ok(fits.length > 0 && fits.length < late, `alone, some would be home in time, and that is told apart: ${fits.join()}`);
});

test('engines running and the runway, chosen by the user, hold at every draw, on another base too', () => {
  for (const [slot, start] of [['flight1', 'parkingHot'], ['flight2', 'runway'], ['flight3', 'parkingHot'], ['flight4', 'runway']]) {
    const order = with4({ seed: 'M1', sessionMin: 120 }), first = play(order, syria).after, [{ id, route }] = inSlot(first, slot);
    let state = changed(first, [{ op: 'set_start', input: { groupId: id, start, airbaseId: route[0].airbaseId } }]);
    assert.ok(state, `${slot}: the core takes ${start}`);
    const bases = new Set();
    for (const seed of ['M2', 'M3', 'M4', 'M5']) {
      const { after, result } = play(again(order, slot, id, seed), syria, state);
      assert.equal(byId(after, id).route[0].type, start, `${slot}, ${seed}`);
      assert.ok(!codes(result).includes('FLIGHT_WITHOUT'));
      bases.add(byId(after, id).route[0].airbaseId);
      state = after;
    }
  }
});

test('a flight of the AI that waits to be called has no hour to start at: nothing is said, and it is not taken for the user\'s', () => {
  const order = with4({ seed: 'C1' });
  let state = play(order, syria).after;
  const [{ id }] = inSlot(state, 'flight2');
  state = changed(state, [{ op: 'set_group', input: { groupId: id, lateActivation: true } }]);
  for (const seed of ['C2', 'C3', 'C4']) {
    const { after, result } = play(again(order, 'flight2', id, seed), syria, state);
    assert.deepEqual(codes(result).filter((code) => ['FLIGHT_WITHOUT', 'OWN_HOUR', 'ROUTE_KEPT'].includes(code)), []);
    const flight = byId(after, id);
    assert.ok(flight.lateActivation && flight.route[1].timeLocked);
    state = after;
  }
});
