/**
 * Whatever is done to the flights of a team, in any order, their hours hold together: hundreds of gestures drawn by lot, with one or two
 * hours that somebody fixed by hand, then three more draws.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list } from '../../../src/core/lua.js';
import { createStore } from '../../../src/core/store.js';
import { groupById, groups } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { draw } from '../../../src/engine/draw.js';
import { baseOperations, basesFor, endsOf } from '../../../src/ui/bases.js';
import { apply, blank, inSlot, orderWith, tables } from './mission_kit.js';
import { terrain as syria } from './theatre.js';

const byAi = (type, role, count = 2) => ({ type, count, crew: 'ai', role });
const TEAMS = [
  [{ type: 'Mi-24P', count: 4 }, byAi('Mirage-F1CE', 'cap'), byAi('F-4E-45MC', 'strike'), byAi('F-16C_50', 'sead')],
  [{ type: 'F-16C_50', count: 2 }, byAi('F-4E-45MC', 'strike'), byAi('F-15C', 'cap'), { type: 'UH-1H', count: 2 }],
  [{ type: 'A-10C', count: 2 }, { type: 'M-2000C', count: 2, role: 'cap' }, byAi('FA-18C_hornet', 'sead'), byAi('Mirage-F1CE', 'escort')],
  [byAi('AH-64D_BLK_II', 'strike'), { type: 'UH-1H', count: 4 }, byAi('F-14B', 'cap', 1), byAi('A-10C', 'strike', 4)],
  [{ type: 'Mi-24P', count: 2 }],
];
const GENRES = ['strike', 'support', 'interdiction', 'airDefence'];
const GESTURES = 40;

function diceOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const orderOf = (n, flights = TEAMS[n % 5], more = {}) => orderWith({
  seed: `H${n}`, genre: GENRES[Math.floor(n / 5) % 4], period: 'modern', sessionMin: [60, 90, 120][n % 3], ...more, players: { flights } });
function drawn(state, order) {
  const result = draw(order, { terrain: syria, state, tables, tries: {} });
  return result.summary ? apply(state, result.operations, syria) : null;
}

/** What DCS would find wrong in the hours of a flight. */
function wrongIn(state, id) {
  const { table } = indexOf(state.docs.mission.root).groups.get(id), points = list(get(table, 'route', 'points'));
  const at = (i, key) => get(points[i], key), found = [];
  if (get(table, 'start_time') !== at(0, 'ETA')) found.push(`start_time ${get(table, 'start_time')}, first point ${at(0, 'ETA')}`);
  if (at(0, 'ETA_locked') !== true || !(at(0, 'ETA') >= 0)) found.push('the hour of the start');
  points.slice(1).forEach((point, i) => {
    if (!(get(point, 'ETA') > at(i, 'ETA'))) found.push(`point ${i + 1} at ${get(point, 'ETA')}, after ${at(i, 'ETA')}`);
    if (Boolean(get(point, 'ETA_locked')) === Boolean(get(point, 'speed_locked'))) found.push(`the locks of point ${i + 1}`);
    if (get(point, 'hourSetFree') !== undefined) found.push(`a mark left at point ${i + 1}`);
  });
  return found;
}

/** One gesture by lot on a flight, with what it does to the hours that somebody fixed: `[operation, input, (his) => his now]`. */
function gestureOn(store, flight, { dice, pick }) {
  const { id: groupId, category, route } = flight, index = 1 + Math.floor(dice() * (route.length - 1)), point = route[index];
  const away = pick([1000, 5000, 15000, 40000, 90000]), angle = dice() * 2 * Math.PI;
  const to = { x: point.x + away * Math.cos(angle), y: point.y + away * Math.sin(angle) }, last = route.length - 1;
  const cruise = Math.round(category === 'helicopter' ? 150 + dice() * 120 : 450 + dice() * 450), hour = Math.round(dice() * 90) * 60;
  return pick([
    () => ['move_waypoint', { groupId, index, to }],
    () => ['move_waypoint', { groupId, index: 1, to }],
    () => ['add_waypoint', { groupId, afterIndex: index - 1, point: { pos: to } }, (his) => his.toSpliced(index, 0, null)],
    () => ['delete_waypoint', { groupId, index }, (his) => his.toSpliced(index, 1)],
    () => ['set_waypoint', { groupId, index, speedKmh: cruise }, (his) => his.with(index, null)],
    () => ['set_waypoint', { groupId, index: last, etaS: Math.max(1, Math.round(route[last].etaS - dice() * 400)) }, 'fixes'],
    () => ['set_waypoint', { groupId, index, etaS: hour }, 'fixes'],
    () => ['set_start', { groupId, start: pick(['parkingCold', 'parkingHot']) }],
    () => ['set_start', { groupId, start: route[0].type, startS: hour }],
    () => ['set_team_hour', { groupId }],
    () => {
      const end = pick(endsOf(flight)), base = pick(basesFor(store, flight, end));
      const operations = baseOperations(flight, end, base), adds = operations.some(({ op }) => op === 'add_waypoint');
      return ['apply_batch', { label: 'base', operations }, (his) => (adds ? [...his, null] : his)];
    },
  ])();
}

test('hundreds of gestures: the group starts with its route, hours grow, one lock a point, and an hour of somebody holds', () => {
  const done = { gestures: 0, accepted: 0, fixed: 0, draws: 0 };
  for (let n = 0; n < 20; n++) {
    const dice = diceOf(6007 * (n + 1)), pick = (some) => some[Math.floor(dice() * some.length)];
    const order = orderOf(n), first = drawn(blank(), order);
    if (!first) continue;
    const slots = order.players.flights.map((_, i) => `flight${i + 1}`);
    const store = createStore(first, { terrain: syria, tables }), ids = slots.flatMap((slot) => inSlot(first, slot).map(({ id }) => id));
    const his = new Map(ids.map((id) => [id, groupById(first, id).route.map(() => null)])), mostFixed = 1 + (n % 2);
    const log = [];
    const verify = (state, when) => {
      for (const id of ids) {
        const { name, route } = groupById(state, id), said = () => `H${n}, ${when}, ${name} (${id})\n${log.slice(-6).join('\n')}`;
        assert.deepEqual(wrongIn(state, id), [], said());
        his.get(id).forEach((hour, i) => {
          if (hour !== null) assert.deepEqual([route[i]?.timeLocked, route[i]?.etaS], [true, hour], `point ${i}, ${said()}`);
        });
      }
    };
    verify(first, 'drawn');
    for (let k = 0; k < GESTURES; k++) {
      const id = pick(ids), flight = groupById(store.state, id), before = store.state;
      if (flight.route.length < 2) continue;
      const [op, input, after = (same) => same] = gestureOn(store, flight, { dice, pick }), fixes = after === 'fixes';
      const fixed = his.get(id).filter((hour, i) => hour !== null && i !== input.index).length;
      if (fixes && fixed >= mostFixed) continue;
      const result = store.run(op, input, 'user');
      done.gestures++;
      log.push(`${op} ${JSON.stringify(input).slice(0, 160)} ${result.ok ? '' : result.error.code}`);
      if (!result.ok) assert.equal(store.state, before);
      else if (store.state !== before) {
        done.accepted++;
        his.set(id, fixes ? his.get(id).with(input.index, input.etaS) : after(his.get(id)));
        if (fixes) done.fixed++;
      }
      verify(store.state, `gesture ${k}`);
    }
    let { state } = store;
    for (let k = 1; k <= 3; k++) {
      const flights = order.players.flights.map((flight, i) => ({ ...flight, groupId: inSlot(state, `flight${i + 1}`)[0]?.id }));
      state = drawn(state, orderOf(n, flights, { seed: `H${n}-${k}` }));
      if (!state) break;
      done.draws++;
      verify(state, `draw ${k}`);
    }
  }
  assert.ok(done.gestures > 500 && done.accepted > 300 && done.fixed > 25 && done.draws > 30, JSON.stringify(done));
});
