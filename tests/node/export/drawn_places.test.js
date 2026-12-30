/** The drawings that a draw leaves behind, when it takes the objective elsewhere. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withMeta } from '../../../src/core/state.js';
import { farDrawings } from '../../../src/export/drawn_places.js';
import { toLatLon } from '../../../src/export/projection.js';
import { GOAL, strike } from './missions.js';

const at = (north, east = 0) => toLatLon('Syria', { x: GOAL.x + north * 1000, y: GOAL.y + east * 1000 });
const ring = (name, km, radiusKm) => ({ type: 'circle', name, radiusNm: radiusKm / 1.852, color: '#ff0000', ...at(km) });
const shape = (name, more, ...places) => ({ type: 'zone', kind: 'lines', name, color: '#ff0000', ...more,
  points: places.map(([north, east]) => Object.values(at(north, east))) });
const layer = (items, more) => ({ id: 'l', name: 'Plan', visible: true, source: { kind: 'drawn', file: '' }, to: 'blue', items, ...more });
const farOf = (items, more) => farDrawings(withMeta(strike().state, { drawings: [layer(items, more)] }), GOAL);

test('what is all farther than twenty kilometres is said; what comes closer, or goes around, is not', () => {
  const items = [
    ring('Near', 18, 1), ring('Far', 24, 1), ring('Comes close', 30, 12),
    shape('Passes by', {}, [30, -40], [-10, 0], [30, 40]), shape('Far line', {}, [40, -40], [40, 40]),
  ];
  assert.deepEqual(farOf(items).names, ['Far', 'Far line']);
  // without a name, which would be written in the middle
  const square = [[60, -60], [60, 60], [-60, 60], [-60, -60]];
  assert.deepEqual([{ closed: true }, {}].map(more => farOf([shape('', more, ...square)]).names), [[], ['Plan']]);
  const { places } = farOf([ring('Far', 24, 1)]);
  assert.ok(places.length >= 4 && places.every(({ x }) => x > GOAL.x + 22000 && x < GOAL.x + 26000), 'enough to show it');
});

test('only what the user drew himself, and that goes in the mission', () => {
  const far = [ring('Far', 40, 1)];
  assert.deepEqual(['red', 'all', 'nobody', null].map(to => farOf(far, { to }).names.length), [1, 1, 0, 0]);
  assert.deepEqual(farOf(far, { source: { kind: 'combatflite', file: 'a.cf' } }).names, []);
  assert.deepEqual(farOf([{ type: 'point', name: '', ...at(40) }]).names, [], 'a point without a name is not written');
});
