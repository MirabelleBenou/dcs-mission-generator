/** The way in, the way out, and the axis of arrival that everything else is placed on. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { planRoute } from '../../../src/engine/route.js';
import { createRandom } from '../../../src/engine/random.js';
import { flatland, numberOf } from './flatland.js';
import { EVERYTHING, apply, blank, orderWith, play, tables } from './mission_kit.js';

const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const heading = (a, b) => (Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + 360) % 360;
const angle = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const along = (points, stepM = 500) => points.slice(1).flatMap((p, i) => {
  const count = Math.ceil(metres(p, points[i]) / stepM);
  return Array.from({ length: count }, (_, k) => ({ x: points[i].x + (p.x - points[i].x) * k / count,
    y: points[i].y + (p.y - points[i].y) * k / count }));
});
const [BASE, OBJECTIVE] = [{ x: -60000, y: -60000 }, { x: 20000, y: 0 }];
const plan = (seed, changes = {}) => planRoute(createRandom('way', seed), {
  base: BASE, objective: OBJECTIVE, circles: [], category: 'helicopter', kmh: 180, longestM: 500000, terrain: flatland, ...changes,
});
const halves = ({ points }) => {
  const over = points.findIndex((p) => p.name === 'OBJ');
  return [points.slice(0, over + 1), points.slice(over)];
};

test('a site halfway, or two in a row, are flown around, there and back, as long as the time allows it', () => {
  for (let i = 0; i < 20; i++) {
    const halfway = [{ x: -20000 + 1500 * (i % 5), y: -30000 + 1500 * (i % 4), reachM: 30000 }];
    const inRow = [{ x: -42000 + 500 * i, y: -30000, reachM: 14000 }, { x: -8000, y: -34000 + 500 * i, reachM: 14000 }];
    [halfway, inRow].forEach((circles) => {
      const route = plan(i, { circles });
      assert.ok(route.inTime && route.avoidableM < 500, `${i}: ${Math.round(route.avoidableM)} m under fire`);
      circles.forEach((c) => assert.ok(along(route.points).every((p) => metres(p, c) > c.reachM - 500)));
    });
  }
});

test('when there is no way around in time, the mission says how far the players fly under fire', () => {
  const hinds = { flights: [{ type: 'Mi-24P', count: 4, airfieldId: numberOf('Vale') }] };
  const units = ['Kub 1S91 str', 'Kub 2P25 ln'].map((type) => ({ type }));
  const site = { op: 'add_group', input: { side: 'red', country: 'CJTF Red', units, pos: { x: -33000, y: -38000 } } };
  const before = apply(blank(), [site], { ...flatland, ground: () => 'free' });
  const order = orderWith({ players: hinds, sessionMin: 90, objective: { kind: 'depot', near: { x: 2000, y: 2000 } } });
  const { summary, refused } = play(order, flatland, before).result;
  const told = refused.find((r) => r.code === 'WAY_UNDER_FIRE');
  assert.ok(told && told.params.distanceM > 500, JSON.stringify(refused));
  assert.ok(summary.flights[0].underFireM >= told.params.distanceM);
});

test('the way back is another way: it does not cross the way in, and two thirds of it are apart', () => {
  for (let i = 0; i < 60; i++) {
    const random = createRandom('pair', i);
    const circles = i % 2 ? [{ x: random() * 60000 - 50000, y: random() * 60000 - 60000, reachM: 9000 }] : [];
    const [there, back] = halves(plan(i, { circles, category: i % 3 ? 'helicopter' : 'plane', arrivalDeg: 180 + random() * 90 }));
    const far = (p) => metres(p, BASE) > 8000 && metres(p, OBJECTIVE) > 1;
    const meet = along(back, 200).filter(far).filter((p) => along(there, 200).some((q) => metres(p, q) < 150));
    assert.ok(meet.length === 0 || meet.every((p) => metres(p, OBJECTIVE) < 1500), `${i}: the ways cross`);
    const beside = along(back).filter((p) => along(there).some((q) => metres(p, q) < 3000)).length / along(back).length;
    assert.ok(beside <= 0.4, `${i}: ${beside.toFixed(2)} of the way back is the way in`);
  }
});

test('when a site leaves one side only, both ways take it and still stay apart', () => {
  for (let i = 0; i < 40; i++) {
    const [side, offM] = [i % 2 ? 1 : -1, 24000 + 500 * (i % 7)];
    const site = { x: -20000 - side * 0.6 * offM, y: -30000 + side * 0.8 * offM, reachM: 25000 };
    const [there, back] = halves(plan(i, { circles: [site], arrivalDeg: 217 + side * (i % 4) * 8 }));
    const beside = along(back).filter((p) => along(there).some((q) => metres(p, q) < 3000)).length / along(back).length;
    assert.ok(beside <= 0.36, `${i}: ${beside.toFixed(2)} of the way back is the way in`);
  }
});

test('the defences stand on the axis that is flown, and the missiles look at it', () => {
  let told = 0;
  for (let i = 0; i < 25; i++) {
    const order = orderWith({ seed: `X${i}`, difficulty: 'hard', extras: EVERYTHING, objective: { kind: 'factory' } });
    const { result, after } = play(order, flatland);
    const { objective } = result.summary;
    const flown = groups(after).find((g) => g.players).route.find((p) => p.name === 'IP');
    groups(after).filter((g) => g.meta.role === 'airDefence' && g.name === g.meta.site).forEach((g) => {
      const away = angle(heading(objective, g), heading(objective, flown));
      if (g.meta.why.some((w) => w.code === 'ON_ARRIVAL_AXIS')) {
        told++;
        assert.ok(away < 66, `${g.name} is ${Math.round(away)} degrees off the axis`);
      }
    });
  }
  assert.ok(told > 10, `${told}`);
});

test('asking another route moves no group of the enemy', () => {
  const order = orderWith({ difficulty: 'hard', extras: EVERYTHING, objective: { kind: 'depot' } });
  const written = (tries) => draw(order, { terrain: flatland, state: blank(), tables, tries }).operations
    .filter((o) => !o.input.player && o.op !== 'set_generator').map((o) => JSON.stringify(o));
  assert.deepEqual(written({ route: 1 }), written({}));
});
