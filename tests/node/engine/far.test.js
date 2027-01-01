/** How far a ship of the draw is from the objective, what is said when it cannot be near, and which base takes the flight of a full one. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modelYear } from '../../../src/core/roles.js';
import { check } from '../../../src/core/checks.js';
import { distance } from '../../../src/core/geo.js';
import { groups } from '../../../src/core/views.js';
import { NEAREST_BASE_M, asBase, neighboursOf } from '../../../src/engine/bases.js';
import { THEATRE, orderWith, play, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

const ON_CARRIER = { type: 'F-14A-135-GR', count: 2, ship: { template: 'nato-carrier-group', rescue: true } };
const shipOf = (state) => groups(state).find(({ category, meta }) => category === 'ship' && meta?.slot === 'fleet');
const said = (result, code) => result.refused.find((one) => one.code === code);
const MOST_M = 250000;
/** The objective is where a column starts, some kilometres from the place that the draw chose. */
const SLACK_M = 20000;

test('flights from land do not take the objective away from the ship of the others, as long as another one will do', () => {
  for (let i = 0; i < 8; i++) {
    const order = orderWith({ genre: 'support', seed: `far${i}`, players: { flights: [{ type: 'Mi-24P', count: 4 }, ON_CARRIER] } });
    const { after, result } = play(order, terrain);
    const ship = result.summary && shipOf(after);
    if (!ship || said(result, 'SHIP_FAR')) continue;
    const metres = distance(ship.units[0], result.summary.objective);
    assert.ok(metres <= MOST_M + SLACK_M, `${order.seed}: ${Math.round(metres / 1000)} km`);
  }
});

test('the ship comes within reach when an objective of the front allows it, and what is said of it is where it stands', () => {
  for (let i = 0; i < 4; i++) {
    const flights = [{ type: 'Mi-24P', count: 4 }, ON_CARRIER];
    const order = orderWith({ genre: 'support', seed: `AP${i}`, sessionMin: 120, players: { flights } });
    const { after, result } = play(order, terrain);
    const ship = result.summary && shipOf(after);
    if (!ship) continue;
    const metres = distance(ship.units[0], result.summary.objective), far = said(result, 'SHIP_FAR');
    assert.equal(Boolean(far), metres > MOST_M, `${order.seed}: ${Math.round(metres / 1000)} km`);
    if (far) assert.ok(Math.abs(far.params.distanceM - metres) < 1000, `${order.seed}: ${far.params.distanceM} ${Math.round(metres)}`);
  }
});

test('a way that no session holds is told by the draw as by the checks, whoever flies it', {
  skip: THEATRE !== 'Syria' && 'the place is that of one map',
}, () => {
  const inland = terrain.airfields.find(({ name }) => name === 'Diyarbakir');
  const order = orderWith({ genre: 'interdiction', seed: 'NL14', sessionMin: 180, objective: { near: { name: inland.name, x: inland.x,
    y: inland.y } }, players: { flights: [ON_CARRIER, { type: 'F-4E-45MC', count: 2, crew: 'ai', role: 'sead' }] } });
  const { after, result } = play(order, terrain);
  const long = check(after, { terrain, tables }).find(({ code }) => code === 'TOO_FAR');
  const never = long?.params.found.some(({ why }) => why === 'distance');
  assert.ok(never, 'the checks find a way that no session holds');
  assert.equal(said(result, 'TOO_FAR_FOR_SESSION').params.neededMin, null);
});

test('when the objective is far inland, the ship is as near as the sea goes, the true distance is said, and no session is advised', {
  skip: THEATRE !== 'Syria' && 'the place is that of one map',
}, () => {
  const inland = terrain.airfields.find(({ name }) => name.startsWith('Deir ez'));
  const order = orderWith({ seed: 'inland', objective: { near: { name: inland.name, x: inland.x, y: inland.y } },
    players: { flights: [ON_CARRIER] } });
  const { after, result } = play(order, terrain);
  const far = said(result, 'SHIP_FAR'), metres = distance(shipOf(after).units[0], result.summary.objective);
  assert.ok(far, result.refused.map(({ code }) => code).join());
  assert.ok(far.params.distanceM > MOST_M && Math.abs(far.params.distanceM - metres) < SLACK_M, `${far.params.distanceM} ${metres}`);
  assert.equal(said(result, 'TOO_FAR_FOR_SESSION').params.neededMin, null);
  assert.equal(said(result, 'TOO_SHORT_TOGETHER'), undefined);
});

test('the flight of a full base does not go next door to the objective', () => {
  const fields = terrain.airfields.filter(({ runways, side }) => runways.length && side !== null);
  const flight = { type: 'Mi-24P', category: 'helicopter', count: 2, farthestM: 150000 };
  const world = { order: { side: fields[0].side }, tables, mission: { airfields: fields, decks: [] } };
  const pairs = fields.filter(({ side }) => side === fields[0].side).flatMap((a) => fields
    .filter((b) => b !== a && b.side === a.side && distance(a, b) <= 60000).map((b) => [a, b]));
  assert.ok(pairs.length, 'the map has two bases of one side a short flight apart');
  for (const [wanted, next] of pairs) {
    const objective = { x: next.x + 5000, y: next.y };
    const found = neighboursOf(world, asBase(wanted), objective, flight);
    const least = Math.min(NEAREST_BASE_M.helicopter, distance(wanted, objective));
    assert.ok(found.every((field) => distance(field, objective) >= least), `${wanted.name}, ${next.name}`);
  }
});

test('one year for each aircraft: that of the very model, or else what else we know of it', () => {
  assert.deepEqual(['F-16C_50', 'Mi-24P', 'F-14A-135-GR', 'UH-60A'].map((type) => modelYear(tables, type)), [1991, 1981, 1983, 1979]);
  assert.equal(modelYear(tables, 'Warehouse'), undefined);
});
