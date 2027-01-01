/** Every plane that the generator places has a runway long enough for it; where the user puts one himself it stays, and a check says so. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { longestRunwayM, runwayNeedM } from '../../../src/core/runways.js';
import { standsFor } from '../../../src/core/stands.js';
import { groups } from '../../../src/core/views.js';
import { GENRES } from '../../../src/engine/genres.js';
import { EVERYTHING, blank, orderWith, play, tables } from './mission_kit.js';
import { terrain as map, withAirfields } from './theatre.js';

/** Where the test asks for a mission, so that a short runway is the nearest one. */
const besideIt = ({ x, y }) => ({ x: Math.round(x) + 9000, y: Math.round(y) + 45000 });
/** That of the Persian Gulf is alone on its island, with no land within 50 km: nothing can be asked beside it. */
const isShort = (a) => a.runways.length && longestRunwayM(a) < 1200 && !['water', 'outside'].includes(map.ground(besideIt(a)));
/** Where no runway is short, one in three is: 1,000 m. */
const hasShort = map.airfields.some(isShort);
const cut = (a) => ({ ...a, runways: a.runways.map((r) => ({ ...r, lengthM: Math.min(r.lengthM, 1000) })) });
const terrain = hasShort ? map : withAirfields((a, i) => (i % 3 ? a : cut(a)));

const needOf = (type) => runwayNeedM({ type, category: 'plane' }, tables);
const lengthOf = (id) => longestRunwayM(terrain.airfields.find((a) => a.id === id));
const planesOf = (state) => groups(state).filter((g) => g.category === 'plane' && g.route[0].airbaseId !== null);
const shortOf = (state) => check(state, { terrain, tables }).find(({ code }) => code === 'RUNWAY_SHORT');

test('a jet needs 1,500 m, some less, the heavy ones more, and a helicopter nothing', () => {
  const needs = { 'F-5E-3': 1500, 'F-4E-45MC': 1500, 'A-10C_2': 1200, 'Su-25': 1200, AV8BNA: 450, 'P-51D': 600, 'Yak-52': 600,
    'L-39ZA': 1000, 'C-101EB': 1000, 'MB-339A': 1000, Hawk: 1000, 'C-130': 1000,
    'KC-135': 2200, 'Tu-95MS': 2200, 'E-3A': 2200, 'of no table': 1500 };
  assert.deepEqual(Object.fromEntries(Object.keys(needs).map((type) => [type, needOf(type)])), needs);
  assert.equal(runwayNeedM({ type: 'Mi-24P', category: 'helicopter' }, tables), 0);
  const { types } = tables.aircraft;
  assert.deepEqual(Object.keys(tables.threatWeights.runwayM.types).filter((type) => !types[type] || types[type].helicopter), []);
});

test('no plane of a draw leaves from a runway too short for it, players and AI, wherever the mission is', () => {
  const ai = (type, role) => ({ type, count: 2, crew: 'ai', role });
  const crews = [[{ type: 'F-5E-3', count: 2 }], [{ type: 'Su-25', count: 2 }, ai('F-4E-45MC', 'cap')],
    [{ type: 'Mi-24P', count: 4 }, ai('F-5E-3', 'cap'), ai('F-4E-45MC', 'sead')]];
  // beside the shortest runways, where the nearest base is one of them
  const small = terrain.airfields.filter(isShort);
  let seen = 0;
  for (const genre of Object.keys(GENRES)) for (let i = 0; i < 9; i++) {
    const objective = i % 3 ? { near: besideIt(small[i * 5 % small.length]) } : {};
    const order = orderWith({ genre, seed: `runway${i}`, side: i % 2 ? 'red' : 'blue', players: { flights: crews[i % 3] }, objective,
      extras: EVERYTHING });
    const { after, result } = play(order, terrain);
    if (!result.summary) continue;
    planesOf(after).forEach((g) => g.route.filter((p) => p.airbaseId !== null).forEach(({ airbaseId }) => {
      seen++;
      assert.ok(lengthOf(airbaseId) >= needOf(g.units[0].type), `${genre} ${i}: ${g.units[0].type} on ${lengthOf(airbaseId)} m`);
    }));
    assert.equal(shortOf(after).state, 'good', `${genre} ${i}`);
  }
  assert.ok(seen > 40, `${seen} places looked at`);
});

test('a base that the user chose stays, whatever its runway, and the check says how long it is', () => {
  const stands = (a) => standsFor({ state: blank(), terrain, tables }, a.id, 'plane', 'F-4E-45MC').length;
  const base = terrain.airfields.find((a) => a.runways.length && longestRunwayM(a) < 1450 && stands(a) >= 2);
  const { after, result } = play(orderWith({ seed: 'short', sessionMin: 180,
    players: { flights: [{ type: 'F-4E-45MC', count: 2, airfieldId: base.id }] } }), terrain);
  assert.equal(result.summary.base.airfieldId, base.id);
  const { state, severity, params: { found } } = shortOf(after);
  assert.deepEqual([state, severity, found], ['toSee', 'warning', [{ base: base.name, lengthM: Math.round(longestRunwayM(base)),
    type: 'F-4E-45MC' }]]);
});

test('a plane on an airfield of which no runway is known is said so, by the check, and a helicopter is not', () => {
  const none = withAirfields((a) => ({ ...a, runways: [] }));
  const stands = (a, category, type) => standsFor({ state: blank(), terrain: map, tables }, a.id, category, type).length;
  const base = map.airfields.find((a) => a.runways.length && stands(a, 'plane', 'F-4E-45MC') >= 2
    && stands(a, 'helicopter', 'Mi-24P') >= 2);
  const flights = [{ type: 'F-4E-45MC', count: 2, airfieldId: base.id }, { type: 'Mi-24P', count: 2, airfieldId: base.id }];
  const { after } = play(orderWith({ seed: 'unknown', sessionMin: 180, players: { flights } }), map);
  const { state, params: { found } } = check(after, { terrain: none, tables }).find(({ code }) => code === 'RUNWAY_SHORT');
  assert.deepEqual([state, found], ['toSee', [{ base: base.name, type: 'F-4E-45MC', why: 'unknown' }]]);
});
