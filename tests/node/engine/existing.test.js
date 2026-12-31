import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { flatland, numberOf } from './flatland.js';
import { EVERYTHING, apply, blank, contents, orderWith, play, tables } from './mission_kit.js';

const ORDER = orderWith({ extras: EVERYTHING, objective: { kind: 'depot' } });

/** The ids that a batch names, whatever the operation. */
const named = (operations) => operations
  .flatMap(({ input }) => [...(input.refs || []).map((r) => r.id), input.groupId]).filter(Number.isInteger);

const addGroup = (side, type, x, y) => ({
  op: 'add_group', input: { side, country: side === 'red' ? 'CJTF Red' : 'CJTF Blue', units: [{ type }], pos: { x, y } },
});

test('a second draw takes the place of the first: the same order gives the same mission again', () => {
  const { after } = play(ORDER, flatland);
  const again = play(ORDER, flatland, after);
  assert.deepEqual(contents(again.after), contents(after));
});

test('what was locked, touched, placed or in the file is in no operation, and stays where it is', () => {
  const { after } = play(ORDER, flatland);
  const [locked, touched] = groups(after).filter((g) => g.meta.role === 'airDefence');
  const placed = apply(after, [
    { op: 'set_group', input: { groupId: locked.id, locked: true } },
    { op: 'move_objects', input: { refs: [{ kind: 'group', id: touched.id }], byBearingDeg: 0, byDistanceM: 30 } },
    addGroup('blue', 'M-113', -62500, -52500),
  ], flatland);
  const file = { ...placed, meta: { ...placed.meta, groups: Object.fromEntries(Object.entries(placed.meta.groups).slice(1)) } };
  const kept = groups(file).filter((g) => !g.meta || g.meta.locked || g.meta.touched || g.meta.source === 'placed');
  assert.ok(kept.length >= 4);
  const { result, after: redrawn } = play({ ...ORDER, seed: 'other' }, flatland, file);
  kept.forEach((g) => {
    assert.ok(!named(result.operations).includes(g.id), `${g.name} is named`);
    const now = groups(redrawn).find((n) => n.id === g.id);
    assert.deepEqual([now.x, now.y, now.units, now.route], [g.x, g.y, g.units, g.route]);
  });
});

test('no group is placed on another, and the enemy already there counts in the budget', () => {
  const free = draw(ORDER, { terrain: flatland, state: blank(), tables });
  const { x, y } = free.summary.objective;
  const before = apply(blank(), [
    ...[0, 1, 2, 3].flatMap((i) => [0, 1, 2, 3].map((j) => addGroup('blue', 'M-113', x - 450 + 300 * i, y - 450 + 300 * j))),
    addGroup('red', 'Osa 9A33 ln', x + 2500, y),
  ].filter(({ input }) => flatland.ground(input.pos) === 'free'), flatland);
  const near = { kind: 'depot', near: { x, y } };
  const { result } = play({ ...ORDER, objective: near }, flatland, before);
  assert.ok(result.summary.alreadyThere >= 3, 'the site already there costs its points');
  assert.ok(result.summary.threatPoints + result.summary.alreadyThere <= result.summary.budget);
});

test('the players do not start from an airfield that an enemy site already covers', () => {
  const base = draw(ORDER, { terrain: flatland, state: blank(), tables }).summary.base;
  const site = ['Kub 1S91 str', 'Kub 2P25 ln'].map((type) => ({ type }));
  const before = apply(blank(), [{
    op: 'add_group', input: { side: 'red', country: 'CJTF Red', units: site, pos: { x: base.x + 9000, y: base.y + 4000 } },
  }], { ...flatland, ground: () => 'free' });
  const { summary } = play(ORDER, flatland, before).result;
  assert.notEqual(summary.base.airfieldId, base.airfieldId);
});

test('no enemy group near a helicopter base of the players', () => {
  const { summary } = draw(ORDER, { terrain: flatland, state: blank(), tables });
  const { x, y } = summary.objective;
  const pad = { op: 'add_static', input: { side: 'blue', country: 'CJTF Blue', type: 'Invisible FARP', pos: { x, y } } };
  const { result } = play({ ...ORDER, objective: { kind: 'depot', near: { x, y } } }, flatland, apply(blank(), [pad], flatland));
  assert.ok(Math.hypot(result.summary.objective.x - x, result.summary.objective.y - y) > 3000);
});

test('a group or a target that the user chose is the objective: the mission is built around it, and it does not move', () => {
  const place = { x: 2000, y: 47000 };
  const before = apply(blank(), [
    addGroup('red', 'T-55', place.x, place.y), addGroup('blue', 'M-60', -30000, 20000),
    { op: 'add_target', input: { kind: 'bridge', pos: { x: 35000, y: 60000 }, headingDeg: 0, lengthM: 220 } },
  ], flatland);
  const [friend, enemy] = groups(before);
  const byGroup = play({ ...ORDER, objective: { groupId: enemy.id } }, flatland, before);
  assert.deepEqual(byGroup.after.meta.objective, { group: enemy.id });
  assert.deepEqual(byGroup.result.summary.objective.why[0].code, 'CHOSEN_BY_YOU');
  assert.ok(byGroup.result.operations.length > 3);
  const byTarget = play({ ...ORDER, objective: { targetId: 1 } }, flatland, before);
  assert.deepEqual(byTarget.after.meta.objective, { target: 1 });
  assert.equal(byTarget.after.meta.targets.length, 1);
  const refusal = (objective) => draw({ ...ORDER, objective }, { terrain: flatland, state: before, tables }).refused[0].code;
  assert.equal(refusal({ groupId: friend.id }), 'TARGET_FRIENDLY');
  assert.equal(refusal({ groupId: 999 }), 'NOT_FOUND');
});

test('a flight just placed gets a route; one with a route, or touched, keeps its own', () => {
  const hind = { side: 'blue', country: 'CJTF Blue', type: 'Mi-24P', count: 2, player: true,
    start: 'parkingCold', airbaseId: numberOf('Vale') };
  const flight = (route) => ({ op: 'add_flight', input: { ...hind, ...route } });
  const before = apply(blank(), [flight(), flight({ route: [{ pos: { x: -50000, y: -20000 } }] })], flatland);
  const [bare, routed] = groups(before);
  const players = { flights: [{ groupId: bare.id }, { groupId: routed.id }] };
  const { result, after } = play({ ...ORDER, players }, flatland, before);
  const now = (id) => groups(after).find((g) => g.id === id);
  assert.ok(now(bare.id).route.length > 4);
  assert.equal(now(bare.id).meta.touched, undefined, 'a draw is not the hand of the user');
  assert.deepEqual(now(bare.id).units.map((u) => u.stand), bare.units.map((u) => u.stand));
  assert.deepEqual(now(routed.id).route, routed.route);
  assert.deepEqual(result.refused.filter((r) => r.code === 'ROUTE_KEPT').map((r) => r.params), [{ groupId: routed.id }]);
  assert.equal(result.summary.budget, 12, 'both count as players');
});
