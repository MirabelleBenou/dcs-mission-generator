import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { clock, groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { OBJECTIVE_KINDS } from '../../../src/engine/kinds.js';
import { LEVELS } from '../../../src/engine/templates.js';
import { REASONS, REFUSALS, UNSPENT } from '../../../src/engine/why.js';
import { SPARE, airfieldAt, flatland, numberOf } from './flatland.js';
import { EVERYTHING, blank, contents, orderWith, play, tables, withRole } from './mission_kit.js';

const VALE = numberOf('Vale');
/** The mission as if somebody had been through every group: a draw then leaves them all. */
const touchedAll = (state) => {
  const all = Object.entries(state.meta.groups).map(([id, meta]) => [id, { ...meta, touched: true }]);
  return { ...state, meta: { ...state.meta, groups: Object.fromEntries(all) } };
};
const codes = (result) => result.refused.map((r) => r.code);

test('each of the thirteen objectives makes a mission that keeps the rules, for both sides and both periods', () => {
  for (const kind of OBJECTIVE_KINDS) {
    for (const side of ['blue', 'red']) {
      for (const period of ['coldWar', 'modern']) {
        const players = { flights: [{ type: 'F-4E-45MC', count: 4 }] };
        const { result, after } = play(orderWith({ side, period, objective: { kind }, extras: EVERYTHING, players }), flatland);
        assert.equal(result.summary.kind, kind);
        assert.ok(withRole(after, 'objective').length || after.meta.targets.length, `${kind}: nothing to strike`);
        assert.ok(after.meta.objective, `${kind}: no objective declared`);
      }
    }
  }
});

test('same order, same seed, same mission: same batch, to the byte', () => {
  const once = (seed) => JSON.stringify(draw(orderWith({ seed, extras: EVERYTHING }), { terrain: flatland, state: blank(), tables }));
  assert.equal(once('A'), once('A'));
  assert.notEqual(once('A'), once('B'));
});

test('drawing one group again leaves every other where it is', () => {
  const players = { flights: [{ type: 'F-4E-45MC', count: 4 }] };
  const order = orderWith({ difficulty: 'hard', players, extras: EVERYTHING, objective: { kind: 'depot' } });
  const { result } = play(order, flatland);
  const { slots } = result.summary;
  assert.ok(Object.keys(slots).length >= 7, Object.keys(slots).join());
  const written = (batch) => batch.operations.filter((o) => o.op !== 'set_generator').map((o) => JSON.stringify(o));
  for (const slot of Object.keys(slots)) {
    const again = play(order, flatland, blank(), { [slot]: 1 }).result;
    const changed = written(again).flatMap((text, i) => (text === written(result)[i] ? [] : [i]));
    const flights = changed.filter((i) => again.operations[i].input.player);
    assert.deepEqual(changed.filter((i) => !flights.includes(i)), [slots[slot]], slot);
  }
});

test('the batch goes through the .miz and back', async () => {
  const { after } = play(orderWith({ extras: EVERYTHING, objective: { kind: 'farp' } }), flatland);
  const read = await openMiz(await saveMiz(after));
  assert.deepEqual(contents(read), contents(after));
  assert.deepEqual(read.meta.objective, after.meta.objective);
});

test('the mission takes the date and the hour of the order, since they choose the equipment', () => {
  const { after } = play(orderWith({ period: 'modern', date: '1999-02-03', startS: 36000 }), flatland);
  assert.deepEqual(clock(after), { date: '1999-02-03', startS: 36000 });
  const { result } = play({ ...orderWith({ period: 'coldWar' }), date: undefined, startS: undefined }, flatland);
  assert.ok(!result.operations.some((o) => o.op === 'set_date_time'), 'a mission of the period keeps its own date');
});

test('every reason and every refusal is one the screen knows, with its values', () => {
  const known = ({ code, params }) => {
    assert.deepEqual(Object.keys(params), REASONS[code], code);
    Object.values(params).forEach((v) => assert.ok(v !== undefined && v !== null && !Number.isNaN(v), code));
  };
  for (let i = 0; i < 40; i++) {
    const { after, result } = play(orderWith({ seed: `R${i}`, difficulty: LEVELS[i % 3], extras: EVERYTHING }), flatland);
    result.refused.forEach((r) => assert.ok(REFUSALS.includes(r.code), r.code));
    groups(after).flatMap((g) => g.meta.why).forEach(known);
    result.summary.objective.why.forEach(known);
    assert.ok(UNSPENT.includes(result.summary.unspent.code));
  }
});

test('the harder the order, the more the enemy spends, and never more than the budget', () => {
  const spent = LEVELS.map((difficulty) => {
    const { summary } = play(orderWith({ difficulty, objective: { kind: 'depot' } }), flatland).result;
    assert.ok(summary.threatPoints <= summary.budget);
    return summary.threatPoints;
  });
  assert.ok(spent[0] < spent[1] && spent[1] < spent[2], `${spent}`);
});

test('without a flight, the expected players set the budget and no flight is placed', () => {
  const { result, after } = play(orderWith({ players: { flights: [], expected: 8, kind: 'helicopter' } }), flatland);
  assert.equal(result.summary.budget, 24);
  assert.equal(groups(after).filter((g) => g.players).length, 0);
});

test('near a place, the objective is near it; for a base, the flight starts there', () => {
  const near = { x: -30000, y: 40000 };
  const { result } = play(orderWith({ objective: { kind: 'depot', near } }), flatland);
  assert.ok(Math.hypot(result.summary.objective.x - near.x, result.summary.objective.y - near.y) <= 20000);
  const [flight] = play(orderWith({ players: { flights: [{ type: 'Mi-24P', count: 2, airfieldId: VALE }] } }), flatland).result.operations
    .filter((o) => o.op === 'add_flight');
  assert.equal(flight.input.airbaseId, VALE);
});

test('a flight that finds no room on its base goes to the next one, and the mission says so', () => {
  const crowded = { ...flatland, airfields: flatland.airfields.map((a) => (a.id === VALE ? { ...a, stands: a.stands.slice(0, 2) } : a)) };
  const flights = [{ type: 'Mi-24P', count: 4, airfieldId: VALE }];
  const near = { ...crowded, airfields: [...crowded.airfields, airfieldAt(SPARE, 'Next', -80000, -85000)] };
  const { result } = play(orderWith({ players: { flights } }), near);
  const { input } = result.operations.find((o) => o.op === 'add_flight');
  assert.equal(input.airbaseId, SPARE);
  assert.ok(input.meta.why.some((w) => w.code === 'OTHER_BASE'));
  assert.ok(codes(play(orderWith({ players: { flights } }), crowded).result).includes('NO_STAND'), 'and is not placed when there is none');
});

test('a flight that nobody can fly, or whose base is not there or not ours, is refused by name', () => {
  const enemy = play(orderWith({ side: 'red', players: { flights: [{ type: 'Su-25', count: 2, airfieldId: VALE }] } }), flatland).after;
  const hinds = (airfieldId) => ({ type: 'Mi-24P', count: 2, airfieldId });
  const flights = [{ type: 'Su-24M', count: 2 }, hinds(777), hinds(VALE)];
  const { result } = play(orderWith({ players: { flights } }), flatland, touchedAll(enemy));
  assert.deepEqual(codes(result).slice(0, 3), ['NOT_FLYABLE', 'NOT_FOUND', 'ENEMY_BASE']);
});

test('nothing is forced: what has no place is not placed, and the refusal says why', () => {
  const drawn = (order, terrain) => draw(order, { terrain, state: blank(), tables });
  assert.deepEqual(codes(drawn(orderWith(), null)), ['NO_TERRAIN']);
  // woods as far as the map goes: a line of another country than this one is only known by what is outside
  const wooded = { ...flatland, ground: (p) => (flatland.ground(p) === 'outside' ? 'outside' : 'forest') };
  assert.deepEqual(codes(drawn(orderWith({ objective: { kind: 'depot' } }), wooded)), ['NO_PLACE']);
  assert.deepEqual(codes(drawn(orderWith({ objective: { kind: 'bridge' } }), { ...flatland, bridges: [] })), ['NO_BRIDGE']);
  assert.deepEqual(codes(drawn(orderWith(), { ...flatland, airfields: [] })), ['NO_BASE']);
  const alone = { flights: [{ type: 'UH-1H', count: 1 }] };
  const dear = orderWith({ difficulty: 'easy', objective: { kind: 'samSite' }, players: alone });
  assert.deepEqual(codes(drawn(dear, flatland)), ['BUDGET_SPENT']);
  const roadless = { ...flatland, roads: { ...flatland.roads, path: () => null } };
  const { result } = play(orderWith({ extras: { patrols: true } }), roadless);
  assert.deepEqual(codes(result), ['NO_ROAD', 'NO_ROAD']);
});

test('an order that makes no sense is refused by the name of its field', () => {
  const problem = (changes) => draw({ ...orderWith(), ...changes }, { terrain: flatland, state: blank(), tables }).refused[0];
  assert.deepEqual(problem({ side: 'green' }), { role: 'order', code: 'BAD_ORDER', params: { field: 'side' } });
  assert.deepEqual(problem({ objective: { kind: 'castle' } }).params, { field: 'objective.kind' });
  assert.deepEqual(problem({ players: { flights: [{ type: 'Mi-24P', count: 9 }] } }).params, { field: 'players.flights' });
  assert.equal(problem({ genre: 'closeSupport' }).code, 'GENRE_NOT_YET');
});
