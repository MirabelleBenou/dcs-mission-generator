/** A draw on a mission that already holds one: it starts from the mission without the last draw, and a site goes or stays as a whole. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get } from '../../../src/core/lua.js';
import { airbaseSides, groups } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { draw } from '../../../src/engine/draw.js';
import { flatland, grassland, numberOf } from './flatland.js';
import { EVERYTHING, apply, blank, contents, inSlot, named, orderWith, play, tables } from './mission_kit.js';
import { terrain as syria } from './theatre.js';

const [HILL, EAST, VALE] = ['Hill', 'East', 'Vale'].map(numberOf);
const PHANTOMS = { flights: [{ type: 'F-4E-45MC', count: 4 }] };
const SITE_ORDER = orderWith({ objective: { kind: 'samSite' }, players: PHANTOMS });
const DEPOT_ORDER = orderWith({ objective: { kind: 'depot' }, extras: EVERYTHING });

const lock = (g) => ({ op: 'set_group', input: { groupId: g.id, locked: true } });
const nudge = (g) => ({ op: 'move_objects', input: { refs: [{ kind: 'group', id: g.id }], byBearingDeg: 0, byDistanceM: 40 } });
const siteOf = (state, site) => groups(state).filter((g) => g.meta && g.meta.site === site);
const codes = (result) => result.refused.map((r) => r.code);

test('every group of a draw says its slot, and the site that it is named after', () => {
  const players = { flights: [...PHANTOMS.flights, ...PHANTOMS.flights] };
  const { after } = play({ ...DEPOT_ORDER, difficulty: 'hard', players }, flatland);
  groups(after).forEach(({ name, meta }) => assert.ok(meta.slot && (name === meta.site || name.startsWith(`${meta.site}-`)), name));
  assert.ok(siteOf(after, 'OBJ-01').length > 3);
});

test('moving the guard of a site does not get the next draw refused: its site keeps its names, a new objective has others', () => {
  const { after } = play(SITE_ORDER, flatland);
  const moved = apply(after, [nudge(named(after, 'OBJ-01-guard'))], flatland);
  const sitesOf = (state) => [...new Set(inSlot(state, 'objective').map((g) => g.meta.site))];
  assert.deepEqual(sitesOf(play({ ...SITE_ORDER, seed: 'S2' }, flatland, moved).after), ['OBJ-01'], 'the same wish keeps its objective');
  const other = { ...SITE_ORDER, seed: 'S2', objective: { kind: 'depot' } };
  assert.deepEqual(sitesOf(play(other, flatland, moved).after).sort(), ['OBJ-01', 'OBJ-02'], 'another wish gets another one');
});

test('a name that the user gave is never the start of a site', () => {
  const truck = { side: 'blue', country: 'CJTF Blue', units: [{ type: 'M-113' }], pos: { x: -62500, y: -52500 }, name: 'OBJ-01-guard' };
  const { after } = play(DEPOT_ORDER, flatland, apply(blank(), [{ op: 'add_group', input: truck }], flatland));
  assert.deepEqual([...new Set(inSlot(after, 'objective').map((g) => g.meta.site))], ['OBJ-02']);
});

test('a site stays whole when one of its groups is touched, locked or chosen as the objective', () => {
  const { after } = play(DEPOT_ORDER, flatland);
  const whole = siteOf(after, 'OBJ-01');
  const again = (state, order) => play({ ...order, seed: 'other' }, flatland, state).after;
  const isWhole = (state) => whole.forEach((g) => assert.equal(named(state, g.name)?.x, g.x, g.name));
  isWhole(again(apply(after, [lock(whole[0])], flatland), DEPOT_ORDER));
  isWhole(again(apply(after, [lock(whole.at(-1))], flatland), DEPOT_ORDER));
  isWhole(again(after, { ...DEPOT_ORDER, objective: { groupId: named(after, 'OBJ-01').id } }));
});

test('the mission still strikes the site that stays, from the same base, and what defends it stays out of the draw', () => {
  const { after, result } = play(DEPOT_ORDER, flatland);
  const locked = apply(after, [lock(named(after, 'OBJ-01')), lock(inSlot(after, 'guns')[0])], flatland);
  const again = play({ ...DEPOT_ORDER, seed: 'other' }, flatland, locked);
  assert.deepEqual(again.after.meta.objective, after.meta.objective);
  assert.equal(again.result.summary.base.airfieldId, result.summary.base.airfieldId);
  assert.equal(again.result.summary.objective.why[0].code, 'KEPT_FROM_LAST_DRAW');
  assert.deepEqual(new Set(inSlot(again.after, 'guns').map((g) => g.meta.site)), new Set(['AD-01']), 'the guns are there: no others');
});

test('an airfield, its guns, its stores and its parked aircraft are one site: locking one keeps them all, and the target', () => {
  const order = orderWith({ difficulty: 'hard', players: { flights: [], expected: 16, kind: 'plane' }, objective: { kind: 'runway' } });
  const { after } = play(order, grassland);
  const whole = inSlot(after, 'objective');
  assert.ok(whole.length > 8 && whole.some((g) => g.meta.role === 'airDefence'));
  const locked = apply(after, [lock(whole.at(-1))], grassland);
  const again = play({ ...order, seed: 'other' }, grassland, locked).after;
  assert.deepEqual(inSlot(again, 'objective').map((g) => g.name), whole.map((g) => g.name), 'nothing is added to it');
  assert.deepEqual(again.meta.targets, after.meta.targets);
  assert.deepEqual(again.meta.objective, after.meta.objective);
});

test('an objective of the other side is not kept: the players have changed sides', () => {
  const { after } = play(DEPOT_ORDER, flatland);
  const locked = apply(after, [lock(named(after, 'OBJ-01'))], flatland);
  const { result } = play({ ...DEPOT_ORDER, side: 'red' }, flatland, locked);
  assert.notEqual(result.summary.objective.why[0].code, 'KEPT_FROM_LAST_DRAW');
});

/** Room for two flights of helicopters on each airfield, and not one more. */
const CROWDED = { ...flatland, airfields: flatland.airfields.map((a) => ({ ...a, stands: a.stands.slice(4, 12) })) };

test('the same order gives the same mission again: stands, parked aircraft, sides of the airfields and all', () => {
  const HINDS = { flights: [{ type: 'Mi-24P', count: 4 }, { type: 'Mi-24P', count: 4 }] };
  const NOBODY = { flights: [], expected: 6, kind: 'plane' };
  const orders = [
    orderWith({ difficulty: 'hard', players: HINDS, objective: { kind: 'depot' }, extras: EVERYTHING }),
    orderWith({ difficulty: 'hard', players: NOBODY, objective: { kind: 'runway' } }),
    orderWith({ players: HINDS, objective: { kind: 'bridge' }, extras: EVERYTHING }),
  ];
  orders.forEach((order) => {
    const first = play(order, CROWDED).after;
    const second = play(order, CROWDED, first).after;
    assert.deepEqual(contents(second), contents(first));
    assert.deepEqual(airbaseSides(second), airbaseSides(first));
    assert.equal(second.meta.targets.length, first.meta.targets.length);
    assert.deepEqual(second.meta.generator.summary, first.meta.generator.summary);
  });
});

test('asking one group again on a drawn mission moves that group, and not the objective', () => {
  const { after } = play(DEPOT_ORDER, flatland);
  const again = play(DEPOT_ORDER, flatland, after, { guns: 1 }).after;
  const others = (state) => contents(state).filter((g) => !['guns', 'flight1'].includes(g.meta.slot));
  assert.deepEqual(others(again), others(after));
  assert.notDeepEqual(contents({ ...again }).filter((g) => g.meta.slot === 'guns'), contents(after).filter((g) => g.meta.slot === 'guns'));
});

test('the route that a draw gave to a placed flight follows the next objective; once somebody changed it, it is his', () => {
  const hinds = { side: 'blue', country: 'CJTF Blue', type: 'Mi-24P', count: 4, player: true, start: 'parkingCold', airbaseId: VALE };
  const placed = apply(blank(), [{ op: 'add_flight', input: hinds }], flatland);
  const [{ id }] = groups(placed);
  const order = orderWith({ players: { flights: [{ groupId: id }] }, objective: { kind: 'depot' }, seed: 'F1' });
  const flightOf = (state) => groups(state).find((g) => g.id === id);
  const flownOver = (state, { x, y }) => {
    const over = flightOf(state).route.find((p) => p.name === 'OBJ');
    return Math.hypot(over.x - x, over.y - y) < 1;
  };
  const first = play(order, flatland, placed);
  assert.ok(!flightOf(first.after).meta.touched, 'our route is not a change of the user');
  const second = play({ ...order, seed: 'F2' }, flatland, first.after);
  assert.notDeepEqual(second.result.summary.objective, first.result.summary.objective);
  assert.ok(flownOver(second.after, second.result.summary.objective));
  assert.deepEqual(codes(second.result), []);

  const higher = apply(second.after, [{ op: 'set_waypoint', input: { groupId: id, index: 1, altM: 300 } }], flatland);
  const third = play({ ...order, seed: 'F3' }, flatland, higher);
  assert.deepEqual(third.result.refused, [{ role: 'flight', code: 'ROUTE_KEPT', params: { groupId: id } }]);
  assert.deepEqual(flightOf(third.after).route, flightOf(higher).route);
});

test('the front runs between the base and the objective, and the next draw makes it again', () => {
  const order = orderWith({ objective: { kind: 'runway' } });
  const { result, after } = play(order, flatland);
  const { base, objective } = result.summary;
  const [target] = after.meta.targets;
  const sides = airbaseSides(after);
  const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  assert.equal(sides[base.airfieldId], 'blue');
  assert.equal(sides[target.airfieldId], 'red');
  flatland.airfields.forEach((a) => {
    const [ours, theirs] = [metres(a, base), metres(a, objective)];
    assert.equal(sides[a.id], Math.min(ours, theirs) > 150000 ? 'neutrals' : ours < theirs ? 'blue' : 'red', a.name);
  });
  const other = play({ ...order, seed: 'elsewhere' }, flatland, after);
  const fresh = play({ ...order, seed: 'elsewhere' }, flatland);
  assert.deepEqual(airbaseSides(other.after), airbaseSides(fresh.after), 'nothing is left of the first front');
});

test('an airfield whose side the user chose keeps it, whether he did so before the draw or after', () => {
  const put = (airbaseId, side) => ({ op: 'set_airbase', input: { airbaseId, side } });
  const before = apply(blank(), [put(VALE, 'blue'), put(EAST, 'blue'), put(HILL, 'red')], flatland);
  const order = orderWith({ objective: { kind: 'depot' }, players: { flights: [{ type: 'Mi-24P', count: 2, airfieldId: VALE }] } });
  const first = play(order, flatland, before);
  const chosen = (state) => [EAST, HILL].map((id) => airbaseSides(state)[id]);
  assert.deepEqual(chosen(first.after), ['blue', 'red']);
  const ours = first.result.summary.airbases.find((a) => a.airbaseId !== VALE);
  const changed = apply(first.after, [put(ours.airbaseId, 'neutrals')], flatland);
  const second = play({ ...order, seed: 'other' }, flatland, changed);
  assert.equal(airbaseSides(second.after)[ours.airbaseId], 'neutrals');
  const third = play({ ...order, seed: 'third' }, flatland, second.after);
  assert.equal(airbaseSides(third.after)[ours.airbaseId], 'neutrals', 'and it is not forgotten at the draw after');
});

test('notes of a last draw that make no sense are not followed', () => {
  const { after } = play(DEPOT_ORDER, flatland);
  const airbases = [{ airbaseId: 'x', side: 'blue' }, null, { airbaseId: 9999, side: 'red' }];
  const summary = { airbases, routes: 'none', base: 3, objective: null };
  const broken = { ...after, meta: { ...after.meta, generator: { order: {}, summary } } };
  assert.ok(draw(DEPOT_ORDER, { terrain: flatland, state: broken, tables }).summary);
});

test('a flight that was only equipped goes to the next objective with what it was given; its own route, or a padlock, holds it', () => {
  const asked = (flight, seed) => orderWith({ genre: 'airDefence', seed, players: { flights: [flight] } });
  const first = play(asked({ type: 'Mi-24P', count: 4 }, 'E1'), syria).after;
  const { id, units } = inSlot(first, 'flight1')[0];
  const flightOf = (state) => groups(state).find((g) => g.id === id);
  const again = (state, seed = 'E2') => play(asked({ groupId: id }, seed), syria, state);
  const equipped = apply(first, [
    { op: 'set_payload', input: { groupId: id, fuelShare: 0.4 } }, { op: 'set_group', input: { groupId: id, name: 'Hammer' } },
  ], syria);
  const { after, result } = again(equipped);
  const [was, now] = [flightOf(equipped), flightOf(after)];
  assert.ok(!result.refused.some((r) => r.code === 'ROUTE_KEPT'));
  assert.equal(now.name, 'Hammer');
  const fuelOf = (state) => get(indexOf(state.docs.mission.root).groups.get(id).table, 'units', 1, 'payload', 'fuel');
  assert.ok(fuelOf(equipped) < fuelOf(first));
  assert.equal(fuelOf(after), fuelOf(equipped));
  const { objective } = result.summary;
  const over = (g) => g.route.find((p) => p.name === 'OBJ');
  assert.ok(Math.hypot(over(now).x - objective.x, over(now).y - objective.y) < 50, 'over the new objective');
  assert.notEqual(Math.round(over(was).x), Math.round(over(now).x));
  assert.equal(now.route[0].airbaseId, result.summary.base.airfieldId, 'from the base of the new draw');
  assert.deepEqual(flightOf(again(after, 'E3').after).name, 'Hammer', 'and once more');

  const waypoint = { op: 'set_waypoint', input: { groupId: id, index: 1, altM: 300 } };
  const isKept = (state) => {
    const { after: kept, result: { refused } } = again(state);
    assert.ok(refused.some((r) => r.code === 'ROUTE_KEPT'));
    assert.deepEqual(flightOf(kept).route.map(({ x, y }) => [x, y]), flightOf(state).route.map(({ x, y }) => [x, y]));
  };
  isKept(apply(equipped, [waypoint], syria));
  isKept(apply(first, [{ op: 'set_group', input: { groupId: id, locked: true } }], syria));
  assert.equal(units.length, now.units.length);
});
