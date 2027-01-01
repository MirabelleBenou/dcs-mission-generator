/** Two hundred ships that the draw puts, each with its group: how far the coast is on their whole way, measured without the generator. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { THEATRE, apply, blank, orderWith, tables } from './mission_kit.js';
import { offshoreOf } from './offshore.js';
import { genresAnywhere, seaTest, terrain } from './theatre.js';

const DRAWS = 200, NATO = { side: 'blue' }, EAST = { side: 'red', period: 'modern', date: '2004-05-12' };
const WISHES = [
  { type: 'Mi-24P', count: 4, ship: { template: 'nato-amphibious-group', rescue: true }, ...NATO },
  { type: 'FA-18C_hornet', count: 2, ship: { template: 'nato-carrier-group', rescue: true }, ...EAST, ...NATO },
  { type: 'Mi-24P', count: 4, ship: { template: 'east-carrier-group', rescue: true }, ...EAST },
  { type: 'Mi-24P', count: 2, ship: { template: 'nato-amphibious-group', alone: true, rescue: true }, ...NATO },
  { type: 'Su-33', count: 2, ship: { template: 'east-carrier-group' }, ...EAST },
];
const GENRES = ['strike', 'support', 'interdiction', 'airDefence'].filter((genre) => genresAnywhere.includes(genre));
function orderOf(i) {
  const { type, count, ship, ...setting } = WISHES[i % WISHES.length];
  return orderWith({ genre: GENRES[Math.floor(i / WISHES.length) % GENRES.length], seed: `sea${i}`, sessionMin: [60, 90, 120][i % 3],
    ...setting, players: { flights: [{ type, count, ship }] } });
}
/** How many of them a map has no sea for: Germany has little of it near its front line, and none for its helicopters in support. */
const MOST_ASHORE = { GermanyCW: DRAWS / 2 };
/** This map, said to have no sea: the one case of a map that has none. */
const LANDLOCKED = new Proxy(terrain, {
  get: (map, key) => (key === 'isLandlocked' ? true : typeof map[key] === 'function' ? map[key].bind(map) : map[key]),
});

test('a map without a sea says so of each ship that is asked, without looking for any, and the mission leaves from land', () => {
  for (let i = 0; i < WISHES.length; i++) {
    const { summary, refused, operations } = draw(orderOf(i), { terrain: LANDLOCKED, state: blank(), tables, tries: {} });
    assert.ok(summary, `${i}: a mission, without a ship`);
    const codes = refused.map(({ code }) => code);
    assert.ok(codes.includes('NO_SEA') && !codes.includes('NO_SEA_NEAR'), `${i}: ${codes}`);
    assert.ok(!groups(apply(blank(), operations, LANDLOCKED)).some(({ category }) => category === 'ship'), `${i}`);
  }
});

seaTest(`${DRAWS} ships are 15 km off every coast on their whole way, escorts too, and what is said of the land is true`, () => {
  let ashore = 0;
  for (let i = 0; i < DRAWS; i++) {
    const order = orderOf(i), result = draw(order, { terrain, state: blank(), tables, tries: {} });
    assert.ok(result.summary, `${i}: a mission, with a ship or without`);
    const fleet = groups(apply(blank(), result.operations, terrain)).find(({ category }) => category === 'ship');
    if (!fleet) {
      ashore++;
      assert.ok(result.refused.some(({ code }) => code === 'NO_SEA_NEAR'), `${i}: a flight that leaves from an airfield says why`);
      continue;
    }
    const { coastM, speckM } = offshoreOf(terrain, fleet), [start] = fleet.route;
    assert.ok(coastM >= 15000, `${i}: ${Math.round(coastM)} m from the coast, ${fleet.name}`);
    assert.ok(speckM >= 2000, `${i}: ${Math.round(speckM)} m from what may be a rock`);
    const said = fleet.meta.why.find(({ code }) => code === 'OFF_SHORE')?.params.distanceM;
    if (!said) continue;
    const { coastM: nearestM } = offshoreOf(terrain, { units: [start], route: [start] }, said + 5000);
    assert.ok(Math.abs(nearestM - said) <= 1000, `${i}: said ${said} m, measured ${Math.round(nearestM)} m`);
  }
  assert.ok(ashore <= (MOST_ASHORE[THEATRE] ?? 0), `${ashore} of ${DRAWS} without a ship`);
});
