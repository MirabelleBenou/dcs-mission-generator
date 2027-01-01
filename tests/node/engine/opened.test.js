/**
 * « Generate… » on a mission that was made elsewhere: a file without a word of ours. What its author put there is his, his flights of
 * players first: they stay on their base and at their hour, and only one that has no way is given one.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { findGroup, saveGroup } from '../../../src/core/edit.js';
import { get, list, relist, setIn } from '../../../src/core/lua.js';
import { emptyMeta } from '../../../src/core/meta.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { briefing, clock, groups, rawGroup, triggers, weather, zones } from '../../../src/core/views.js';
import { isRouteOurs, isStartOurs } from '../../../src/engine/flights.js';
import { trainingFrom, trainingKeeps } from '../../../src/engine/training.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { engineOrder, freshOrder, orderFor } from '../../../src/ui/panels/asked.js';
import { withUsual } from '../../../src/ui/panels/usual.js';
import { missionFiles, smallMission } from '../core/helpers.js';
import { draw } from '../../../src/engine/draw.js';
import { apply, contents, judged, tables } from './mission_kit.js';
import { syria } from './syria.js';

const GENRES = ['strike', 'support', 'interdiction', 'airDefence'];
/** The small mission has flights of the AI, a carrier under way, a pad, a zone and triggers; here, nobody flies in it. */
const byAi = { mission: missionFiles().mission.replace(/"(Client|Player)"/g, '"High"') };
const CARRIER = 10, TARGET = 4;
const CLEAR = { x: 60000, y: 40000 };

/** The .miz that somebody else would have made with this: our notes are not in it. `edit`: what no operation of ours does. */
async function fromElsewhere(operations, { changes = byAi, edit = (state) => state } = {}) {
  const made = edit(apply(await smallMission(changes), operations, syria));
  const state = await openMiz(await saveMiz(Object.freeze({ ...made, meta: emptyMeta() })));
  assert.ok(groups(state).every(({ meta }) => meta === null) && state.meta.generator === null);
  return state;
}

const shipOf = (state) => groups(state).find(({ id }) => id === CARRIER).units[0].id;
const SHIP = shipOf(await smallMission());
const field = (name) => syria.airfields.find((a) => a.name === name).id;
const flight = (type, input) => [{ op: 'add_flight', input: {
  side: 'blue', country: 'CJTF Blue', type, count: 2, player: true, name: 'Author', ...input } }];
const way = { route: [{ pos: { x: 40000, y: 30000 } }, { pos: { x: 20000, y: 60000 } }] };
const Hatay = { airbaseId: field('Hatay'), start: 'parkingCold' };

/** Nothing but the point where it is when the mission starts, as the editor of DCS lets one be. */
function withoutWay(state) {
  const { id } = groups(state).find(({ name }) => name === 'Author'), placement = findGroup(state, id), path = ['route', 'points'];
  const points = get(placement.table, ...path);
  return saveGroup(state, placement, setIn(placement.table, path, relist(points, list(points).slice(0, 1))));
}

const PAD = { side: 'blue', country: 'CJTF Blue', kind: 'farp', pos: CLEAR, headingDeg: 0 };
/** A helicopter on a pad that its author put far from any airfield. */
async function onItsPad() {
  const pad = [{ op: 'add_farp', input: PAD }], made = apply(await smallMission(byAi), pad, syria);
  const isHis = ({ kind, x, y }) => kind === 'Heliports' && x === CLEAR.x && y === CLEAR.y;
  const padId = groups(made).flatMap(({ units }) => units).find(isHis).id;
  return fromElsewhere([...pad, ...flight('UH-1H', { start: 'parkingCold', padId, count: 1 })]);
}

const MISSIONS = {
  'nobody flies': () => fromElsewhere([]),
  'parked, with a way': () => fromElsewhere(flight('F-4E-45MC', { ...Hatay, ...way })),
  'parked, without a way': () => fromElsewhere(flight('Mi-24P', Hatay)),
  'parked, at an hour of its own': () => fromElsewhere(flight('Mi-24P', { ...Hatay, startS: 900 })),
  'on the ground, away from any base': () => fromElsewhere(flight('UH-1H', { start: 'groundCold', pos: CLEAR })),
  'in the air, without a way': () => fromElsewhere(flight('F-4E-45MC', { start: 'air', pos: CLEAR, ...way }), { edit: withoutWay }),
  'on a pad, without a way': onItsPad,
  'in the air, with a way': () => fromElsewhere(flight('F-4E-45MC', { start: 'air', pos: CLEAR, ...way })),
  'on a ship under way': () => fromElsewhere(flight('FA-18C_hornet', { start: 'parkingCold', padId: SHIP })),
  'two flights, one with a way': () => fromElsewhere([
    ...flight('Mi-24P', Hatay), ...flight('F-4E-45MC', { ...Hatay, ...way, name: 'Other' })]),
  // the small mission as it is: two jets with their way on one side, a helicopter on its pad on the other
  'as it came, for the jets': () => fromElsewhere([], { changes: {} }),
  'as it came, for the helicopter on its pad': () => fromElsewhere([], { changes: {} }),
};
const sideOf = (name) => (name.endsWith('on its pad') ? 'red' : 'blue');

/** The order that the page gives, with this genre and this seed: the second one goes on from what the first left. */
const ask = (state, side, genre, seed) => engineOrder(
  { ...orderFor(state, withUsual({ ...freshOrder(), side })), side, genre, seed, objective: 'any' }, state);

const START = ['x', 'y', 'type', 'etaS', 'airbaseId', 'padUnitId', 'altM'];
const startOf = ({ route: [start] }) => Object.fromEntries(START.map((key) => [key, start?.[key]]));
const isPlayed = (side) => (group) => group.players > 0 && group.side === side;
/** All that a group is but its way. DCS turns an aircraft along its first leg, and so does the core: a new way comes with its heading. */
const butItsWay = ({ route: _, heading: __, units, ...others }) => (
  { ...others, units: Object.values(units).map(({ heading, psi, ...unit }) => unit) });

/** Everything that the author had put, as it was; a flight of players that had no way may have one. */
function assertHis(before, after, side) {
  for (const group of groups(before)) {
    const now = groups(after).find(({ id }) => id === group.id), [was, is] = [before, after].map((state) => rawGroup(state, group.id));
    assert.ok(now, `${group.name} is gone`);
    assert.ok(!now.meta?.source && !now.meta?.touched, `${group.name} is taken for one of ours`);
    if (isPlayed(side)(group) && group.route.length < 2) {
      assert.deepEqual([butItsWay(is), startOf(now)], [butItsWay(was), startOf(group)], group.name);
      assert.ok(now.route.length > 2, `${group.name} has no way`);
    } else assert.deepEqual(is, was, group.name);
  }
  const [was, is] = [before, after].map((state) => ({ zones: zones(state), triggers: triggers(state), clock: clock(state),
    briefing: briefing(state), weather: weather(state), files: state.files.map(({ name }) => name) }));
  for (const key of ['zones', 'triggers', 'files']) assert.deepEqual(is[key].slice(0, was[key].length), was[key], key);
  for (const key of ['clock', 'briefing', 'weather']) assert.deepEqual(is[key], was[key], key);
}

/** Judged as any other, but when its author put the flight too far from everything: the judge has everybody home in time. */
function drawOn(order, before) {
  const result = draw(order, { terrain: syria, state: before, tables });
  assert.ok(result.summary, `${order.genre}: ${JSON.stringify(result.refused)}`);
  const after = apply(before, result.operations, syria);
  if (!result.refused.some(({ code }) => code === 'TOO_FAR_FOR_SESSION')) {
    assert.deepEqual(judged({ before, after }, order, result, syria), [], JSON.stringify(order));
  }
  return after;
}

for (const [name, make] of Object.entries(MISSIONS)) {
  test(`a mission made elsewhere, ${name}: two draws of each genre, and nothing of its author moves`, async () => {
    const before = await make(), side = sideOf(name), his = groups(before).filter(isPlayed(side));
    assert.equal(his.length, { 'nobody flies': 0, 'two flights, one with a way': 2 }[name] ?? 1);
    for (const genre of GENRES) {
      const first = drawOn(ask(before, side, genre, 'A1'), before);
      assertHis(before, first, side);
      // the draw brings no flight to those who have theirs
      assert.equal(groups(first).filter(isPlayed(side)).length, his.length || 1);
      const saved = await openMiz(await saveMiz(first));
      assert.deepEqual(contents(saved), contents(first));
      const second = drawOn(ask(saved, side, genre, 'B2'), saved);
      assertHis(before, second, side);
      if (!his.length) continue;
      // the same order on the mission as it came gives the same mission: nothing is left of the first draw
      assert.deepEqual(contents(second), contents(drawOn(ask(before, side, genre, 'B2'), before)), genre);
    }
  });
}

test('whose the start and the way of a flight are: its author\'s, unless a draw placed it', () => {
  const start = { x: 1000, y: 2000, airbaseId: 16, padUnitId: null }, route = [start], written = { points: [], start: { airbaseId: 16 } };
  for (const meta of [null, { touched: false }, { touched: true }, { locked: true }, { source: 'placed', role: 'placed' }]) {
    assert.equal(isStartOurs({ route, meta }, undefined), false, JSON.stringify(meta));
    assert.equal(isStartOurs({ route, meta }, written), false, JSON.stringify(meta));
  }
  const drawn = { source: 'generated', role: 'flight' };
  assert.equal(isStartOurs({ route, meta: drawn }, undefined), true);
  assert.equal(isStartOurs({ route, meta: { ...drawn, touched: true } }, written), true);
  assert.equal(isStartOurs({ route, meta: { ...drawn, touched: true } }, { ...written, start: { airbaseId: 14 } }), false);
  assert.equal(isRouteOurs({ route: [start, { x: 0, y: 0 }], meta: null }, undefined), false);
  assert.equal(isRouteOurs({ route, meta: null }, undefined), true, 'one that has no way may be given one');
});

test('a mission made elsewhere whose objective is a group of its author: a training leaves it out', async () => {
  const opened = apply(await smallMission(), [{ op: 'set_objective', input: { groupId: TARGET } }], syria);
  const before = drawOn(ask(opened, 'blue', 'airDefence', 'A1'), opened), { name } = groups(before).find(({ id }) => id === TARGET);
  const { stays, left } = trainingKeeps(before, { terrain: syria, tables, around: 'twin' });
  assert.equal(left.aim.group, name);
  assert.ok(!stays.groups.includes(name) && stays.groups.includes('Reserve'));
  const random = (i => () => (i = (i * 16807) % 2147483647) / 2147483647)(7);
  const made = trainingFrom(before, { terrain: syria, tables, random, around: 'twin', lang: 'fr' });
  assert.ok(made.problem || !groups(made.state).some((group) => group.name === name));
});

// ---- real missions, which are not in this repository: nothing that they contain may show, not even in a failure

const folder = process.env.MG_PRIVATE_MISSIONS, skip = !folder && 'MG_PRIVATE_MISSIONS is not set';
const TERRAINS = 'data/terrain/', FILES = JSON.parse(fs.readFileSync(`${TERRAINS}index.json`, 'utf8'));

test('real missions: each is drawn on, genre after genre, written and read again, and nothing of its author moves', { skip }, async () => {
  const names = fs.readdirSync(folder).filter((name) => name.endsWith('.miz')).sort(), terrains = {};
  assert.ok(names.length);
  for (const [i, name] of names.entries()) {
    const before = await openMiz(new Uint8Array(fs.readFileSync(path.join(folder, name)))), { theatre } = before;
    terrains[theatre] ??= await openTerrain(new Uint8Array(fs.readFileSync(TERRAINS + FILES[theatre].file)), tables);
    for (const side of ['blue', 'red']) {
      let now = before;
      for (const genre of GENRES) {
        const which = `mission ${i + 1}, ${side}, ${genre}`, terrain = terrains[theatre];
        try {
          const result = draw(ask(now, side, genre, `R-${genre}`), { terrain, state: now, tables });
          if (!result.summary) continue; // no place for it there, and it is said
          now = await openMiz(await saveMiz(apply(now, result.operations, terrain)));
          assertHis(before, now, side);
        } catch (error) {
          assert.fail(`${which}: ${error.constructor.name}`);
        }
      }
      assert.notEqual(now, before, `mission ${i + 1}, ${side}: nothing was drawn`);
    }
  }
});
