/** On a terrain that knows its heights, a radar and a mast stand where they see. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heightAbove, maskTowards } from '../../../src/engine/heights.js';
import { flatland } from './flatland.js';
import { EVERYTHING, inSlot, orderWith, play } from './mission_kit.js';

/** Long hills from north to south, 300 m high, one every eight kilometres. */
const altitudeM = ({ y }) => 200 + 150 * Math.cos(y / 8000 * 2 * Math.PI);
/** The highest angle, looked for every 500 m. */
function horizonDeg(point, headingDeg, { heightM, reachM }) {
  const [c, s] = [Math.cos(headingDeg * Math.PI / 180), Math.sin(headingDeg * Math.PI / 180)];
  const eyeM = altitudeM(point) + heightM;
  const angles = Array.from({ length: reachM / 500 }, (_, i) => 500 * (i + 1))
    .map((d) => Math.atan2(altitudeM({ x: point.x + d * c, y: point.y + d * s }) - eyeM, d));
  return Math.max(...angles) * 180 / Math.PI;
}
const HILLS = { ...flatland, altitudeM, horizonDeg };
const HINDS = { flights: [{ type: 'Mi-24P', count: 4 }, { type: 'Mi-24P', count: 4 }] };
const mean = (list) => list.reduce((sum, v) => sum + v, 0) / list.length;

test('height above what is around, and what stands in the way', () => {
  assert.ok(heightAbove(HILLS, { x: 0, y: 0 }) > 100 && heightAbove(HILLS, { x: 0, y: 4000 }) < -100);
  assert.equal(maskTowards(HILLS, { x: 0, y: 0 }, { x: 0, y: 12000 }), 0, 'from a crest, every other crest is lower by a mast');
  assert.ok(maskTowards(HILLS, { x: 0, y: 4000 }, { x: 0, y: 12000 }) > 3, 'from the bottom of a valley, the next hill hides the sky');
  assert.deepEqual([heightAbove(flatland, { x: 0, y: 0 }), maskTowards(flatland, { x: 0, y: 0 }, { x: 0, y: 9000 })], [0, 0]);
});

test('early warning radars and radio relays go up the hills; the reason says how high', () => {
  const heights = { earlyWarning: [], objective: [] };
  for (let i = 0; i < 12; i++) {
    const kind = i % 2 ? 'radioRelay' : 'depot';
    const order = orderWith({ seed: `H${i}`, difficulty: 'hard', players: HINDS, objective: { kind }, extras: EVERYTHING });
    const { after, result } = play(order, HILLS);
    inSlot(after, 'earlyWarning').slice(0, 1).forEach((g) => {
      heights.earlyWarning.push(altitudeM(g));
      if (heightAbove(HILLS, g) > 40) assert.ok(g.meta.why.some((w) => w.code === 'HIGH_GROUND'));
    });
    if (i % 2) heights.objective.push(altitudeM(result.summary.objective));
  }
  Object.entries(heights).forEach(([sort, list]) => assert.ok(list.length > 3 && mean(list) > 280, `${sort}: ${Math.round(mean(list))} m`));
});
