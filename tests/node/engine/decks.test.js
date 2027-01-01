/** A ship that the author has put is a base of its side, for what goes on its deck: planes, or helicopters; the draw puts none. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { deckId } from '../../../src/engine/decks.js';
import { THEATRE, blank, orderWith, play, tables } from './mission_kit.js';
import { genresAnywhere, largeBases, seaTest, terrain } from './theatre.js';

/** Off the coast, where the sea is open to the north: the eastern Mediterranean, the Baltic, the Black Sea, the Gulf of Oman, the Channel.
 * Nobody looks at that of a map without a sea. */
const SEA = { Syria: { x: 20000, y: -60000 }, GermanyCW: { x: 60000, y: -378000 }, Caucasus: { x: -150000, y: 370000 },
  PersianGulf: { x: -107000, y: 66000 }, Normandy: { x: 45000, y: -20000 },
  MarianaIslands: { x: 190000, y: 60000 }, MarianaIslandsWWII: { x: 190000, y: 60000 } }[THEATRE] ?? largeBases[0];
const carrier = { side: 'blue', country: 'USA', pos: SEA, units: [{ type: 'Stennis' }], route: [{ pos: { x: SEA.x + 40000, y: SEA.y } }] };
const atSea = () => {
  const { state, unitIds: [ship] } = runOperation({ state: blank(), terrain, tables }, 'add_ships', carrier);
  return { state, ship };
};
const flightsOf = (state) => groups(state).filter(({ players }) => players > 0);
const orderFor = (type, seed, more = {}) => orderWith({ genre: 'strike', seed, players: { flights: [{ type, count: 2, ...more }] } });

seaTest('a Hornet leaves from the carrier and comes back to it, at the next draw too', () => {
  const { state, ship } = atSea();
  const { after, result } = play(orderFor('FA-18C_hornet', 'deck1'), terrain, state);
  assert.ok(result.summary, JSON.stringify(result.refused));
  const [flight] = flightsOf(after);
  assert.deepEqual([flight.route[0].padUnitId, flight.route.at(-1).padUnitId, flight.route.at(-1).type], [ship, ship, 'land']);
  assert.equal(result.summary.base.airfieldId, deckId(ship));
  const again = play(orderFor('FA-18C_hornet', 'deck2'), terrain, after);
  assert.deepEqual(flightsOf(again.after).map(({ route }) => route[0].padUnitId), [ship]);
});

seaTest('a carrier that is chosen for a flight is its base; one that its type cannot use is not one', () => {
  const { state, ship } = atSea();
  const chosen = play(orderFor('FA-18C_hornet', 'deck3', { airfieldId: deckId(ship) }), terrain, state);
  assert.equal(flightsOf(chosen.after)[0].route[0].padUnitId, ship);
  for (const type of ['F-16C_50', 'Mi-24P']) {
    const { after } = play(orderFor(type, `deck-${type}`), terrain, state);
    flightsOf(after).forEach(({ route }) => assert.notEqual(route[0].padUnitId, ship, type));
  }
});

test('the draw puts no ship of its own', () => {
  const { after } = play(orderFor('FA-18C_hornet', 'deck4'), terrain, blank());
  assert.ok(!groups(after).some(({ category }) => category === 'ship'));
});

/** Off the shore, with the nearest open ground so far: what a helicopter has to cross before it does anything. */
const OFF_SHORE_M = 20000;
/** The first water that far from the shore, on the way from the open sea to an airfield of the land. */
function offShore() {
  const inland = largeBases.toSorted((a, b) => Math.hypot(a.x - SEA.x, a.y - SEA.y) - Math.hypot(b.x - SEA.x, b.y - SEA.y))[0];
  const lengthM = Math.hypot(inland.x - SEA.x, inland.y - SEA.y);
  const [north, east] = [(inland.x - SEA.x) / lengthM, (inland.y - SEA.y) / lengthM];
  const at = (metres) => ({ x: Math.round(SEA.x + north * metres), y: Math.round(SEA.y + east * metres) });
  let shoreM = 0;
  while (terrain.ground(at(shoreM)) === 'water') shoreM += 500;
  return at(Math.max(0, shoreM - OFF_SHORE_M));
}
const SHORE = offShore();
const shipOf = (type, sailsM = 0) => {
  const [north, east] = [SEA.x - SHORE.x, SEA.y - SHORE.y].map((d) => d * sailsM / (Math.hypot(SEA.x - SHORE.x, SEA.y - SHORE.y) || 1));
  const route = sailsM ? [{ pos: { x: SHORE.x + north, y: SHORE.y + east }, speedKmh: 30 }] : [];
  const made = runOperation({ state: blank(), terrain, tables }, 'add_ships', { ...carrier, pos: SHORE, units: [{ type }], route });
  return { state: made.state, ship: made.unitIds[0] };
};
const HINDS = { type: 'Mi-24P', count: 4 };
const orderBy = (flights, seed, more = {}) => orderWith({ genre: 'strike', seed, sessionMin: 120, players: { flights }, ...more });
const awayM = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

seaTest('four helicopters leave from the ship that is chosen for them, to the land, and find it again where it has gone', () => {
  const { state, ship } = shipOf('LHA_Tarawa', 40000);
  for (const [i, genre] of ['strike', 'interdiction', 'airDefence', 'support'].entries()) {
    if (!genresAnywhere.includes(genre)) continue;
    const flights = [{ ...HINDS, airfieldId: deckId(ship) }];
    const { after, result } = play(orderBy(flights, `helo${i}`, { genre }), terrain, state);
    assert.ok(result.summary, JSON.stringify(result.refused));
    const [{ route, units }] = flightsOf(after), back = route.at(-2);
    const [{ route: way }] = groups(after).filter((g) => g.category === 'ship');
    assert.deepEqual([route[0].padUnitId, route.at(-1).padUnitId, route.at(-1).type, units.length], [ship, ship, 'land', 4]);
    assert.notEqual(terrain.ground(result.summary.objective), 'water');
    // 30 km/h, from the first of its points towards the second
    // the hour that the point says is the one at which the ship is there, with the engines and the time over the objective in it
    const over = route.find(({ name }) => name === 'OBJ');
    assert.ok(back.timeLocked && back.etaS - over.etaS > 15 * 60, `${genre}: ${back.etaS - over.etaS} s`);
    const sailedM = back.etaS / 3.6 * 30;
    const share = Math.min(1, sailedM / awayM(way[0], way[1]));
    const there = { x: way[0].x + (way[1].x - way[0].x) * share, y: way[0].y + (way[1].y - way[0].y) * share };
    assert.equal(back.name, 'SHIP');
    assert.ok(awayM(back, there) < 100, `${genre}: ${Math.round(awayM(back, there))} m from its ship`);
    route.slice(1, -1).forEach((p) => assert.equal(p.altRef, terrain.ground(p) === 'water' ? 'MSL' : 'AGL', p.name));
  }
});

seaTest('helicopters that the AI flies leave as soon as they have fired: the hour at the ship is the one of their pace', () => {
  const { state, ship } = shipOf('LHA_Tarawa', 40000);
  const { after, result } = play(orderBy([{ ...HINDS, crew: 'ai', airfieldId: deckId(ship) }], 'helo0'), terrain, state);
  assert.ok(result.summary, JSON.stringify(result.refused));
  const { route } = groups(after).find((g) => g.route[0].padUnitId === ship), at = route.findIndex(({ name }) => name === 'SHIP');
  const over = route.findIndex(({ name }) => name === 'OBJ');
  const flownS = route.slice(over, at).reduce((sum, p, i) => sum + awayM(p, route[over + i + 1]) / (route[over + i + 1].speedKmh / 3.6), 0);
  const wayS = route[at].etaS - route[over].etaS;
  assert.ok(Math.abs(wayS - flownS) < 0.1 * flownS, `${wayS} s home, ${Math.round(flownS)} at its pace`);
});

seaTest('a deck with one place takes one helicopter: two of them go elsewhere, and it is said', () => {
  const { state, ship } = shipOf('PERRY');
  const from = (count) => play(orderBy([{ type: 'UH-1H', count, airfieldId: deckId(ship) }], `perry${count}`), terrain, state);
  const [alone, two] = [from(1), from(2)];
  assert.equal(flightsOf(alone.after)[0].route[0].padUnitId, ship);
  assert.equal(flightsOf(alone.after)[0].route.at(-2).name === 'SHIP', false, 'a ship that stays is where it was');
  assert.notEqual(flightsOf(two.after)[0]?.route[0].padUnitId, ship);
  const said = two.result.refused.map(({ code }) => code);
  assert.ok(said.some((code) => ['BASE_FULL', 'NO_STAND', 'NO_BASE', 'NO_PLACE'].includes(code)), `${said}`);
});

seaTest('by itself, the draw sends helicopters from a ship that is made for them, to what is near, and from no other', () => {
  const [tarawa, perry, stennis] = ['LHA_Tarawa', 'PERRY', 'Stennis'].map((type) => shipOf(type));
  let from = 0;
  for (let i = 0; i < 8; i++) {
    const { after, result } = play(orderBy([HINDS], `alone${i}`), terrain, tarawa.state);
    if (flightsOf(after)[0]?.route[0].padUnitId !== tarawa.ship) continue;
    from += 1;
    assert.ok(awayM(result.summary.objective, SHORE) <= 60000, `${Math.round(awayM(result.summary.objective, SHORE))} m`);
  }
  // in Germany, nothing of the enemy is so near the Baltic
  if (THEATRE !== 'GermanyCW') assert.ok(from > 0, 'it never does');
  for (const { state, ship } of [perry, stennis]) for (let i = 0; i < 4; i++) {
    const { after } = play(orderBy([{ type: 'UH-1H', count: 1 }], `other${i}`), terrain, state);
    flightsOf(after).forEach(({ route }) => assert.notEqual(route[0].padUnitId, ship));
  }
  // the Harriers of the order have the deck
  const { after } = play(orderBy([HINDS, { type: 'AV8BNA', count: 2 }], 'both'), terrain, tarawa.state);
  const rotors = flightsOf(after).filter(({ category }) => category === 'helicopter');
  rotors.forEach(({ route }) => assert.notEqual(route[0].padUnitId, tarawa.ship));
});
