import assert from 'node:assert/strict';
import fs from 'node:fs';
import { before, test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { OBJECTIVE_KINDS } from '../../../src/engine/kinds.js';
import { LEVELS } from '../../../src/export/picture.js';
import { LANGUAGES } from '../../../src/export/words.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { orderWith, play } from '../engine/mission_kit.js';
import { assertKeeps, assertSound, outputsOf } from './checks.js';
import { Mission } from './missions.js';

const DRAWS = 208;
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
function drawn(n) {
  const [side, period] = [n % 2 ? 'red' : 'blue', n % 3 ? 'coldWar' : 'modern'],
    mission = new Mission({ title: `NOM ${n}`, startS: ((n * 700) % 1440) * 60 });
  mission.vehicles(side, { x: 260000, y: 380000 }, ['Ural-375'], { name: 'Far away' });
  const near = terrain.airfields.find((a) => a.name === BASES[n % BASES.length]),
    objective = { kind: OBJECTIVE_KINDS[n % OBJECTIVE_KINDS.length], ...(n % 4 === 0 && { near: { x: near.x + 20000, y: near.y } }) };
  const order = orderWith({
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

test('the missions of the generator have sound briefings, and their files keep the secrets', () => {
  let read = 0;
  for (let n = 0; n < DRAWS; n++) {
    const mission = drawn(n);
    if (!mission) continue;
    read += 1;
    for (const lang of LANGUAGES)
      for (const intel of LEVELS) assertSound(writeBriefing(mission.state, { lang, intel, terrain }), `draw ${n}`);
    for (const intel of ['known', 'none'])
      for (const output of outputsOf(mission.state, { intel, terrain })) assertKeeps(mission.state, output, mission.enemy);
  }
  assert.ok(read >= DRAWS * 0.95, `only ${read} missions were drawn`);
});
