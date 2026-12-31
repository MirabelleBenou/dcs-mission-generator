/** Where a column of the draw may drive, and what becomes of a patrol that has nowhere to turn. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distanceToPath } from '../../../src/engine/geometry.js';
import { driveOf } from '../../../src/engine/drive.js';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { flatland } from './flatland.js';
import { EVERYTHING, apply, blank, inSlot, judged, orderWith, play, tables } from './mission_kit.js';

/** Flatland under trees: its open ground is changed place by place. */
const wooded = (isOpen) => ({ ...flatland, ground: (p) => {
  const ground = flatland.ground(p);
  return ground === 'free' && !isOpen(p) ? 'forest' : ground;
} });
const roadM = (p) => flatland.roads.nearest(p, 100)?.distanceM ?? Infinity;
const metresToWay = (group, { units }) => {
  const way = [group, ...driveOf(flatland, group).points];
  return Math.min(...units.map((u) => distanceToPath(u, way)));
};

test('where only the sides of the roads are open, no second column drives over those who stand there', () => {
  const verges = wooded((p) => roadM(p) <= 50), context = { state: blank(), terrain: verges, tables };
  let decoys = 0;
  // whoever is asked again comes last: a radar after the column (T2 had it on its road), then the column after the radar
  const asked = [[2, 'earlyWarning', 1], [2, 'earlyWarning', 7], [3, 'earlyWarning', 4], [3, 'decoy', 4], [4, 'earlyWarning', 2]];
  for (const [i, slot, times] of asked) {
    const tries = { [slot]: times };
    const order = orderWith({ genre: 'interdiction', seed: `T${i}`, side: 'red', difficulty: 'hard', extras: EVERYTHING,
      players: { flights: [{ type: 'F-4E-45MC', count: 4 }] } });
    const result = draw(order, { ...context, tries }), after = apply(blank(), result.operations, verges);
    assert.deepEqual(judged({ before: blank(), after }, order, result, verges), [], `T${i}`);
    for (const decoy of inSlot(after, 'decoy')) {
      decoys += 1;
      const near = groups(after).filter((g) => g.category === 'vehicle' && g.route.length < 2 && metresToWay(decoy, g) < 25);
      assert.deepEqual(near.map(({ name }) => name), [], `T${i} ${JSON.stringify(tries)}`);
    }
  }
  assert.ok(decoys >= 4, `${decoys} second columns`);
});

const NEAR = { x: -14000, y: 14000 };
const ofPatrols = (seed) => orderWith({ seed, objective: { kind: 'depot', near: NEAR }, extras: { patrols: true } });

test('a patrol goes round a site that is kept on its road', () => {
  let moved = 0;
  for (let i = 0; i < 10; i++) {
    const order = ofPatrols(`P${i}`), [first] = inSlot(play(order, flatland).after, 'patrol');
    const { points } = driveOf(flatland, first), { x, y } = points[Math.floor(points.length / 2)];
    const site = { side: 'red', country: 'Russia', name: 'Kept', pos: { x, y }, units: [{ type: 'Ural-375' }],
      route: [{ pos: { x: x + 5, y }, speedKmh: 1, formation: 'On Road' }] };
    const before = apply(blank(), [{ op: 'add_group', input: site }], flatland), [there] = groups(before);
    const { after } = play(order, flatland, before);
    for (const patrol of inSlot(after, 'patrol')) {
      moved += 1;
      assert.ok(metresToWay(patrol, there) >= 25, `P${i}: over ${there.name}`);
    }
  }
  assert.ok(moved > 5, `${moved} patrols`);
});

test('a patrol with no open ground around stays beside its road, and says so; without a verge there is none, and that is said', () => {
  // the road itself is under the trees: whoever is moved along it is still among them
  const verges = wooded((p) => roadM(p) > 10 && roadM(p) <= 40), trees = wooded(() => false);
  const trucks = { side: 'red', country: 'Russia', name: 'Trucks', pos: NEAR, units: [{ type: 'Ural-375', count: 4 }] };
  const before = apply(blank(), [{ op: 'add_group', input: trucks }], flatland), [{ id }] = groups(before);
  for (let i = 0; i < 6; i++) {
    const order = { ...ofPatrols(`P${i}`), objective: { kind: 'any', groupId: id } };
    const { after, result } = play(order, verges, before), [patrol] = inSlot(after, 'patrol');
    assert.ok(patrol, `P${i}: ${JSON.stringify(result.refused)}`);
    assert.equal(patrol.route.length, 1);
    assert.equal(patrol.meta.why[0].code, 'HALTED');
    const isBeside = (u) => verges.ground(u) === 'free' && roadM(u) > 12 && roadM(u) < 40;
    assert.ok(patrol.units.every(isBeside), `P${i}: ${patrol.units.map(roadM)} m from the road`);
    const none = play(order, trees, before);
    assert.deepEqual(inSlot(none.after, 'patrol'), []);
    assert.ok(none.result.refused.some(({ role, code }) => role === 'patrol' && code === 'NO_ROAD'), `P${i} says nothing`);
  }
});
