/** The judge must see what is wrong, or its silence says nothing. Each case spoils a good mission in one way. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { flatland } from './flatland.js';
import { judge } from './judge.js';
import { EVERYTHING, apply, orderWith, play, tables, withRole } from './mission_kit.js';

const PHANTOMS = { type: 'F-4E-45MC', count: 4 };
const ORDER = orderWith({
  extras: EVERYTHING, difficulty: 'hard', objective: { kind: 'depot' }, players: { flights: [PHANTOMS, PHANTOMS] },
});
const good = play(ORDER, flatland);
const ANYWHERE = { ...flatland, ground: () => 'free' };

const verdict = ({ after = good.after, result = good.result, terrain = flatland, weights = tables }) => (
  judge({ before: good.before, after }, ORDER, result, { terrain, tables: weights }));
const moved = (group, to) => apply(good.after, [{ op: 'move_objects', input: { refs: [{ kind: 'group', id: group.id }], to } }], ANYWHERE);
const airDefence = (type) => withRole(good.after, 'airDefence').find((g) => g.units.some((u) => u.type.startsWith(type)));

const says = (lines, rule) => assert.ok(lines.some((line) => line.startsWith(rule)), `${rule}: ${lines}`);

test('a good mission is good', () => assert.deepEqual(verdict({}), []));

test('a group in the water, off the road, or on another', () => {
  const [guard] = withRole(good.after, 'close');
  says(verdict({ after: moved(guard, { x: 0, y: -170000 }) }), 'M2 ground');
  const [patrol] = withRole(good.after, 'patrol');
  says(verdict({ after: moved(patrol, { x: patrol.x + 300, y: patrol.y + 300 }) }), 'M6 off the road');
  const [objective] = withRole(good.after, 'objective');
  says(verdict({ after: moved(guard, { x: objective.x + 1, y: objective.y + 1 }) }), 'one on another');
});

test('an enemy near an airfield, or a site that reaches the base', () => {
  const { base } = good.result.summary;
  const site = airDefence('Kub 1S91');
  const lines = verdict({ after: moved(site, { x: base.x + 3000, y: base.y }) });
  ['M3 near an airfield', 'M5 base in range', 'M4 medium range place'].forEach((rule) => says(lines, rule));
  const [, , initial] = groups(good.after).find((g) => g.players).route;
  says(verdict({ after: moved(site, { x: initial.x, y: initial.y }) }), 'M8 initial point under fire');
});

test('a site that looks away, too many points, a type of another time', () => {
  const site = airDefence('Kub 1S91');
  const turned = apply(good.after, [{ op: 'rotate_objects', input: { refs: [{ kind: 'group', id: site.id }], byDeg: 180 } }], ANYWHERE);
  says(verdict({ after: turned }), 'M4 looks away');
  says(verdict({ result: { ...good.result, summary: { ...good.result.summary, budget: 3 } } }), 'M4 budget');
  const vehicles = Object.fromEntries(Object.entries(tables.serviceYears.vehicles).map(([type, [, ...rest]]) => [type, [2050, ...rest]]));
  says(verdict({ weights: { ...tables, serviceYears: { ...tables.serviceYears, vehicles } } }), 'M7 not in service');
});

test('a flight that misses the objective or comes back the way it came', () => {
  const flight = groups(good.after).find((g) => g.players);
  const point = (index, to) => apply(good.after, [{ op: 'move_waypoint', input: { groupId: flight.id, index, to } }], ANYWHERE);
  const over = flight.route[3];
  says(verdict({ after: point(3, { x: over.x + 5000, y: over.y }) }), 'M8 misses the objective');
  says(verdict({ after: point(4, { x: flight.route[2].x, y: flight.route[2].y }) }), 'M8 same way out');
});
