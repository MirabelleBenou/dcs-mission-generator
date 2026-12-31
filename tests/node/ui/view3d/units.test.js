import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../../src/core/views.js';
import { runOperation } from '../../../../src/core/ops/registry.js';
import { blankMission } from '../../../../src/core/blank.js';
import { Ground } from '../../../../src/ui/view3d/ground.js';
import { shapeOf, sizeOf, unitsOnTable } from '../../../../src/ui/view3d/units.js';
import { tables } from '../../core/helpers.js';

const centre = { x: -30000, y: 70000 }, near = (a, b, within = 0.02) => assert.ok(Math.abs(a - b) <= within, `${a} is not ${b}`);
const ground = new Ground({ heightOf: x => 400 + x / 100, quality: () => 'fine' });
const at = (north, east) => ({ x: centre.x + north, y: centre.y + east });
const blank = blankMission(tables, { theatre: 'Syria', date: '1984-06-01', startS: 28800 });
const run = (state, op, input) => runOperation({ state, terrain: null, tables }, op, input).state;
const flight = route => run(blank, 'add_flight', { side: 'blue', country: 'USA', type: 'F-16C_50', count: 2, player: false, start: 'air',
  pos: route[0].pos, route: route.slice(1) });
const shown = state => unitsOnTable(state, tables, centre, ground);

test('a vehicle stands on the ground, at its heading; what is off the table is not there', () => {
  let state = run(blank, 'add_group', { side: 'red', country: 'USSR', pos: at(0, 500), headingDeg: 90, units: [{ type: 'T-72B' }] });
  state = run(state, 'add_group', { side: 'red', country: 'USSR', pos: at(1600, 0), units: [{ type: 'T-72B' }] });
  const [tank, ...others] = shown(state);
  assert.equal(others.length, 0);
  near(tank.x, 500);
  near(tank.z, 0);
  near(tank.y, ground.heightAt(500, 0));
  near(tank.turn, Math.PI / 2, 1e-6);
  assert.equal(tank.flying, false);
});

test('a flight that starts in the air is seen at its altitude, over the sea or over the ground, on the way to its next point', () => {
  const state = flight([{ pos: at(0, 0) }, { pos: at(0, 9000), altM: 2000, altRef: 'MSL' }]), [{ route }] = groups(state);
  const [lead, wing] = shown(state);
  assert.ok(lead.flying && wing.flying);
  near(lead.y + ground.baseM, route[0].altM, 1);
  near(lead.turn, Math.PI / 2, 1e-3);
  const low = run(state, 'set_waypoint', { groupId: groups(state)[0].id, index: 0, altM: 60, altRef: 'AGL' });
  near(shown(low)[0].y - shown(low)[0].groundY, 60);
});

test('every type of the tables has a shape, made of real numbers', () => {
  const kinds = [['vehicle', tables.vehicles], ['static', tables.statics], ['static', tables.aircraft]];
  for (const [category, { types }] of kinds) {
    for (const type of Object.keys(types)) {
      const { vertices, heightM, radiusM } = shapeOf(tables, category, { type, kind: null });
      assert.ok(vertices.length > 0 && vertices.every(Number.isFinite), type);
      assert.ok(heightM > 0 && radiusM > 0, type);
    }
  }
});

test('a type that nobody knows has the shape of its category', () => {
  for (const category of ['vehicle', 'static', 'plane', 'helicopter', 'ship']) {
    assert.ok(shapeOf(tables, category, { type: 'from a mod', kind: null }).vertices.length > 0, category);
  }
  assert.equal(shapeOf(tables, 'static', { type: 'pad of a mod', kind: 'Heliports' }).kind, 'pad');
});

/** The least and the most of a coordinate of a model: 0 to the right, 1 up, 2 behind. */
function reach({ vertices }, axis) {
  const values = [];
  for (let i = axis; i < vertices.length; i += 10) values.push(vertices[i]);
  return [Math.min(...values), Math.max(...values)];
}

test('a model fills the box that DCS gives its type; a barrel goes past it, as in DCS', () => {
  for (const [type, [ahead, behind, right, left, up]] of Object.entries(tables.unitSizes.boxesM)) {
    const category = Object.hasOwn(tables.statics.types, type) ? 'static' : 'vehicle', model = shapeOf(tables, category, { type });
    const { shape, gunInBox } = sizeOf(tables, category, { type });
    const square = Math.abs(ahead + behind - right - left) < 0.03 * (right + left);
    const [[farLeft, farRight], [, top], [front, back]] = [0, 1, 2].map(axis => reach(model, axis));
    assert.ok(farRight <= right + 0.02 && farLeft >= -left - 0.02, `${type} is wider than its box`);
    assert.ok(back <= behind + 0.02, `${type} is longer than its box`);
    if (!gunInBox && ['tank', 'carrier', 'truck', 'howitzer', 'turret'].includes(shape)) continue;
    near(top, up);
    assert.ok(front >= -ahead - 0.02, `${type} is longer than its box`);
    if (!square) near(farRight - farLeft, right + left);
  }
});

test('a normal still points straight out of a face once the model is stretched', () => {
  for (const type of ['T-72B', 'Osa 9A33 ln', 'Ural-375', 'P14_SR']) {
    const { vertices } = shapeOf(tables, 'vehicle', { type });
    for (let i = 0; i < vertices.length; i += 30) {
      const [a, b, c] = [0, 10, 20].map(step => [0, 1, 2].map(axis => vertices[i + step + axis]));
      const n = [3, 4, 5].map(axis => vertices[i + axis]);
      const [u, v] = [b, c].map(p => p.map((value, axis) => value - a[axis]));
      const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], long = Math.hypot(...cross);
      if (long > 1e-4) near(cross.reduce((sum, value, axis) => sum + value * n[axis], 0) / long, 1, 0.001);
    }
  }
});

test('every type that a template places has a shape chosen for it', () => {
  const text = JSON.stringify(tables.templates), { types } = tables.unitSizes;
  const all = [...Object.keys(tables.vehicles.types), ...Object.keys(tables.statics.types)];
  const placed = all.filter(type => text.includes(JSON.stringify(type)));
  const men = type => tables.vehicles.types[type]?.family === 'infantry', stands = type => Object.hasOwn(tables.statics.types, type);
  assert.deepEqual(placed.filter(type => !Object.hasOwn(types, type) && !men(type) && !stands(type)), []);
});

test('on a deck that has a plan, the aircraft stand on its places: that of their number, else the next ones', () => {
  let state = run(blank, 'add_ships', { side: 'blue', country: 'USA', pos: at(0, 0), headingDeg: 90, units: [{ type: 'LHA_Tarawa' }] });
  const [{ id: ship }] = groups(state)[0].units, [{ x, y }] = groups(state)[0].units;
  state = run(state, 'add_flight', { side: 'blue', country: 'USA', type: 'UH-1H', count: 2, player: false, start: 'parkingCold',
    padId: ship });
  const plan = tables.decks.plans.find(({ types }) => types.includes('LHA_Tarawa')).helicopter;
  const flight = () => groups(state).find(({ category }) => category === 'helicopter');
  // heading east: what is ahead of the ship is east of its point, what is to starboard is south of it
  const seen = shown(state).filter(unit => unit.group.category === 'helicopter');
  assert.equal(seen.length, 2);
  flight().units.forEach(({ id, stand }, i) => {
    const [, ahead, right] = plan.find(([, , , number]) => String(number) === stand) ?? plan[i];
    const unit = seen.find(one => one.id === id);
    near(unit.x - (y - centre.y), ahead, 0.1);
    near(unit.z - (centre.x - x), right, 0.1);
  });
});
