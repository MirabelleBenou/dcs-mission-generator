/** The more the players, the more there is to meet. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { LEVELS } from '../../../src/engine/templates.js';
import { airfieldAt, flatland } from './flatland.js';
import { EVERYTHING, inSlot, orderWith, play } from './mission_kit.js';

/** Room for eight flights on every airfield. */
const LARGE = { ...flatland, airfields: flatland.airfields.map(({ id, name, x, y }) => {
  const [here, there] = [airfieldAt(id, name, x, y), airfieldAt(id, name, x + 60, y)];
  return { ...here, stands: [...here.stands, ...there.stands.map((s) => ({ ...s, id: s.id + 24, name: String(s.id + 24) }))] };
}) };
const phantoms = (count) => ({ flights: Array.from({ length: count / 4 }, () => ({ type: 'F-4E-45MC', count: 4 })) });
const orderFor = (count, changes = {}) => (
  orderWith({ players: phantoms(count), extras: EVERYTHING, objective: { kind: 'depot' }, ...changes }));
const slotsOf = (result) => Object.keys(result.summary.slots);
const onGround = (state) => groups(state).filter((g) => ['vehicle', 'static'].includes(g.category))
  .reduce((sum, g) => sum + g.units.length, 0);

test('past two flights, each flight meets more: more points, more units, and never more than 120 of them on the ground', () => {
  for (const difficulty of LEVELS) {
    const missions = [8, 12, 16, 28].map((count) => play(orderFor(count, { difficulty }), LARGE));
    const points = missions.map(({ result }) => result.summary.threatPoints);
    const units = missions.map(({ after }) => onGround(after));
    assert.ok(points[0] < points[1] && points[1] < points[2] && points[2] <= points[3], `${difficulty}: ${points}`);
    assert.ok(points[3] >= 2 * points[0], `${difficulty}: ${points}`);
    assert.ok(units[0] < units[1] && Math.max(...units) <= 120, `${difficulty}: ${units}`);
  }
});

test('first more groups around the objective, then one or two more objectives, close and out of reach of the first', () => {
  const [two, three, seven] = [8, 12, 28].map((count) => play(orderFor(count), LARGE));
  assert.ok(!slotsOf(two.result).some((slot) => /\d$/.test(slot)), 'two flights: one group of each sort');
  assert.ok(slotsOf(three.result).some((slot) => /^(close|guns|short|light)2$/.test(slot)), slotsOf(three.result).join());
  assert.ok(slotsOf(seven.result).includes('second2'));
  const { objective } = seven.result.summary;
  ['second1', 'second2'].forEach((slot) => {
    const site = inSlot(seven.after, slot);
    const metres = Math.hypot(site[0].x - objective.x, site[0].y - objective.y);
    assert.ok(metres >= 4000 && metres <= 15000, `${metres}`);
    assert.equal(new Set(site.map((g) => g.meta.site)).size, 1, 'with its guard, it is one site');
    assert.ok(site.length > 3 && site[0].meta.template === 'east-depot');
    assert.equal(site[0].meta.why[0].code, 'SECOND_OBJECTIVE');
  });
});

test('a bridge has no twin to place: the second objective is then a site of short range', () => {
  const { after } = play(orderFor(28, { objective: { kind: 'bridge' } }), LARGE);
  assert.match(inSlot(after, 'second1')[0].meta.template, /sa8|air-defence/);
});

test('what is not spent is said, and why', () => {
  const { summary } = play(orderFor(28, { difficulty: 'hard' }), LARGE).result;
  const { points, code } = summary.unspent;
  assert.equal(points, summary.budget - summary.threatPoints);
  assert.ok(points > 0 && ['ENOUGH_UNITS', 'ENOUGH_COVER'].includes(code));
});
