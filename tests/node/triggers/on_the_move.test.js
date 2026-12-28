/**
 * The sentences « within … of », played second by second with a column that rolls and a flight that comes to meet it. What the sentence
 * says is worked out here from the routes; the real Lua says when the trigger went off. Both must agree.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groupById, groups, zones } from '../../../src/core/views.js';
import { startOf } from '../../../src/core/triggers/starts.js';
import { tables } from '../core/helpers.js';
import { flatland } from '../engine/flatland.js';
import { EVERYTHING, orderWith, play } from '../engine/mission_kit.js';
import { inRealLua, playing } from './helpers.js';

const noLua = inRealLua([]) === null && 'there is no Lua 5.1 here (pip install lupa)';
const SEEDS = ['S0', 'S1', 'S2', 'S3', 'S4'];
const UNTIL_S = 4000;
const KINDS = { helicopter: 'HELICOPTER', plane: 'AIRPLANE' };
const NEVER = Infinity;

const run = (state, op, input) => runOperation({ state, terrain: null, tables }, op, input);
const drawn = (seed) => play(orderWith({ genre: 'interdiction', seed, extras: EVERYTHING }), flatland).after;
const columnOf = (state) => groupById(state, state.meta.objective.group);
const flightOf = (state) => groups(state).find(({ players }) => players);

/** Where a group goes, for the small world. */
const trackOf = ({ id, side, category, units, route, lateActivation }) => ({
  group: id,
  side,
  kind: KINDS[category] ?? 'GROUND',
  late: lateActivation,
  units: units.map((unit) => ({ id: unit.id, dx: unit.x - units[0].x, dy: unit.y - units[0].y })),
  points: route.map(({ x, y, etaS }) => ({ x, y, t: etaS })),
});

/** Where the first unit of a track is, `clock` seconds after it set off. */
function placeAt({ points }, clock) {
  const next = points.findIndex(({ t }) => t >= clock);
  if (next <= 0) return next ? points.at(-1) : points[0];
  const [a, b] = [points[next - 1], points[next]],
    share = (clock - a.t) / (b.t - a.t);
  return { x: a.x + share * (b.x - a.x), y: a.y + share * (b.y - a.y) };
}

/** The first second at which an aircraft of a flight is within a distance of a place that may move. */
function firstWithin(flight, placeOf, metres, from = 0) {
  for (let s = from; s <= UNTIL_S; s++) {
    const { x, y } = placeAt(flight, s),
      place = placeOf(s);
    if (flight.units.some(({ dx, dy }) => distance({ x: x + dx, y: y + dy }, place) <= metres)) return s;
  }
  return NEVER;
}

/** Writes a sentence in a drawn mission, plays it with everybody on the way, and gives the second at which an action was done. */
function played(state, recipe, values, action, { tracks = groups(state).map(trackOf), landed = [], flags } = {}) {
  const { state: written, warnings } = run(state, 'add_trigger', { recipe, values });
  const late = new Set(groups(written).flatMap(({ id, lateActivation }) => (lateActivation ? [id] : [])));
  const events = [{ at: 0, landed }, ...(flags ? [flags] : [])];
  const world = { until: UNTIL_S, events, tracks: tracks.map((track) => ({ ...track, late: late.has(track.group) })) };
  const [log] = inRealLua([playing(written, world)]);
  const done = log.find(([, name]) => name === action);
  return { at: done?.[0] ?? NEVER, done, written, warnings };
}

const startIn = (state, recipe) => startOf({ state, tables }, recipe, { side: 'blue', language: 'fr' }).values;

test('« a player comes within … of » a column that rolls goes off when he meets it', { skip: noLua }, () => {
  for (const seed of SEEDS) {
    const state = drawn(seed),
      column = trackOf(columnOf(state)),
      values = startIn(state, 'playerNear');
    assert.deepEqual(values.around, { kind: 'group', id: column.group }, seed);
    const met = firstWithin(trackOf(flightOf(state)), (s) => placeAt(column, s), values.distanceM);
    assert.ok(met < UNTIL_S, `${seed}: the flight never comes within ${values.distanceM} m`);
    assert.equal(played(state, 'playerNear', values, 'a_activate_group').at, met, seed);
  }
});

test('an ambush that rolls wakes when a player comes near it, wherever it is by then', { skip: noLua }, () => {
  for (const seed of SEEDS) {
    const state = drawn(seed),
      escort = groups(state).find(({ meta, route }) => meta?.role === 'airDefence' && route.length > 1);
    const values = { groupId: escort.id, distanceM: 4000, side: 'blue' };
    const met = firstWithin(trackOf(flightOf(state)), (s) => placeAt(trackOf(escort), s), values.distanceM, 2);
    assert.equal(played(state, 'ambush', values, 'a_group_on').at, met, seed);
  }
});

test('a convoy that waits leaves when a player comes near the place where it stands, or at its hour', { skip: noLua }, () => {
  for (const seed of SEEDS) {
    const state = drawn(seed),
      column = trackOf(columnOf(state)),
      stands = placeAt(column, 1);
    for (const distanceM of [15000, 3000]) {
      const met = firstWithin(trackOf(flightOf(state)), () => stands, distanceM, 2);
      const { at } = played(state, 'convoyLeaves', { groupId: column.group, distanceM, afterS: 1800, side: 'blue' }, 'a_group_resume');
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
  const { at, done } = played(state, 'radioCommand', values, 'a_explosion_marker', { flags: asked });
  const [, , x, y] = done,
    place = placeAt(column, 1200);
  assert.ok(at === 1200 && distance({ x, y }, place) < 1, JSON.stringify([done, place]));
});
