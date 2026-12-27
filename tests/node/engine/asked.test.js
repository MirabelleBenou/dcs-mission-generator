/** What the user asks: what is refused, by which name, and what he is told when he gets something else. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { rangeOf } from '../../../src/engine/budget.js';
import { airfieldAt, flatland, grassland } from './flatland.js';
import { apply, blank, inSlot, orderWith, play, tables, withRole } from './mission_kit.js';

const HINDS = { flights: [{ type: 'Mi-24P', count: 4 }] };
const PHANTOMS = { flights: [{ type: 'F-4E-45MC', count: 4 }] };
const drawn = (order, { terrain = flatland, state = blank() } = {}) => draw(order, { terrain, state, tables });
const first = (result) => result.refused[0];
const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('without a flight that hunts radars, a site of missiles is of short range; in an easy mission, never more than an SA-8', () => {
  const reach = (changes) => rangeOf(groups(play(orderWith(changes), flatland).after).filter((g) => g.meta.slot === 'objective')
    .flatMap((g) => g.units), tables);
  for (let i = 0; i < 12; i++) {
    const [side, period] = [i % 2 ? 'blue' : 'red', i % 4 < 2 ? 'coldWar' : 'modern'];
    const asked = { seed: `S${i}`, side, period, objective: { kind: 'samSite' } };
    assert.ok(reach({ ...asked, difficulty: 'hard', players: HINDS }) <= 13000);
    assert.ok(reach({ ...asked, difficulty: 'easy', players: PHANTOMS }) <= 10500);
  }
  const asked = { difficulty: 'normal', players: { flights: [...PHANTOMS.flights, ...PHANTOMS.flights] } };
  assert.ok(reach({ ...asked, objective: { kind: 'samSite' } }) > 13000, 'with one, a battery of medium range comes first');
});

test('a battery of medium range comes for helicopters when it is asked for, and the reason says so', () => {
  const order = orderWith({ difficulty: 'easy', players: HINDS, objective: { kind: 'samSite', sam: 'medium' } });
  const { result, after } = play(order, flatland);
  assert.match(inSlot(after, 'objective')[0].meta.template, /sa3|sa6/);
  assert.equal(result.summary.objective.why[0].code, 'MEDIUM_RANGE_ASKED');
  assert.deepEqual(first(drawn(orderWith({ objective: { kind: 'samSite', sam: 'long' } }))).params, { field: 'objective.sam' });
});

const runwayOf = ({ id, runways: [{ x, y, headingDeg, lengthM, widthM }] }) => (
  { op: 'add_target', input: { kind: 'runway', pos: { x, y }, headingDeg, lengthM, widthM, airfieldId: id } });

test('nobody strikes his own runway: neither one of his side, nor the one that a flight of the order leaves from', () => {
  const vale = flatland.airfields.find((a) => a.name === 'Vale');
  const aimed = apply(blank(), [runwayOf(vale)], flatland);
  const from = { flights: [{ type: 'Mi-24P', count: 4, airfieldId: vale.id }] };
  const refusal = { role: 'objective', code: 'TARGET_FRIENDLY', params: { airfieldId: vale.id } };
  assert.deepEqual(first(drawn(orderWith({ objective: { targetId: 1 }, players: from }), { state: aimed })), refusal);
  const ours = apply(aimed, [{ op: 'set_airbase', input: { airbaseId: vale.id, side: 'blue' } }], flatland);
  assert.deepEqual(first(drawn(orderWith({ objective: { targetId: 1 } }), { state: ours })), refusal);
  assert.ok(play(orderWith({ objective: { targetId: 1 } }), flatland, aimed).result.summary, 'a neutral one is a target');
});

test('what flies is no target for a strike; a neutral group is one, with a word', () => {
  const migs = { side: 'red', country: 'CJTF Red', type: 'MiG-21Bis', count: 2, player: false, start: 'air', pos: { x: 0, y: 40000 },
    route: [{ pos: { x: 20000, y: 60000 } }] };
  const { vehicles, countries } = tables.countries;
  const type = vehicles[countries.Switzerland.vehicles[0]];
  const trucks = { side: 'neutrals', country: 'Switzerland', units: [{ type }], pos: { x: 2000, y: 47000 } };
  const state = apply(blank(), [{ op: 'add_flight', input: migs }, { op: 'add_group', input: trucks }], flatland);
  const [flying, neutral] = [groups(state).find((g) => g.side === 'red'), groups(state).find((g) => g.side === 'neutrals')];
  assert.deepEqual(first(drawn(orderWith({ objective: { groupId: flying.id } }), { state })),
    { role: 'objective', code: 'OBJECTIVE_FLIES', params: { groupId: flying.id } });
  const { result } = play(orderWith({ objective: { groupId: neutral.id } }), flatland, state);
  assert.ok(result.refused.some((r) => r.code === 'OBJECTIVE_NEUTRAL'));
});

test('a number of players or a day that cannot be is refused by its name', () => {
  const field = (changes) => first(drawn({ ...orderWith(), ...changes })).params.field;
  [-5, 0, 2.5, 1000].forEach((expected) => assert.equal(field({ players: { flights: [], expected } }), 'players.expected'));
  ['2024-02-30', '1985-13-01', '1985-00-10', 'yesterday'].forEach((date) => assert.equal(field({ date }), 'date'));
  assert.ok(drawn(orderWith({ date: '1984-02-29' })).summary, 'a leap day is a day');
});

test('when nothing of the sort was in service, that is what is said; and a date out of the period is told', () => {
  const early = drawn(orderWith({ date: '1950-06-15', objective: { kind: 'depot' } }));
  assert.deepEqual(early.refused, [{ role: 'objective', code: 'NOT_IN_SERVICE', params: { year: 1950 } }]);
  const bare = drawn(orderWith({ date: '1955-06-15', objective: { kind: 'factory' } }));
  assert.ok(bare.refused.some((r) => r.role === 'airDefence' && r.code === 'NOT_IN_SERVICE'));
  const late = drawn(orderWith({ date: '2030-06-15', objective: { kind: 'depot' } }));
  assert.deepEqual(first(late), { role: 'order', code: 'DATE_OUT_OF_PERIOD', params: { year: 2030 } });
  assert.deepEqual(drawn(orderWith({ objective: { kind: 'depot' } })).refused, []);
});

test('near a place, the bridge is the nearest one, measured or not; what is further than 2 km is told', () => {
  const unmeasured = flatland.bridges.find((b) => !b.measured && Math.abs(b.y) < 60000);
  const order = (near, kind = 'bridge') => orderWith({ objective: { kind, near }, sessionMin: 240 });
  const close = drawn(order({ x: unmeasured.x + 800, y: unmeasured.y }));
  assert.ok(metres(close.summary.objective, unmeasured) < 1 && !close.refused.some((r) => r.code === 'FAR_FROM_ASKED'));
  const far = drawn(order({ x: unmeasured.x + 6000, y: unmeasured.y }));
  assert.deepEqual(far.refused.find((r) => r.code === 'FAR_FROM_ASKED').params, { distanceM: 6000 });
});

test('the runway that is announced, defended, flown over and struck is one and the same: the longest', () => {
  const short = { name: '01-19', headingDeg: 10, lengthM: 1500, widthM: 45 };
  const twoRunways = (a) => ({ ...a, runways: [{ ...short, x: a.x - 900, y: a.y }, ...a.runways.map((r) => ({ ...r, x: a.x + 400 }))] });
  const terrain = { ...flatland, airfields: flatland.airfields.map(twoRunways) };
  const { result, after } = play(orderWith({ objective: { kind: 'runway' } }), terrain);
  const [target] = after.meta.targets;
  const said = result.summary.objective.why.find((w) => w.code === 'RUNWAY_TARGET').params;
  assert.deepEqual([said.runway, said.lengthM, target.lengthM], ['09-27', 2600, 2600]);
  assert.ok(metres(target, result.summary.objective) < 1);
  assert.ok(metres(inSlot(after, 'flight1')[0].route.find((p) => p.name === 'OBJ'), target) < 1);

  const aimed = apply(blank(), [runwayOf(terrain.airfields[6])], terrain); // the short one, chosen by the user
  const { summary } = play(orderWith({ objective: { targetId: 1 } }), terrain, aimed).result;
  assert.equal(summary.objective.why.find((w) => w.code === 'RUNWAY_TARGET').params.runway, '01-19');
});

test('a place is a town or an airfield, not a barracks; past 10 km, it says where to look', () => {
  const towns = [{ name: 'SAA 312th Brigade', x: 20500, y: 5000 }, { name: 'Hama', x: 20000, y: 9000 }];
  const airfields = [airfieldAt(1, 'Vale', -60000, -65000), airfieldAt(2, 'Mid', 46000, 60000)];
  const terrain = { ...flatland, towns, airfields };
  const said = (near) => {
    const { summary } = drawn(orderWith({ sessionMin: 240, objective: { kind: 'bridge', near } }), { terrain });
    return summary.objective.why.find((w) => /PLACE/.test(w.code));
  };
  assert.deepEqual([said({ x: 35000, y: 10000 }).code, said({ x: 35000, y: 10000 }).params.place], ['FAR_FROM_PLACE', 'Hama']);
  assert.deepEqual([said({ x: 35000, y: 60000 }).code, said({ x: 35000, y: 60000 }).params.place], ['FAR_FROM_PLACE', 'Mid']);
  const near = said({ x: 35000, y: 60000 }).params;
  assert.deepEqual([near.distanceM, near.headingDeg], [11000, 180]);
});

test('in the sixties, the West has its Bofors: an easy or normal mission is not left without a gun', () => {
  for (const [date, difficulty] of [['1962-06-15', 'easy'], ['1965-06-15', 'normal'], ['1968-06-15', 'hard']]) {
    const { after } = play(orderWith({ side: 'red', date, difficulty, players: PHANTOMS, objective: { kind: 'commandPost' } }), flatland);
    const guns = withRole(after, 'airDefence').flatMap((g) => g.units).filter((u) => u.type === 'bofors40');
    assert.ok(guns.length >= 3, `${date}: ${guns.length}`);
  }
});

test('an airfield of the West gives its Hawk radar back when it goes out of service', () => {
  const radarIn = (date, period) => {
    const order = orderWith({ side: 'red', date, period, difficulty: 'hard', objective: { kind: 'runway' },
      players: { flights: [], expected: 24, kind: 'plane' } });
    return inSlot(play(order, grassland).after, 'objective').flatMap((g) => g.units).map((u) => u.type).filter((t) => /FPS|Hawk/.test(t));
  };
  assert.deepEqual(radarIn('1975-06-15', 'coldWar'), ['Hawk sr']);
  assert.deepEqual(radarIn('2007-06-15', 'modern'), ['FPS-117']);
});
