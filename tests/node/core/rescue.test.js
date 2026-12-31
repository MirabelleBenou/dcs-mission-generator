/** The helicopter that guards a ship, second by second: never within 150 m of a hull, and never far, whatever the way of the ship. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { rescueDoes } from '../../../src/core/rescue.js';
import { groupById, tasksAt } from '../../../src/core/views.js';
import { smallMission, tables } from './helpers.js';

const blank = await smallMission();
const run = (state, name, input) => runOperation({ state, terrain: null, tables }, name, input);
const rad = (deg) => deg * Math.PI / 180;
const step = ({ x, y }, deg, metres) => (
  { x: Math.round(x + metres * Math.cos(rad(deg))), y: Math.round(y + metres * Math.sin(rad(deg))) });

/** A ship that goes along these legs, `[heading, metres, km/h]`, with others around it, and the helicopter that guards it. */
function sailing(type, legs, others = [], roundTo = null) {
  const start = { x: 0, y: 0 }, route = [];
  for (const [deg, metres, speedKmh = 40] of legs) route.push({ pos: step(route.at(-1)?.pos ?? start, deg, metres), speedKmh });
  const around = others.map(([kind, ahead, right]) => ({ type: kind, pos: step(step(start, legs[0][0], ahead), legs[0][0] + 90, right) }));
  const put = run(blank, 'add_ships', { side: 'blue', country: 'USA', pos: start, units: [{ type, pos: start }, ...around], route });
  const told = roundTo === null ? put
    : run(put.state, 'add_task', { groupId: put.groupId, index: legs.length, task: 'switchWaypoint', params: { toIndex: roundTo } });
  const { state, groupId } = run(told.state, 'set_rescue', { unitId: put.unitIds[0], on: true });
  return { state, unitId: put.unitIds[0], ship: groupById(state, put.groupId), guard: groupById(state, groupId) };
}

/** Where a route is at an hour, on straight legs, and its heading there. */
function placeAt(route, atS) {
  const k = Math.max(1, route.findIndex(({ etaS }) => etaS >= atS)), [a, b] = [route[k - 1], route[k]];
  const share = Math.min(1, Math.max(0, (atS - a.etaS) / (b.etaS - a.etaS)));
  return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share, deg: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI };
}
/** How far it is from a hull, ahead of its middle and to the side. */
function fromHull(p, ship, type) {
  const [dx, dy] = [p.x - ship.x, p.y - ship.y], [cos, sin] = [Math.cos(rad(ship.deg)), Math.sin(rad(ship.deg))];
  const [ahead, right] = [dx * cos + dy * sin, dy * cos - dx * sin], [long, wide] = tables.ships.types[type].sizeM;
  return { ahead, metres: Math.hypot(Math.max(0, Math.abs(ahead) - long / 2), Math.max(0, Math.abs(right) - wide / 2)) };
}

/** Looks at every second: every hull of the group, whether the others turn with the first or keep their bearing. */
function judged({ ship: { units: [own, ...others], route }, guard }, until = route.at(-1).etaS) {
  const seen = { least: Infinity, most: 0, ahead: 0, behind: 0 }, first = placeAt(route, 0).deg;
  for (let t = 1; t < until; t++) {
    const lead = placeAt(route, t), p = placeAt(guard.route, t), by = rad(lead.deg - first);
    const { ahead, metres } = fromHull(p, lead, own.type);
    const near = others.flatMap(({ type, x, y }) => {
      const [dx, dy] = [x - own.x, y - own.y];
      return [[dx, dy], [dx * Math.cos(by) - dy * Math.sin(by), dx * Math.sin(by) + dy * Math.cos(by)]]
        .map(([ox, oy]) => fromHull(p, { x: lead.x + ox, y: lead.y + oy, deg: lead.deg }, type).metres);
    });
    seen.least = Math.min(seen.least, metres, ...near);
    seen.most = Math.max(seen.most, metres);
    seen.ahead = Math.max(seen.ahead, ahead);
    seen.behind = Math.max(seen.behind, -ahead);
  }
  return seen;
}
const guards = (made, what) => {
  const seen = judged(made), { least, most, ahead, behind } = seen;
  assert.ok(least >= 150, `${what}: ${least.toFixed(0)} m from a hull`);
  assert.ok(ahead <= 400 && behind <= 400 && most <= 400, `${what}: ${JSON.stringify(seen)}`);
  return seen;
};
const SCREEN = [['PERRY', 2800, 0], ['TICONDEROG', 900, -3300]];

test('a ship that turns back has it on the same side of the world, and never under it', () => {
  for (const type of ['Stennis', 'LHA_Tarawa', 'PERRY']) {
    const made = sailing(type, [[20, 10000], [200, 20000], [20, 20000], [200, 20000]], SCREEN);
    guards(made, type);
    const speeds = made.guard.route.slice(1, -1).map(({ speedKmh }) => speedKmh);
    assert.ok(speeds.every((kmh) => Math.abs(kmh - 40) < 1), `at the speed of the ship: ${speeds}`);
  }
});

test('every turn, to starboard and to port, from any side', () => {
  for (let deg = -180; deg <= 180; deg += 10) {
    for (const then of [90, -90, 180, 135, -45]) {
      guards(sailing('Stennis', [[0, 6000], [deg, 6000, 25], [deg + then, 6000, 50], [deg, 6000]], SCREEN), `${deg}° then ${then}°`);
    }
  }
});

test('any way that somebody gives to a ship, of legs of 600 m and more', () => {
  let seed = 20261231;
  const chance = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 60; i++) {
    let deg = 0;
    const legs = Array.from({ length: 2 + Math.floor(chance() * 6) }, () => {
      deg += chance() * 360;
      return [deg, 600 + chance() * 12000, 12 + chance() * 43];
    });
    guards(sailing(['Stennis', 'Forrestal', 'LHA_Tarawa', 'PERRY'][i % 4], legs, SCREEN), JSON.stringify(legs));
  }
});

test('a ship that goes round has it go round, at its pace', () => {
  const rounds = [[[[0, 20000]], 0], [[[0, 9000], [90, 9000], [180, 9000]], 0], [[[0, 9000], [120, 9000], [240, 5000]], 1]];
  for (const [legs, to] of rounds) {
    const made = sailing('Stennis', legs.map((leg) => [...leg, 36]), [], to), { guard, ship, state } = made;
    const [{ task, params }] = tasksAt(state, guard.id, guard.route.length - 1);
    assert.equal(task, 'switchWaypoint');
    // three laps of each, by its own points and speeds
    const laps = (route, back) => {
      const all = [{ ...route[0], etaS: 0 }];
      for (let i = 1, lap = 0; lap < 3; i = i === route.length - 1 ? back : i + 1) {
        const from = all.at(-1), metres = Math.hypot(route[i].x - from.x, route[i].y - from.y);
        all.push({ ...route[i], etaS: from.etaS + metres / ((route[i].speedKmh || 36) / 3.6) });
        if (i === route.length - 1) lap++;
      }
      return all;
    };
    const twice = laps(ship.route, to), flown = laps(guard.route, params.toIndex);
    const until = Math.min(twice.at(-1).etaS, flown.at(-1).etaS);
    const { least, behind } = judged({ ship: { ...ship, route: twice }, guard: { route: flown } }, until);
    assert.ok(least >= 150 && behind <= 400, `${JSON.stringify(legs)}: ${least.toFixed(0)} m, ${behind.toFixed(0)} m behind`);
  }
});

test('what is told is what it does', () => {
  const does = (made) => rescueDoes({ state: made.state, tables }, made.unitId);
  const straight = does(sailing('Stennis', [[0, 20000]])), port = sailing('Stennis', [[0, 9000], [180, 9000]]);
  assert.deepEqual([straight.way, Math.round(straight.leastM), Math.round(straight.mostM)], ['beside', 226, 226]);
  const seen = judged(port), told = does(port);
  assert.equal(told.way, 'astern');
  assert.ok(Math.abs(told.leastM - seen.least) < 8 && Math.abs(told.mostM - seen.most) < 8, JSON.stringify([told, seen]));
  assert.equal(does(sailing('Stennis', [[0, 9000], [90, 9000], [180, 9000]])).way, 'beside');
  // four frigates abreast of a carrier leave it no room: it is told, not hidden
  const tight = does(sailing('Stennis', [[0, 9000]], [['PERRY', -400, 0], ['PERRY', -300, 300], ['PERRY', -300, -300]]));
  assert.ok(tight.leastM < 150, `${tight.leastM}`);
});
