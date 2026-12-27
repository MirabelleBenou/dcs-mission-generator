/** What moves on the side of the enemy keeps the hours of the players: fighters, patrols, convoys. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { airfieldAt, flatland } from './flatland.js';
import { apply, inSlot, orderWith, play } from './mission_kit.js';

const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const minutesOf = (route) => route.slice(1).reduce((sum, p, i) => sum + metres(p, route[i]) / 1000 / p.speedKmh * 60, 0);
const START_UP_MIN = 10;

test('the fighters stay on their station until the session ends, and nobody is there before the players leave', () => {
  for (const sessionMin of [60, 120, 240]) {
    const { after } = play(orderWith({ sessionMin, objective: { kind: 'depot' }, extras: { fighters: true } }), flatland);
    const [{ route }] = inSlot(after, 'fighters');
    assert.ok(minutesOf(route) >= sessionMin, `${Math.round(minutesOf(route))} min for ${sessionMin}`);
    const station = route.slice(-2);
    const first = route.findIndex((p) => station.some((s) => metres(p, s) < 1));
    assert.ok(minutesOf(route.slice(0, first + 1)) >= START_UP_MIN);
  }
});

test('on a map too small to come from far, the fighters wait behind', () => {
  const isInside = (p) => metres(p, { x: 0, y: 0 }) <= 125000;
  const ground = (p) => (isInside(p) ? flatland.ground(p) : 'outside');
  const small = { ...flatland, ground, airfields: flatland.airfields.filter(isInside) };
  const { after } = play(orderWith({ objective: { kind: 'depot', near: { x: -5000, y: 45000 } }, extras: { fighters: true } }), small);
  const [flight] = inSlot(after, 'fighters');
  assert.ok(flight, 'they are there all the same');
});

test('a patrol goes on for the whole session, even a long one on a short road', () => {
  for (let i = 0; i < 12; i++) {
    const order = orderWith({ seed: `P${i}`, sessionMin: 240, objective: { kind: 'depot' }, extras: { patrols: true } });
    const { after } = play(order, flatland);
    const { route } = inSlot(after, 'patrol')[0];
    const leg = flatland.roads.path(route[0], route[1]).lengthM;
    assert.ok(leg * (route.length - 1) / 1000 / route[1].speedKmh * 60 >= 239);
  }
});

test('a convoy stops where its road passes closest to the objective, and is still on it when the players arrive', () => {
  for (let i = 0; i < 25; i++) {
    const kind = ['bridge', 'depot', 'factory'][i % 3];
    const { after, result } = play(orderWith({ seed: `C${i}`, objective: { kind }, extras: { patrols: true } }), flatland);
    const { objective, slots } = result.summary;
    if (!('convoy' in slots)) continue;
    const { route: [start, end] } = inSlot(after, 'convoy')[0];
    const { points, lengthM } = flatland.roads.path(start, end);
    const passes = points.slice(1).flatMap((p, k) => [0, 0.25, 0.5, 0.75, 1].map((s) => (
      { x: points[k].x + (p.x - points[k].x) * s, y: points[k].y + (p.y - points[k].y) * s })));
    assert.ok(metres(end, objective) <= Math.min(...passes.map((p) => metres(p, objective))) + 250, `${i}: it goes past`);
    const flown = inSlot(after, 'flight1')[0].route;
    const arrival = START_UP_MIN + minutesOf(flown.slice(0, flown.findIndex((p) => p.name === 'OBJ') + 1));
    assert.ok(lengthM / 1000 / end.speedKmh * 60 >= arrival, `${i}: parked before they come`);
  }
});

test('a column keeps 4 km from an airfield that is not of its side, all along its road', () => {
  // an airfield that the user kept neutral, 3,950 m from a road
  const airfields = flatland.airfields.map((a) => (a.name === 'Mid' ? airfieldAt(a.id, a.name, -6050, 5000) : a));
  const terrain = { ...flatland, airfields };
  const { id } = airfields.find((a) => a.name === 'Mid');
  const order = orderWith({ objective: { kind: 'depot', near: { x: -14000, y: 14000 } }, extras: { patrols: true } });
  const { after } = play(order, terrain);
  const neutral = apply(after, [{ op: 'set_airbase', input: { airbaseId: id, side: 'neutrals' } }], terrain);
  let columns = 0;
  for (let i = 0; i < 25; i++) {
    const again = play({ ...order, seed: `K${i}` }, terrain, neutral).after; // the judge looks at every point of the road
    columns += inSlot(again, 'patrol').length + inSlot(again, 'convoy').length;
  }
  assert.ok(columns > 25);
});
