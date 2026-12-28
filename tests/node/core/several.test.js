/** Several groups at once: each operation is one step, and what one of them cannot do does not stop the others. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENTRIES } from '../../../src/core/entries.js';
import { centre, distance } from '../../../src/core/geo.js';
import { get, list, toJS } from '../../../src/core/lua.js';
import { sectionsOf } from '../../../src/core/ops/settings.js';
import { groupById, groups } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { handMadeTerrain, smallStore, textsOf, undoesAll } from './helpers.js';

const at = (x, y) => ({ x, y });
const ref = (id) => ({ kind: 'group', id });
const terrain = handMadeTerrain();
const TANKS = { side: 'red', country: 'USSR', units: [{ type: 'T-55', count: 3 }] };
const round = ({ x, y }) => [Math.round(x) || 0, Math.round(y) || 0];
const LAKE_EDGE = at(-12000, 51800); // 200 m from the water

/** Two groups of tanks, a kilometre apart. */
async function pair(from = at(0, 0)) {
  const { store, does, refuses } = await smallStore({ terrain });
  const ids = [from, at(from.x, from.y + 1000)].map((pos) => does('add_group', { ...TANKS, pos }).groupId);
  return { store, does, refuses, ids, places: () => ids.map((id) => round(groupById(store.state, id))) };
}

test('a group that would fall in the water stands aside, at the closest place that takes it; the others go all the way', async () => {
  const { does, refuses, ids, places } = await pair();
  const refs = ids.map(ref),
    by = { byBearingDeg: 0, byDistanceM: 0 };
  refuses('move_objects', { refs, to: at(LAKE_EDGE.x, LAKE_EDGE.y - 500), allOrNothing: true }, 'BAD_GROUND');
  const { aside } = does('move_objects', { refs, to: at(LAKE_EDGE.x, LAKE_EDGE.y - 500), nearbyM: 500 });
  assert.deepEqual(aside.map(({ groupId }) => groupId), [ids[1]]);
  const [first, second] = places();
  assert.deepEqual(first, [LAKE_EDGE.x, LAKE_EDGE.y - 500]);
  const [{ byDistanceM }] = aside,
    wanted = at(LAKE_EDGE.x, LAKE_EDGE.y + 500);
  assert.ok(byDistanceM <= 500 && Math.abs(distance(at(...second), wanted) - byDistanceM) < 1);
  assert.deepEqual(does('move_objects', { refs, ...by, nearbyM: 500 }).aside, []);
});

test('there is a limit to standing aside: in the middle of the sea the whole move is refused', async () => {
  const { refuses, ids } = await pair();
  refuses('move_objects', { refs: ids.map(ref), to: at(-350000, 0), nearbyM: 500 }, 'BAD_GROUND');
});

test('a group that finds no room stays, and its site with it: a launcher does not go without its radar', async () => {
  const { store, does, ids } = await pair(at(-12000, 40000));
  const { groupIds: site } = does('place_template', { templateId: 'east-sa8', level: 'normal', side: 'red', country: 'USSR',
    threatPoints: 3,
    groups: [
      { category: 'vehicle', units: [{ type: 'Osa 9A33 ln', pos: at(-12000, 45000) }] },
      { category: 'vehicle', units: [{ type: 'Ural-375', pos: at(-12000, 46500) }] },
    ] });
  const refs = [...ids, ...site].map(ref),
    before = store.state,
    // the launcher would stand on the shore, its truck in the middle of the lake
    { moved, left } = does('move_objects', { refs, to: at(-12000, 46000), nearbyM: 200 });
  assert.deepEqual(moved.map(({ id }) => id), ids);
  assert.deepEqual(left, site.map((id) => ({ ...ref(id), code: 'BAD_GROUND', params: left.find((one) => one.id === id).params })));
  assert.ok(left.every(({ params }) => params.why === 'water'));
  for (const id of site) assert.equal(groupById(store.state, id), groupById(before, id));
  store.undo();
  assert.equal(store.state, before);
});

test('groups turn around their middle, their routes with them, and what turned back is where it was', async () => {
  const { store, does, ids, places } = await pair();
  does('add_waypoint', { groupId: ids[0], point: { pos: at(3000, 0) } });
  const before = [places(), round(groupById(store.state, ids[0]).route[1])],
    refs = ids.map(ref);
  does('rotate_objects', { refs, byDeg: 90, pivot: 'together', route: 'turn' });
  assert.deepEqual(places(), [
    [500, 500],
    [-500, 500],
  ]);
  const { route, headingDeg } = groupById(store.state, ids[0]);
  assert.deepEqual(round(route[1]), [500, 3500]);
  assert.equal(Math.round(headingDeg), 90);
  does('rotate_objects', { refs, byDeg: -90, pivot: 'together', route: 'turn' });
  assert.deepEqual([places(), round(groupById(store.state, ids[0]).route[1])], before);
});

test('a patrol goes with its round, a convoy keeps where it goes: moved or turned, alone or with others', async () => {
  const { store, does, ids } = await pair();
  const [patrol, convoy] = ids,
    pointsOf = (id) => groupById(store.state, id).route.map(round);
  does('set_route', { groupId: patrol, points: [{ pos: at(4000, 0) }, { pos: at(4000, 3000) }, { pos: at(0, 200) }] });
  does('set_route', { groupId: convoy, points: [{ pos: at(4000, 1000) }, { pos: at(9000, 1000) }] });
  const before = store.state;
  does('move_objects', { refs: ids.map(ref), byBearingDeg: 90, byDistanceM: 500, route: 'loop' });
  assert.deepEqual(pointsOf(patrol), [[0, 500], [4000, 500], [4000, 3500], [0, 700]]);
  assert.deepEqual(pointsOf(convoy), [[0, 1500], [4000, 1000], [9000, 1000]]);
  store.undo();
  assert.equal(store.state, before);
  does('rotate_objects', { refs: ids.map(ref), byDeg: 90, pivot: 'together', route: 'loop' });
  assert.deepEqual(pointsOf(patrol), [[500, 500], [500, 4500], [-2500, 4500], [300, 500]]);
  assert.deepEqual(pointsOf(convoy), [[-500, 500], [4000, 1000], [9000, 1000]]);
});

test('a route that passes by its start again is a round, wherever it ends; one that only leaves in small steps is none', async () => {
  const { store, does, ids } = await pair();
  const [there, back] = [at(6000, 0), at(0, 200)],
    [id] = ids,
    wayNow = () => groupById(store.state, id).route.slice(1).map(round);
  for (const [points, byM] of [
    [[there, back, there], 500],
    [[there, at(0, 310), there], 0],
    [[at(100, 0), at(250, 0), there], 0],
  ]) {
    does('set_route', { groupId: id, points: points.map((pos) => ({ pos })) });
    does('move_objects', { refs: [ref(id)], byBearingDeg: 0, byDistanceM: 500, route: 'loop' });
    assert.deepEqual(wayNow(), points.map(({ x, y }) => [x + byM, y]));
    store.undo();
  }
});

test('a patrol of the draw goes with its way even when it drives it once; a convoy, which has the same role, does not', async () => {
  const { store, does } = await smallStore({ terrain });
  const last = (id) => round(groupById(store.state, id).route.at(-1));
  for (const [slot, x] of [['patrol', 6500], ['patrol2', 6500], ['convoy', 6000], ['convoy2', 6000]]) {
    const meta = { source: 'generated', role: 'patrol', slot };
    const { groupId } = does('add_group', { ...TANKS, pos: at(0, 0), route: [{ pos: at(6000, 0) }], meta });
    does('move_objects', { refs: [ref(groupId)], byBearingDeg: 0, byDistanceM: 500, route: 'loop' });
    assert.deepEqual(last(groupId), [x, 0], slot);
  }
});

test('a round that ends 300 m from its start is none, and neither is a route of one leg', async () => {
  const { store, does, ids } = await pair();
  const last = () => round(groupById(store.state, ids[0]).route.at(-1));
  const routes = [[at(4000, 0), at(0, 310)], [at(0, 200)]];
  for (const points of routes) {
    does('set_route', { groupId: ids[0], points: points.map((pos) => ({ pos })) });
    const before = last();
    does('move_objects', { refs: [ref(ids[0])], byBearingDeg: 0, byDistanceM: 100, route: 'loop' });
    assert.deepEqual(last(), before);
    store.undo();
  }
});

/** One road, x = -10000, and a way to it from as far as DCS looks. */
const openCountry = () => {
  const onRoad = ({ x, y }) => ({ x: -10000, y, distanceM: Math.abs(x + 10000) });
  const path = (...ends) => {
    const points = ends.map(onRoad);
    return { points, lengthM: Math.abs(points[0].y - points[1].y), offRoadM: points.map(({ distanceM }) => distanceM) };
  };
  return { ...terrain, roads: { nearest: (point, maxM) => (onRoad(point).distanceM <= maxM ? onRoad(point) : null), path } };
};

test('the points of a round go back on the road when it is near, and the round still closes on the group', async () => {
  const { store, does } = await smallStore({ terrain: openCountry() });
  const { groupId } = does('add_group', { ...TANKS, pos: at(-10000, 0) });
  const pointsNow = () => groupById(store.state, groupId).route.map(round);
  does('set_route', { groupId, followRoads: true, points: [at(-10000, 6000), at(-10000, 9000), at(-10000, 0)].map((pos) => ({ pos })) });
  const before = store.state;
  const moveBy = (byDistanceM) => does('move_objects', { refs: [ref(groupId)], byBearingDeg: 0, byDistanceM, route: 'loop' });
  moveBy(599);
  assert.deepEqual(pointsNow(), [[-9401, 0], [-10000, 6000], [-10000, 9000], [-9401, 0]]);
  store.undo();
  assert.equal(store.state, before);
  moveBy(600);
  assert.deepEqual(pointsNow(), [[-9400, 0], [-9400, 6000], [-9400, 9000], [-9400, 0]], 'further, they stay across country');
  store.undo();
  does('rotate_objects', { refs: [ref(groupId)], byDeg: 4, route: 'loop' });
  const [, first, second] = pointsNow();
  assert.deepEqual([first[0], second[0]], [-10000, Math.round(-10000 - 9000 * Math.sin(4 * Math.PI / 180))]);
});

test('the round of a ship goes with it, that of a flight never does: its points are aimed at something', async () => {
  const { store, does } = await smallStore();
  const legs = [at(20000, 0), at(20000, 9000), at(0, 0)].map((pos) => ({ pos }));
  const { groupId: flight } = does('add_flight', { side: 'blue', country: 'USA', type: 'F-4E-45MC', count: 1, player: false, start: 'air',
    pos: at(0, 0), route: legs });
  const ship = groups(store.state).find(({ category }) => category === 'ship'),
    from = at(ship.x, ship.y);
  does('delete_objects', { refs: [ref(9)] }); // what stands on its deck would hold it there
  does('set_route', { groupId: ship.id, points: legs.map(({ pos }) => ({ pos: at(from.x + pos.x / 10, from.y + pos.y / 10) })) });
  const wayOf = (id) => groupById(store.state, id).route.map(round),
    before = [flight, ship.id].map(wayOf);
  does('move_objects', { refs: [ref(flight), ref(ship.id)], byBearingDeg: 0, byDistanceM: 100, route: 'loop' });
  const [flown, sailed] = [flight, ship.id].map(wayOf);
  assert.deepEqual(flown, before[0].map(([x, y], i) => (i ? [x, y] : [x + 100, y])));
  assert.deepEqual(sailed, before[1].map(([x, y]) => [x + 100, y]));
});

test('a round that comes on other roads has other hours', async () => {
  const { store, does, ids } = await pair(at(-5000, 0));
  const hours = () => groupById(store.state, ids[0]).route.map(({ etaS }) => Math.round(etaS));
  const points = [at(-5000, 6000), at(-5000, 0)].map((pos) => ({ pos, speedKmh: 36 }));
  does('set_route', { groupId: ids[0], followRoads: true, points });
  assert.deepEqual(hours(), [0, 600, 1200], 'no road is known there: as the crow flies');
  const { roadLegs } = does('move_objects', { refs: [ref(ids[0])], to: at(-10000, 0), route: 'loop' });
  assert.deepEqual(roadLegs[ids[0]].map(({ kind }) => kind), ['road', 'road']);
  assert.deepEqual(hours(), [0, 900, 1800]);
});

test('the flights follow an objective that turns with others, as they follow one that moves', async () => {
  const { store, does, ids, places } = await pair(at(100000, 10000));
  does('set_objective', { groupId: ids[0] });
  const { groupId: flight } = does('add_flight', { side: 'blue', country: 'USA', type: 'F-4E-45MC', count: 1, player: true, start: 'air',
    pos: at(200000, -20000), route: [{ pos: at(100000, 10000) }, { pos: at(130000, 30000) }] });
  const { followed } = does('rotate_objects', { refs: ids.map(ref), byDeg: 90, pivot: 'together' });
  assert.deepEqual(followed.map(({ groupId }) => groupId), [flight]);
  assert.deepEqual(round(groupById(store.state, flight).route[1]), places()[0]);
});

test('copies stand aside too, and keep their places around each other', async () => {
  const { store, does, ids } = await pair();
  const { created, aside } = does('duplicate_objects', { refs: ids.map(ref), to: at(LAKE_EDGE.x, LAKE_EDGE.y - 500), nearbyM: 500 });
  assert.equal(aside.length, 1);
  assert.equal(aside[0].groupId, created[1].id);
  assert.deepEqual(round(groupById(store.state, created[0].id)), [LAKE_EDGE.x, LAKE_EDGE.y - 500]);
});

test('the settings of a group go to others, section by section, in one step that undoes to the byte', async () => {
  const { store, does, ids } = await pair();
  const [from, to] = ids;
  does('set_group', { groupId: from, lateActivation: true, orders: { roe: 4, alarm: 2, invisible: true } });
  does('arrange_units', { groupId: from, layout: 'wedge', spacingM: 70 });
  for (const { id } of groupById(store.state, from).units) does('set_unit', { unitId: id, skill: 'Excellent' });
  does('set_group', { groupId: to, orders: { dispersalS: 600 } });
  const given = groupById(store.state, from);
  assert.deepEqual(sectionsOf(given), ['orders', 'formation', 'skill']);

  does('copy_settings', { fromGroupId: from, toGroupIds: [to], sections: ['orders'] });
  const told = groupById(store.state, to);
  assert.equal(told.lateActivation, false, 'what makes the first appear calls nobody else');
  assert.deepEqual([told.orders.roe, told.orders.alarm, told.orders.invisible, told.orders.dispersalS], [4, 2, true, 0]);
  assert.equal(told.units[0].skill, 'Average', 'a section that was not asked for stays');

  const before = store.state;
  const { copied, skipped } = does('copy_settings', { fromGroupId: from, toGroupIds: [to, 6, 12], sections: ['formation', 'skill'] });
  assert.deepEqual(copied, { formation: [to], skill: [to, 12] });
  assert.deepEqual(new Set(skipped.map(({ groupId, section, code }) => `${groupId} ${section} ${code}`)),
    new Set(['6 formation OTHER_KIND', '6 skill OTHER_KIND', '12 formation OTHER_KIND']));
  const now = groupById(store.state, to);
  assert.deepEqual([now.meta.formation, now.meta.spacingM], ['wedge', 70]);
  assert.ok(now.units.every(({ skill }) => skill === 'Excellent'));
  assert.equal(groupById(store.state, from), groupById(before, from), 'the group they come from does not change');
  store.undo();
  assert.equal(store.state, before);
  undoesAll(store, textsOf((await smallStore()).store.state));
});

test('a route is given as the same way from the own place of a column, and as the same points to a flight', async () => {
  const { store, does, ids } = await pair();
  does('add_waypoint', { groupId: ids[0], point: { pos: at(3000, 500), formation: 'Vee', speedKmh: 20 } });
  does('copy_settings', { fromGroupId: ids[0], toGroupIds: [ids[1]], sections: ['route'] });
  const [, point] = groupById(store.state, ids[1]).route;
  assert.deepEqual([...round(point), point.formation, Math.round(point.speedKmh)], [3000, 1500, 'Vee', 20]);
  does('copy_settings', { fromGroupId: 13, toGroupIds: [12], sections: ['route'] });
  assert.deepEqual(round(groupById(store.state, 12).route[1]), round(groupById(store.state, 13).route[1]));
});

test('what an aircraft carries goes to the same type alone, aircraft by aircraft', async () => {
  const { store, does, refuses } = await smallStore({ terrain });
  const put = (x, type) => does('add_flight', { side: 'blue', country: 'USA', type, count: 2, player: true, start: 'air', pos: at(x, 0),
    route: [{ pos: at(x, 50000) }] }).groupId;
  const [from, to, other] = [put(50000, 'F-16C_50'), put(60000, 'F-16C_50'), put(70000, 'F-15C')];
  does('set_payload', { groupId: from, pylons: {}, fuelShare: 0.5 });
  const payloads = (id) => does('get_object', { ref: ref(id), parts: ['payload'] }).object.payload.map(({ unitId, ...carried }) => carried);
  assert.notDeepEqual(payloads(to), payloads(from));
  const { copied, skipped } = does('copy_settings', { fromGroupId: from, toGroupIds: [to, other], sections: ['load', 'radio', 'livery'] });
  assert.deepEqual([copied.load, copied.radio], [[to], [to]]);
  assert.deepEqual([...new Set(skipped.map(({ groupId }) => groupId))], [other]);
  assert.deepEqual(payloads(to), payloads(from));
  refuses('copy_settings', { fromGroupId: from, toGroupIds: [other], sections: ['load'] }, 'NOTHING_TO_COPY');
});

test('every group of the mission can be locked and freed in one step, and the file does not change by it', async () => {
  const { store, does } = await smallStore({ terrain }),
    texts = textsOf(store.state);
  const ids = groups(store.state).map(({ id }) => id);
  does('lock_groups', { groupIds: ids, locked: true });
  assert.ok(groups(store.state).every(({ meta }) => meta.locked && !meta.touched));
  assert.deepEqual(textsOf(store.state), texts);
  store.undo();
  assert.ok(groups(store.state).every(({ meta }) => !meta?.locked));
});

test('the middle that things turn around is the mean of their places', () => {
  assert.deepEqual(centre([at(0, 0), at(0, 30), at(90, 0)]), at(30, 10));
});

test('of several, a convoy that cannot keep its hour stays, and the others go; all or none when it is asked', async () => {
  const { does, refuses, ids } = await pair();
  const { groupId: convoy } = does('add_group', { ...TANKS, pos: at(5000, 2000), units: [{ type: 'Ural-375', count: 2 }],
    route: [{ pos: at(9000, 2000), etaS: 150 }] });
  const refs = [...ids, convoy].map(ref), way = { to: at(1000, 7000), route: 'keep' };
  refuses('move_objects', { refs, ...way, allOrNothing: true }, 'UNREACHABLE_TIME');
  const { moved, left } = does('move_objects', { refs, ...way });
  assert.deepEqual(moved.map(({ id }) => id), ids);
  assert.deepEqual(left.map(({ id, code }) => [id, code]), [[convoy, 'UNREACHABLE_TIME']]);
  assert.ok(left[0].params.earliestS > 150);
});

test('of several, one that is locked stays, and is said with the others', async () => {
  const { store, does, ids } = await pair();
  does('lock_groups', { groupIds: [ids[0]], locked: true });
  const [x] = [groupById(store.state, ids[0]).x];
  const ways = [['move_objects', { byBearingDeg: 90, byDistanceM: 300 }], ['rotate_objects', { byDeg: 20, pivot: 'together' }]];
  for (const [op, input] of ways) {
    const { left } = does(op, { refs: ids.map(ref), ...input });
    assert.deepEqual(left.map(({ id, code }) => [id, code]), [[ids[0], 'LOCKED']]);
  }
  assert.equal(groupById(store.state, ids[0]).x, x);
});

test('the copy of a transport shares the troops out among its own aircraft', async () => {
  const { store, does } = await smallStore({ terrain });
  const red = { side: 'red', country: 'USSR' };
  const squads = [2000, 2300, 2600].map((y) => {
    const { groupId } = does('add_group', { ...red, pos: at(1000, y), units: [{ type: 'Infantry AK ver2', count: 4 }] });
    does('add_task', { groupId, index: 0, task: 'waitForTransport', params: {} });
    return groupId;
  });
  const { groupId } = does('add_flight', { ...red, type: 'Mi-8MT', count: 2, player: false, start: 'groundCold', pos: at(3000, 3000),
    role: 'transport', route: [{ pos: at(2000, 2000) }] });
  does('add_task', { groupId, index: 1, task: 'pickUp', params: { groupIds: squads, pos: at(1500, 2500) } });
  const shares = (id) => {
    const { units } = groupById(store.state, id), table = indexOf(store.state.docs.mission.root).groups.get(id).table;
    const { distribution } = toJS(list(get(table, 'route', 'points', 2, ...ENTRIES)).at(-1)).params;
    return units.map((unit) => distribution[unit.id]);
  };
  const [alone] = does('duplicate_objects', { refs: [ref(groupId)], to: at(6000, 3000) }).created;
  assert.deepEqual([shares(groupId), shares(alone.id)], [[[squads[0], squads[2]], [squads[1]]], [[squads[0], squads[2]], [squads[1]]]]);
  const { created } = does('duplicate_objects', { refs: [groupId, ...squads].map(ref), to: at(6000, 6000) });
  const [flight, a, b, c] = created.map(({ id }) => id);
  assert.deepEqual(shares(flight), [[a, c], [b]]);
});
