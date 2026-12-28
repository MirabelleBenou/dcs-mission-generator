import assert from 'node:assert/strict';
import fs from 'node:fs';
import { before, test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { proposalsFor } from '../../../src/core/triggers/proposals.js';
import { groups } from '../../../src/core/views.js';
import { GENRES } from '../../../src/engine/genres.js';
import { LEVELS, pictureOf } from '../../../src/export/picture.js';
import { LANGUAGES } from '../../../src/export/words.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { orderWith, play } from '../engine/mission_kit.js';
import { assertKeeps, assertSound, outputsOf } from './checks.js';
import { Mission, tables } from './missions.js';

const DRAWS = { strike: 208, support: 60, interdiction: 60, airDefence: 60 };
const FLIGHTS = [
  [{ type: 'Mi-24P', count: 4 }],
  [{ type: 'Mi-24P', count: 2 }, { type: 'Mi-8MT', count: 2 }],
  [{ type: 'F-4E-45MC', count: 2 }, { type: 'Mi-24P', count: 2 }],
  [],
];
const BASES = ['Aleppo', 'Hama', 'Shayrat', 'Tiyas', 'Palmyra'];
let terrain;

before(async () => {
  const { file } = JSON.parse(fs.readFileSync('data/terrain/index.json', 'utf8')).Syria;
  terrain = await openTerrain(new Uint8Array(fs.readFileSync(`data/terrain/${file}`)));
});

/** A mission of the generator, its ids far from any other number, or null when nothing could be drawn. */
function drawn(genre, n) {
  const [side, period] = [n % 2 ? 'red' : 'blue', n % 3 ? 'coldWar' : 'modern'],
    mission = new Mission({ title: `NOM ${n}`, startS: ((n * 700) % 1440) * 60 });
  mission.vehicles(side, { x: 260000, y: 380000 }, ['Ural-375'], { name: 'Far away' });
  const near = terrain.airfields.find((a) => a.name === BASES[n % BASES.length]),
    { kinds } = GENRES[genre],
    objective = { kind: kinds[n % kinds.length], ...(n % 4 === 0 && { near: { x: near.x + 20000, y: near.y } }) };
  const order = orderWith({
    genre,
    seed: `briefing ${n}`,
    side,
    period,
    objective,
    difficulty: ['easy', 'normal', 'hard'][n % 3],
    players: { flights: FLIGHTS[n % FLIGHTS.length], expected: 4 },
    extras: { fighters: n % 5 < 3, patrols: true, friendly: n % 3 > 0 },
  });
  const { result, after } = play(order, terrain, mission.state);
  return result.summary ? { state: after, enemy: groups(after).filter((g) => g.side !== side) } : null;
}

/** Where the enemy goes is as secret as where it is. */
const placesOnTheWay = (enemy) => enemy.flatMap(({ name, id, route }) => route.slice(1).map(({ x, y }) => ({ name, id, x, y, units: [] })));

test('« none »: what a flight attacks beside the objective is told as the objective is, by a circle and nothing nearer', () => {
  let seen = 0;
  for (let n = 0; n < 12; n++) {
    const flights = [{ type: 'Mi-24P', count: 4 }, { type: 'F-4E-45MC', count: 2, role: 'strike' }];
    const { after } = play(orderWith({ seed: `aim ${n}`, players: { flights } }), terrain),
      attack = after.meta.generator.summary.package.flights.find(({ targetId }) => targetId !== undefined);
    if (!attack) continue;
    const target = groups(after).find((g) => g.id === attack.targetId),
      away = ({ x, y }) => Math.hypot(x - target.x, y - target.y);
    assert.ok(groups(after).find((g) => g.name === attack.name).route.some((p) => away(p) < 300), 'the mission itself has it');
    const { picture } = pictureOf(after, { terrain, intel: 'none' }),
      { route } = picture.flights.find((f) => f.name === attack.name);
    assert.ok(Math.min(...route.map(away)) > 300, `draw ${n}: ${Math.round(Math.min(...route.map(away)))} m`);
    seen += 1;
  }
  assert.ok(seen > 5, `${seen} flights with a target of their own`);
});

for (const [genre, draws] of Object.entries(DRAWS)) test(`${genre}: sound briefings, and files that keep the secrets`, () => {
  let read = 0;
  for (let n = 0; n < draws; n++) {
    const mission = drawn(genre, n);
    if (!mission) continue;
    read += 1;
    for (const lang of LANGUAGES)
      for (const intel of LEVELS) assertSound(writeBriefing(mission.state, { lang, intel, terrain }), `draw ${n}`);
    for (const intel of ['known', 'none'])
      for (const output of outputsOf(mission.state, { intel, terrain })) {
        assertKeeps(mission.state, output, mission.enemy);
        assertKeeps(mission.state, output, placesOnTheWay(mission.enemy));
      }
  }
  assert.ok(read >= draws * 0.95, `only ${read} missions were drawn`);
});

test('the ambush that the screen offers after a draw is in no file: they are the same without it', () => {
  let ambushes = 0;
  for (const genre of Object.keys(DRAWS))
    for (let n = 0; n < 12; n++) {
      const mission = drawn(genre, n);
      if (!mission) continue;
      const store = createStore(mission.state, { terrain, tables }),
        does = (op, input) => assert.ok(store.run(op, input).ok, `${genre} ${n}: ${op}`);
      const wish = { side: mission.state.meta.generator.order.side, language: 'fr', nameOf: ({ name }) => name },
        offered = proposalsFor({ state: store.state, tables }, wish).find(({ recipe }) => recipe === 'ambush');
      if (!offered) continue;
      ambushes += 1;
      does('add_trigger', offered);
      const { groupId } = offered.values,
        withIt = store.state,
        all = groups(withIt),
        siteOf = (id) => all.find((g) => g.id === id)?.meta?.site,
        isWithIt = siteOf(groupId) !== siteOf(withIt.meta.objective.group),
        isGone = ({ id }) => id === groupId || (isWithIt && siteOf(id) === siteOf(groupId));
      does('delete_trigger', { sentenceId: store.run('list_triggers', {}).sentences.at(-1).id });
      does('delete_objects', { refs: all.filter(isGone).map(({ id }) => ({ kind: 'group', id })) });
      for (const intel of ['known', 'none'])
        assert.deepEqual(outputsOf(withIt, { intel, terrain }), outputsOf(store.state, { intel, terrain }), `${genre} ${n}, ${intel}`);
    }
  assert.ok(ambushes > 20, `only ${ambushes} were offered`);
});
