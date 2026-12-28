/**
 * The sentences « within … of », played second by second with a column that rolls and a flight that comes to meet it. What the sentence
 * says is worked out here from the routes; the real Lua says when the trigger went off. Both must agree.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { groupById, groups, zones } from '../../../src/core/views.js';
import { startOf } from '../../../src/core/triggers/starts.js';
import { tables } from '../core/helpers.js';
import { flatland } from '../engine/flatland.js';
import { EVERYTHING, orderWith, play } from '../engine/mission_kit.js';
import { inRealLua } from './helpers.js';
import { NEVER, firstWithin, placeAt, played, run, trackOf } from './moving.js';

const noLua = inRealLua([]) === null && 'there is no Lua 5.1 here (pip install lupa)';
const SEEDS = ['S0', 'S1', 'S2', 'S3', 'S4'];
const UNTIL_S = 4000;

const drawn = (seed) => play(orderWith({ genre: 'interdiction', seed, extras: EVERYTHING }), flatland).after;
const columnOf = (state) => groupById(state, state.meta.objective.group);
const flightOf = (state) => groups(state).find(({ players }) => players);
const startIn = (state, recipe) => startOf({ state, tables }, recipe, { side: 'blue', language: 'fr' }).values;

test('« a player comes within … of » a column that rolls goes off when he meets it', { skip: noLua }, () => {
  for (const seed of SEEDS) {
    const state = drawn(seed),
      column = trackOf(columnOf(state)),
      values = startIn(state, 'playerNear');
    assert.deepEqual(values.around, { kind: 'group', id: column.group }, seed);
    const met = firstWithin(trackOf(flightOf(state)), (s) => placeAt(column, s), values.distanceM, { until: UNTIL_S });
    assert.ok(met < UNTIL_S, `${seed}: the flight never comes within ${values.distanceM} m`);
    assert.equal(played(state, 'playerNear', values, 'a_activate_group', { until: UNTIL_S }).at, met, seed);
  }
});

test('an ambush that rolls wakes when a player comes near it, wherever it is by then', { skip: noLua }, () => {
  for (const seed of SEEDS) {
    const state = drawn(seed),
      escort = groups(state).find(({ meta, route }) => meta?.role === 'airDefence' && route.length > 1);
    const values = { groupId: escort.id, distanceM: 4000, side: 'blue' };
    const met = firstWithin(trackOf(flightOf(state)), (s) => placeAt(trackOf(escort), s), values.distanceM, { from: 2, until: UNTIL_S });
    assert.equal(played(state, 'ambush', values, 'a_group_on', { until: UNTIL_S }).at, met, seed);
  }
});

test('a convoy that waits leaves when a player comes near the place where it stands, or at its hour', { skip: noLua }, () => {
  for (const seed of SEEDS) {
    const state = drawn(seed),
      column = trackOf(columnOf(state)),
      stands = placeAt(column, 1);
    for (const distanceM of [15000, 3000]) {
      const met = firstWithin(trackOf(flightOf(state)), () => stands, distanceM, { from: 2, until: UNTIL_S });
      const { at } = played(state, 'convoyLeaves', { groupId: column.group, distanceM, afterS: 1800, side: 'blue' }, 'a_group_resume', {
        until: UNTIL_S,
      });
      assert.ok(Math.abs(at - Math.min(met, 1801)) <= 1, `${seed}, ${distanceM} m: ${at}, not ${met}`);
    }
  }
});

test('« lands within … of » a column that rolls is about where the column is when the flight lands', { skip: noLua }, () => {
  const state = drawn('S0'),
    column = trackOf(columnOf(state)),
    flight = trackOf(flightOf(state)),
    HOUR_S = 1500;
  const values = { flightId: flight.group, around: { kind: 'group', id: column.group }, distanceM: 300, text: 'Aboard.', side: 'blue' };
  const landsAt = ({ x, y }) => ({
    until: UNTIL_S,
    tracks: [column, { ...flight, points: [flight.points[0], { x, y: y + 100, t: HOUR_S }] }],
    landed: flight.units.map(({ id }) => id),
  });
  const said = (place) => played(state, 'flightLanded', values, 'a_out_text_delay_s', landsAt(place)).at;
  assert.ok(Math.abs(said(placeAt(column, HOUR_S)) - HOUR_S) < 60);
  assert.equal(said(placeAt(column, 0)), NEVER);
});

test('the smoke that one asks for falls where the group is by then', { skip: noLua }, () => {
  const state = drawn('S0'),
    column = trackOf(columnOf(state));
  const values = { menuText: 'Smoke', at: { kind: 'group', id: column.group }, colour: 'red', side: 'blue' };
  const asked = { at: 1200, flags: { MG_1: 1 } };
  const { at, done } = played(state, 'radioCommand', values, 'a_explosion_marker', { until: UNTIL_S, flags: asked });
  const [, , x, y] = done,
    place = placeAt(column, 1200);
  assert.ok(at === 1200 && distance({ x, y }, place) < 1, JSON.stringify([done, place]));
});
