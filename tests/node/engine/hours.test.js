/** The hours of the flights when somebody gave one, what he changed from one draw to the next, and the net under a draw. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { createStore } from '../../../src/core/store.js';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { caught } from '../../../src/engine/net.js';
import { teamOf } from '../../../src/export/team.js';
import { apply, blank, inSlot, orderWith, play, tables } from './mission_kit.js';
import { syria } from './syria.js';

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
const startsAt = (state, id, startS) => changed(state,
  [{ op: 'set_start', input: { groupId: id, start: byId(state, id).route[0].type, startS } }]);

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

test('a flight of players that was placed with an hour of its own: four genres, 60 and 90 minutes, and always a mission', () => {
  let said = 0;
  const cases = Object.keys(GENRES).flatMap((genre) => [60, 90].flatMap((sessionMin) => [0, 20, 40].flatMap((minutes) => (
    [['Mi-24P', 'Taftanaz'], ['F-4E-45MC', 'Aleppo']].map(([type, base]) => ({ genre, sessionMin, minutes, type, base }))))));
  for (const { genre, sessionMin, minutes, type, base } of cases) {
    const start = { op: 'add_flight', input: { side: 'blue', country: 'CJTF Blue', type, count: 2, player: true, start: 'parkingCold',
      airbaseId: syria.airfields.find((a) => a.name === base).id, startS: minutes * MIN } };
    const mine = apply(apply(blank(), [{ op: 'set_date_time', input: { date: '2008-05-12', startS: 28800 } }], syria), [start], syria);
    const { id } = groups(mine)[0];
    const { after, result } = play(with4({ genre, sessionMin, seed: 'H1', players: { flights: [{ groupId: id }] } }), syria, mine);
    assert.ok(result.summary, JSON.stringify(result.refused));
    assert.equal(opens(after, id), minutes * MIN);
    if (codes(result).includes('OWN_HOUR')) said += 1;
    const over = byId(after, id).route.find((p) => p.name === 'OBJ');
    assert.ok(over.etaS > minutes * MIN);
  }
  assert.ok(said > 0, 'forty minutes of an hour leave no time: it is said');
});

test('what the user changed holds at every draw after, not at the next one alone: base, route, hour', () => {
  const elsewhere = (state, id) => changed(state, [{ op: 'set_start', input: { groupId: id, start: 'parkingCold',
    airbaseId: syria.airfields.find((a) => a.name === 'Incirlik').id } }]);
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
  const incirlik = syria.airfields.find((a) => a.name === 'Incirlik').id;
  const held = play(again(order, 'flight2', id, 'T6'), syria, go(first, incirlik)).after;
  const noted = held.meta.generator.summary.routes.find((r) => r.groupId === id).start;
  assert.equal(noted.airbaseId, route[0].airbaseId, 'the note keeps the base that the draw had given');
  assert.ok(!codes(play(again(order, 'flight2', id, 'T7'), syria, go(held, noted.airbaseId)).result).includes('ROUTE_KEPT'));
});

test('an airfield that was only lent goes back with the draw, and nobody leaves from there two hundred kilometres away', () => {
  for (let i = 0; i < 8 * DRAWS; i++) {
    const order = with4({ seed: `N${i}` }), first = play(order, syria).after;
    const ids = SLOTS.map((slot) => inSlot(first, slot)[0].id);
    const renamed = apply(first, ids.map((groupId, k) => ({ op: 'set_group', input: { groupId, name: `Mine ${k}` } })), syria);
    const far = { x: -330000, y: 20000 };
    const players = { flights: ids.map((groupId) => ({ groupId })) };
    const next = { ...order, seed: `N${i}z`, objective: { kind: 'any', near: far }, players };
    const { after, result } = play(next, syria, renamed);
    const { objective } = result.summary;
    ids.forEach((id) => {
      const { x, y } = byId(after, id);
      assert.ok(Math.hypot(x - objective.x, y - objective.y) < 200000, `${byId(after, id).name}, draw ${i}`);
    });
  }
});

test('the net: an operation made impossible costs what it brings to its flight, and never the draw', () => {
  const order = with4({ seed: 'F1' }), context = { state: blank(), terrain: syria, tables };
  const { operations } = draw(order, context);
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
  const isAttack = ({ op, input }) => op === 'add_task' && input.task === 'attackGroup';
  const onNobody = spoil(isAttack, (input) => ({ ...input, params: { targetId: 9999 } }));
  assert.deepEqual(said(onNobody), [['FLIGHT_WITHOUT', 'FLT-02', 'task']]);
  // a type that nobody has: the flight is left out with all that was for it, and the others keep their tasks
  const nobody = spoil(isFlight, (input) => ({ ...input, type: 'Concorde' }));
  assert.equal(said(nobody).at(-1)[2], 'flight');
  const left = run(nobody);
  assert.equal(groups(left).filter((g) => g.side === 'blue').length, 3);
  assert.ok(groups(left).length > 5);
  // what the core takes goes through as it is
  const fine = caught(operations, operations.map(owner), context);
  assert.deepEqual([fine.operations, fine.refused], [operations, []]);
});
