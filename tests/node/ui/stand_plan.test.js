/** The plan of an airfield, without the page: which metres fall where, and which stands a flight asks for. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupById } from '../../../src/core/views.js';
import { standRef } from '../../../src/core/stands.js';
import { standsBeside, standsSeen, standsToTake } from '../../../src/ui/stand_plan/model.js';
import { drawingMatrix, fitTo, scaleBarM, toScreen, zoomed } from '../../../src/ui/stand_plan/view.js';
import { handMadeTerrain, smallStore, tables, sameTexts, textsOf } from '../core/helpers.js';

const SIZE = { width: 800, height: 600 };

/** Four stands for planes and helicopters, 100 m apart; the last two have one name. */
function terrain() {
  const made = handMadeTerrain();
  const stand = (id, name) => ({ id, name, x: 221000, y: -33000 + id * 100, plane: true, helicopter: true, sheltered: id === 1,
    lengthM: 40, widthM: 40, heightM: 12 });
  const field = made.airfields.find(one => one.id === 16);
  const stands = [stand(0, '1'), stand(1, '2'), stand(2, '7'), stand(3, '7')];
  return { ...made, airfields: made.airfields.map(one => (one === field ? { ...one, stands } : one)) };
}

const HIP = { side: 'red', country: 'USSR', type: 'Mi-8MT', count: 2, player: true, start: 'parkingCold', airbaseId: 16 };

async function flight() {
  const land = terrain(), { store, does } = await smallStore({ terrain: land });
  does('set_airbase', { airbaseId: 16, side: 'red' });
  const { groupId } = does('add_flight', { ...HIP, route: [{ pos: { x: 9000, y: 90000 } }] });
  const ctx = () => ({ state: store.state, terrain: land, tables });
  const now = () => groupById(store.state, groupId);
  const ids = () => now().units.map(unit => land.airfields.find(one => one.id === 16).stands
    .find(stand => Math.hypot(stand.x - unit.x, stand.y - unit.y) < 1).id);
  const take = stands => does('set_start', { groupId, start: 'parkingCold', airbaseId: 16, stands });
  return { land, store, groupId, ctx, now, ids, take, field: land.airfields.find(one => one.id === 16) };
}

test('a point of the game falls on its pixel, the north up, and the drawing with it', () => {
  const stands = [{ x: 1000, y: 2000 }, { x: 1400, y: 2600 }], view = fitTo(SIZE, stands);
  const [south, north] = stands.map(stand => toScreen(view, stand));
  assert.ok(north.y < south.y && north.x > south.x);
  const plan = { S: 0.04, OX: 12, OY: 80 }, [a, , , , tx, ty] = drawingMatrix(view, plan), [stand] = stands;
  const drawn = { x: plan.OX + stand.y * plan.S, y: plan.OY - stand.x * plan.S };
  assert.ok(Math.abs(a * drawn.x + tx - south.x) < 1e-6 && Math.abs(a * drawn.y + ty - south.y) < 1e-6);
  assert.ok(scaleBarM(view) * view.k >= 60);
});

test('zooming keeps the ground under the finger where it is', () => {
  const stands = [{ x: 0, y: 0 }, { x: 800, y: 900 }], view = fitTo(SIZE, stands), at = toScreen(view, stands[1]);
  const near = toScreen(zoomed(view, at, 3, stands), stands[1]);
  assert.ok(Math.hypot(near.x - at.x, near.y - at.y) < 1e-6);
});

test('one aircraft takes a stand and the others keep theirs, even with a name that two stands have', async () => {
  const { ctx, now, ids, take, field, store } = await flight(), before = textsOf(store.state);
  assert.deepEqual(field.stands.map(stand => standRef(field, stand)), ['1', '2', '#2', '#3']);
  take(['#3', '2']);
  assert.deepEqual(ids(), [3, 1]);
  take(standsToTake(ctx(), now(), 1, field.stands[2]));
  assert.deepEqual(ids(), [3, 2]);
  take(standsToTake(ctx(), now(), 1, field.stands[0]));
  assert.deepEqual(ids(), [3, 0]);
  // one step of undo for each
  [1, 2, 3].forEach(() => store.undo());
  sameTexts(textsOf(store.state), before);
});

test('the others go beside the aircraft, the closest first, and the window knows what each stand is', async () => {
  const { ctx, now, ids, take, field } = await flight();
  take(['#3', '1']);
  take(standsBeside(ctx(), now(), 0));
  assert.deepEqual(ids(), [3, 2]);
  assert.deepEqual(standsSeen(ctx(), now(), 0).map(({ stand, kind }) => [stand.id, kind]),
    [[0, 'free'], [1, 'free'], [2, 'flight'], [3, 'own']]);
  assert.equal(field.stands.length, 4);
});
