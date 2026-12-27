import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, keys, list } from '../../../src/core/lua.js';
import { indexOf } from '../../../src/core/walk.js';
import { WORKS } from './cases.js';
import { handMadeTerrain, smallStore } from './helpers.js';

const AIR = {
  group: 'groupId name task tasks start_time communication radioSet frequency modulation hidden uncontrolled x y route units',
  point: 'alt alt_type type action ETA ETA_locked speed speed_locked formation_template x y task',
  unit: 'unitId name type skill x y alt alt_type speed heading psi onboard_num callsign payload',
};
/** The fields that were on every group, point and unit of more than a thousand groups saved by the DCS editor, by category. */
const ALWAYS = {
  plane: AIR,
  helicopter: AIR,
  vehicle: {
    group: 'groupId name tasks start_time visible hidden x y route units',
    point: AIR.point,
    unit: 'unitId name type x y heading playerCanDrive coldAtStart',
  },
  static: {
    group: 'groupId name heading dead x y route units',
    point: 'alt type action name speed formation_template x y',
    unit: 'unitId name type category x y heading',
  },
};

test('a new group has every field that DCS writes on all the groups of its kind', async () => {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() });
  const viper = {
    side: 'blue',
    country: 'USA',
    type: 'F-16C_50',
    count: 2,
    player: true,
    start: 'parkingCold',
    airbaseId: 16,
    route: [{ pos: { x: 0, y: 0 } }],
  };
  const ids = [...['add_group', 'add_static', 'add_flight'].map((op) => does(op, WORKS[op]).groupId), does('add_flight', viper).groupId];
  const { groups } = indexOf(store.state.docs.mission.root),
    seen = new Set();
  for (const { category, table } of ids.map((id) => groups.get(id))) {
    seen.add(category);
    const has = (node, part) =>
      assert.deepEqual(
        ALWAYS[category][part].split(' ').filter((key) => get(node, key) === undefined),
        [],
        `${category}, ${part}`,
      );
    has(table, 'group');
    list(get(table, 'units')).forEach((unit) => has(unit, 'unit'));
    list(get(table, 'route', 'points')).forEach((point) => has(point, 'point'));
    if (category === 'vehicle') assert.deepEqual(keys(get(table, 'route', 'spans')), []);
  }
  assert.deepEqual([...seen].sort(), Object.keys(ALWAYS).sort());
});
