/** What a training keeps of its mission: who flies, from where, with what, on which day; and what it says of itself. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { briefing, clock, groups, rawGroup, weather, zones } from '../../../src/core/views.js';
import { trainingFrom } from '../../../src/engine/training.js';
import { withDcsTexts } from '../../../src/export/in_dcs.js';
import { EVERYTHING, apply, blank, inSlot, named, orderWith, play, tables } from './mission_kit.js';
import { flatland } from './flatland.js';
import { syria } from './syria.js';

const HINDS = { type: 'Mi-24P', count: 4 };
const FOUR = [HINDS, { type: 'Mirage-F1CE', count: 2, role: 'cap', crew: 'ai' }, { type: 'F-4E-45MC', count: 2, role: 'strike' },
  { type: 'F-16C_50', count: 2, role: 'sead' }];
const FAR = { x: 41234, y: 398765 };
const context = { terrain: syria, tables };
const real = (changes = {}, before) => play(orderWith({ period: 'modern', sessionMin: 90, seed: 'REAL-3', lang: 'fr', extras: EVERYTHING,
  ...changes, players: { flights: FOUR, ...changes.players } }), syria, before).after;
const train = (state, wanted = {}) => {
  const made = trainingFrom(state, { ...context, seed: 'OTHER-1', ...wanted });
  assert.ok(made.state, JSON.stringify(made.problem));
  return made;
};
const flights = (state) => groups(state).filter((g) => g.meta?.role === 'flight' || g.players);
const teamOf = (state) => state.meta.generator.summary.package;
const objectiveOf = (state) => state.meta.generator.summary.objective;
const roundedOf = ({ x, y }) => ({ x: Math.round(x), y: Math.round(y) });
const away = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** What the crew finds when it climbs in. The mission has every aircraft look to its first point: that is no longer the same. */
const IN_IT = ['unitId', 'name', 'type', 'x', 'y', 'payload', 'callsign', 'onboard_num', 'livery_id', 'parking', 'Radio'];
const cockpits = (state) => flights(state).map((g) => ({ name: g.name, players: g.players, frequencyMhz: g.frequencyMhz,
  base: g.route[0].airbaseId, units: Object.values(rawGroup(state, g.id).units).map((unit) => IN_IT.map((key) => [key, unit[key]])) }));

test('the same crews in the same aircraft on the same stands, on the same day under the same sky', () => {
  const before = apply(blank(), [{ op: 'set_date_time', input: { date: '2008-03-04', startS: 20000 } },
    { op: 'set_weather', input: { temperatureC: 3, qnhHpa: 1002, winds: [{ altM: 0, fromDeg: 210, speedKmh: 20 }] } }], syria);
  const mission = real({ date: '2008-03-04', startS: 20000 }, before);
  const hinds = inSlot(mission, 'flight1')[0];
  const own = apply(mission, [{ op: 'set_group', input: { groupId: hinds.id, name: 'Taureau 1' } },
    { op: 'set_payload', input: { groupId: hinds.id, fuelShare: 0.6 } }], syria);
  for (const around of ['same', 'twin']) {
    const { state } = train(own, { around });
    assert.deepEqual(cockpits(state), cockpits(own), around);
    assert.deepEqual([clock(state), weather(state)], [clock(own), weather(own)]);
  }
});

test('a team keeps its parts, its hours among them and its common frequency', () => {
  const mission = real(), { state } = train(mission);
  const [was, is] = [mission, state].map(teamOf);
  const partOf = ({ name, role, crew, count }) => ({ name, role, crew, count });
  assert.deepEqual(is.flights.map(partOf), was.flights.map(partOf));
  assert.equal(is.commonMhz, was.commonMhz);
  // the patrol and those who open the way are there as long before the main flight as they were
  const hours = (team) => team.flights.map(({ role, onStationS, untilS }) => ({
    cap: [onStationS - team.atS, untilS - team.atS], sead: [untilS - team.atS] }[role] ?? [onStationS - team.atS]));
  assert.deepEqual(hours(is), hours(was));
});

test('an hour that somebody gave to a flight is still his; the others are in their aircraft from the start', () => {
  const mission = real(), jets = inSlot(mission, 'flight3')[0];
  const later = apply(mission, [{ op: 'set_start', input: { groupId: jets.id, start: 'parkingCold', startS: 1500 } }], syria);
  const startOf = (state) => named(state, jets.name).route[0].etaS;
  assert.equal(startOf(train(later).state), 1500);
  assert.equal(startOf(train(mission).state), 0);
});

test('helicopters that left from a pad of the draw have another one, near the new objective', () => {
  // all that is held is in the south, and what is asked in the north
  const far = apply(blank(), flatland.airfields.map((a) => (
    { op: 'set_airbase', input: { airbaseId: a.id, side: a.name === 'South' ? 'blue' : 'red' } })), flatland);
  const { after: mission } = play(orderWith({ sessionMin: 90, objective: { near: { x: 60000, y: 20000 } },
    players: { flights: [HINDS], farp: true } }), flatland, far);
  const { state } = train(mission, { terrain: flatland });
  const [was, is] = [mission, state].map((s) => inSlot(s, 'farp')[0]);
  assert.ok(was && is && away(was, is) > 1000);
  assert.ok(away(inSlot(state, 'flight1')[0], is) < 1000, 'they start from it');
});

test('what somebody made the objective stays the objective around the same place, and only there', () => {
  const units = [{ type: 'T-55' }, { type: 'Ural-375' }], pos = roundedOf(objectiveOf(real()));
  const before = apply(blank(), [{ op: 'add_group', input: { side: 'red', country: 'CJTF Red', pos, name: 'Le dépôt', units } }], syria);
  const { id } = named(before, 'Le dépôt'), mission = real({ objective: { groupId: id }, players: { flights: [HINDS] } }, before);
  const [same, twin] = ['same', 'twin'].map((around) => train(mission, { around }));
  assert.equal(same.state.meta.objective.group, id);
  assert.notEqual(twin.state.meta.objective.group, id);
  for (const { state, stays } of [same, twin]) {
    assert.deepEqual(stays.groups, ['Le dépôt'], 'it is said that it is there');
    assert.ok(away(named(state, 'Le dépôt'), pos) < 1);
  }
  assert.ok(away(objectiveOf(twin.state), objectiveOf(mission)) >= 5000);
});

test('one step easier, down to the easiest', () => {
  const easier = (difficulty) => train(real({ difficulty, players: { flights: [HINDS] } }), { easier: true }).state;
  const levels = ['hard', 'normal', 'easy'].map((level) => easier(level).meta.generator.order.difficulty);
  assert.deepEqual(levels, ['normal', 'easy', 'easy']);
});

test('its title and its briefing say that it is a training, in the language that was asked', () => {
  const mission = real();
  const said = { fr: [/^Entraînement – ./, /^Entraînement : mêmes vols/m], en: [/^Training – ./, /^Training: the same/m] };
  for (const [lang, [title, line]] of Object.entries(said)) {
    const { state } = train(mission, { lang });
    assert.match(briefing(state).title, title);
    assert.notEqual(briefing(state).title.split(' – ')[1], briefing(mission).title);
    const { state: written } = withDcsTexts(state, { tables, terrain: syria, lang, intel: 'known' });
    assert.match(briefing(written).situation, line);
  }
});

test('it is a mission like any other: it opens again, and the next draw makes it anew', async () => {
  const state = await openMiz(await saveMiz(train(real()).state));
  const { order } = state.meta.generator;
  const there = order.players.flights.map(({ groupId, role, crew }) => ({ groupId, role, crew }));
  const next = { ...order, seed: 'NEXT', objective: { kind: 'any' }, players: { ...order.players, flights: there } };
  const again = play(next, syria, state);
  assert.ok(again.result.summary);
  assert.equal(flights(again.after).length, 4);
});

test('a zone and a target that somebody placed stay; without a draw, there is nothing to train for', () => {
  const his = [{ op: 'add_zone', input: { name: 'Attente', shape: 'circle', pos: FAR, radiusM: 500 } },
    { op: 'add_target', input: { kind: 'building', pos: { x: FAR.x + 900, y: FAR.y }, name: 'La grange' } }];
  const { state, stays } = train(real({ players: { flights: [HINDS] } }, apply(blank(), his, syria)));
  assert.ok(zones(state).some((z) => z.name === 'Attente'));
  assert.ok(state.meta.targets.some((t) => t.name === 'La grange' || t.source !== 'generated'));
  assert.ok(stays.zones >= 1);
  assert.deepEqual(trainingFrom(blank(), { ...context, seed: 'X' }), { problem: { code: 'NOT_DRAWN' } });
});
