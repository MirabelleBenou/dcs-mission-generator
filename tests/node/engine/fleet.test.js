/** The ship that the draw puts at sea for the flights that are to leave from one: where, for whom, how long, and what is said without. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { check } from '../../../src/core/checks.js';
import { groupById, groups } from '../../../src/core/views.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { fleetsOf } from '../../../src/engine/fleet.js';
import { createRandom } from '../../../src/engine/random.js';
import { trainingFrom } from '../../../src/engine/training.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { THEATRE, blank, contents, orderWith, play, tables } from './mission_kit.js';
import { offshoreOf } from './offshore.js';
import { seaTest, terrain } from './theatre.js';

const AMPHIBIOUS = { template: 'nato-amphibious-group', rescue: true }, CARRIER = { template: 'nato-carrier-group', alone: true };
const HINDS = { type: 'Mi-24P', count: 4, ship: AMPHIBIOUS }, HORNETS = { type: 'FA-18C_hornet', count: 2, ship: CARRIER };
const orderOf = (flights, seed, more = {}) => orderWith({ genre: 'strike', seed, sessionMin: 120, period: 'modern', date: '2004-05-12',
  players: { flights }, ...more });
const shipsIn = (state) => groups(state).filter(({ category }) => category === 'ship');
const pilotsIn = (state) => groups(state).filter(({ players }) => players > 0);
const guardIn = (state) => groups(state).find(({ meta }) => meta?.rescueOf);
const codes = (result) => result.refused.map(({ code }) => code);

for (const [what, flight, [least, most]] of [['helicopters', HINDS, [20, 80]], ['planes', HORNETS, [80, 250]]]) {
  seaTest(`${what} find a ship off the coast, that sails all the session, and come back to it`, () => {
    for (let i = 0; i < 6; i++) {
      const { after, result } = play(orderOf([flight], `fleet${i}`), terrain, blank());
      const [fleet, ...others] = shipsIn(after), [{ route, units }] = pilotsIn(after), [lead] = fleet.units;
      assert.equal(others.length, 0);
      assert.ok(!codes(result).some((code) => /SHIP|SEA/.test(code)), `${codes(result)}`);
      assert.deepEqual([route[0].padUnitId, route.at(-1).padUnitId], [lead.id, lead.id]);
      assert.equal(units.length, flight.count);
      const km = distance(lead, result.summary.objective) / 1000;
      assert.ok(km >= least && km <= most, `${Math.round(km)} km`);
      const { coastM } = offshoreOf(terrain, fleet);
      assert.ok(coastM >= 15000, `fifteen kilometres of water around every ship, wherever it goes: ${Math.round(coastM)} m`);
      assert.ok(fleet.route.at(-1).etaS >= 120 * 60, 'it sails until everybody is home');
      assert.ok(route.at(-1).etaS <= 135 * 60, `${Math.round(route.at(-1).etaS / 60)} min`);
      assert.equal(fleet.meta.slot, 'fleet');
      assert.deepEqual(fleet.meta.why.map(({ code }) => code).slice(0, 1), ['SHIP_FOR_FLIGHTS']);
      for (const code of ['BAD_GROUND', 'WRONG_DECK', 'BASE_UNDER_FIRE']) {
        assert.notEqual(check(after, { terrain, tables }).find((one) => one.code === code).state, 'toSee', code);
      }
    }
  });
}

seaTest('alone or with its group, guarded or not: what was asked', () => {
  const { after } = play(orderOf([HINDS], 'whole'), terrain, blank());
  assert.equal(shipsIn(after)[0].units[0].type, 'LHA_Tarawa');
  assert.ok(shipsIn(after)[0].units.length > 1);
  assert.equal(guardIn(after).meta.rescueOf, shipsIn(after)[0].units[0].id);
  assert.equal(guardIn(after).meta.touched, false, 'the draw put it: the list shows no pencil');
  const { after: alone } = play(orderOf([HORNETS], 'alone'), terrain, blank());
  assert.equal(shipsIn(alone)[0].units.length, 1);
  assert.equal(guardIn(alone), undefined);
});

seaTest('the same order gives the same mission again, and the next draw takes the ship of the last one away with its guard', () => {
  const first = play(orderOf([HINDS], 'one'), terrain, blank());
  const again = play(orderOf([HINDS], 'one'), terrain, first.after);
  assert.deepEqual(contents(again.after), contents(first.after));
  const other = play(orderOf([HINDS], 'two'), terrain, first.after), [fleet, ...more] = shipsIn(other.after);
  assert.equal(more.length, 0);
  assert.ok(distance(fleet, shipsIn(first.after)[0]) > 1000);
  assert.equal(groups(other.after).filter(({ meta }) => meta?.rescueOf).length, 1);
  const { after: ashore } = play(orderOf([{ type: 'Mi-24P', count: 4 }], 'three'), terrain, other.after);
  assert.deepEqual([shipsIn(ashore).length, guardIn(ashore)], [0, undefined]);
  assert.equal(pilotsIn(ashore)[0].route[0].padUnitId, null);
});

seaTest('a ship that its author kept stays, and the flights leave from it again', () => {
  const { after } = play(orderOf([HINDS], 'kept'), terrain, blank()), [{ id, units: [lead], x, y }] = shipsIn(after);
  const { state } = runOperation({ state: after, terrain, tables }, 'set_group', { groupId: id, locked: true });
  const next = play(orderOf([HINDS], 'after it'), terrain, state), [fleet, ...more] = shipsIn(next.after);
  assert.deepEqual([more.length, fleet.id, fleet.x, fleet.y], [0, id, x, y]);
  assert.equal(pilotsIn(next.after)[0].route[0].padUnitId, lead.id);
});

seaTest('a flight that somebody equipped goes with the next ship, and starts as he chose', () => {
  const { after } = play(orderOf([HINDS], 'equipped'), terrain, blank()), [{ id }] = pilotsIn(after), [{ units: [deck] }] = shipsIn(after);
  const hot = runOperation({ state: after, terrain, tables }, 'set_start', { groupId: id, start: 'parkingHot', padId: deck.id }).state;
  const order = orderOf([{ groupId: id, ship: AMPHIBIOUS }], 'equipped again');
  const { after: next, result } = play(order, terrain, hot), flight = groupById(next, id), [{ units: [lead] }] = shipsIn(next);
  assert.ok(!codes(result).includes('ROUTE_KEPT'), `${codes(result)}`);
  assert.deepEqual([flight.route[0].padUnitId, flight.route[0].type, flight.route.at(-1).padUnitId], [lead.id, 'parkingHot', lead.id]);
});

seaTest('two flights share the ship as long as it has room; one that finds none is told, and leaves from elsewhere', () => {
  const two = [{ ...HINDS, count: 2 }, { ...HINDS, count: 3 }], { after } = play(orderOf(two, 'shared'), terrain, blank());
  const [{ units: [deck] }, ...more] = shipsIn(after);
  assert.equal(more.length, 0);
  assert.deepEqual(pilotsIn(after).map(({ route }) => route[0].padUnitId), [deck.id, deck.id]);
  const numbers = pilotsIn(after).flatMap(({ units }) => units.map(({ stand }) => stand)).filter((stand) => stand !== null);
  assert.equal(new Set(numbers).size, numbers.length);
  const { after: full, result } = play(orderOf([HINDS, HINDS], 'full'), terrain, blank());
  assert.ok(codes(result).includes('SHIP_FULL'), `${codes(result)}`);
  const from = pilotsIn(full).map(({ route }) => route[0].padUnitId);
  assert.equal(from.filter((padId) => padId === shipsIn(full)[0].units[0].id).length, 1);
});

test('without a ship that we know, or for that aircraft, or without the sea, the mission is there and says why', () => {
  const unknown = play(orderOf([{ ...HINDS, ship: { template: 'ship:Titanic', alone: true } }], 'unknown'), terrain, blank());
  assert.ok(codes(unknown.result).includes('NO_SHIP_THEN') && unknown.result.summary);
  assert.equal(shipsIn(unknown.after).length, 0);
  // no year opens a deck where DCS put none of these helicopters
  const essex = play(orderOf([{ ...HINDS, ship: { template: 'ship:Essex', alone: true } }], 'essex'), terrain, blank());
  assert.deepEqual([codes(essex.result).includes('SHIP_REFUSES'), shipsIn(essex.after).length], [true, 0]);
  const eagle = play(orderOf([{ type: 'F-15C', count: 2, ship: CARRIER }], 'eagle'), terrain, blank());
  assert.deepEqual([codes(eagle.result).includes('SHIP_REFUSES'), shipsIn(eagle.after).length], [true, 0]);
  if (terrain.islands) return;                   // no place of an island is far from the sea
  const inland = terrain.airfields.map(({ x, y }) => ({ x, y, metres: seaM({ x, y }) })).sort((a, b) => b.metres - a.metres)[0];
  const far = play(orderOf([HINDS], 'inland', { objective: { kind: 'any', near: { x: inland.x, y: inland.y } } }), terrain, blank());
  assert.ok(codes(far.result).includes(terrain.isLandlocked ? 'NO_SEA' : 'NO_SEA_NEAR'), `${codes(far.result)}`);
});

/** How far the first water of the open sea is, looked at every ten kilometres. */
function seaM(place) {
  const step = ({ x, y }, deg, metres) => (
    { x: x + Math.cos(deg * Math.PI / 180) * metres, y: y + Math.sin(deg * Math.PI / 180) * metres });
  const isWet = (p) => ['water', 'outside'].includes(terrain.ground(p)), ways = Array.from({ length: 12 }, (_, i) => i * 30);
  for (let metres = 0; metres < 400000; metres += 10000) for (const deg of ways) {
    const at = step(place, deg, metres);
    // a look around first: it costs less than every square of the map
    if (terrain.ground(at) !== 'water' || !ways.every((way) => [5000, 14800].every((far) => isWet(step(at, way, far))))) continue;
    if (offshoreOf(terrain, { units: [at], route: [at] }, 15000).coastM >= 15000) return metres;
  }
  return Infinity;
}

test('what can be asked for follows the side, the year and the aircraft', () => {
  const of = (setting, flight = null) => fleetsOf(setting, flight, tables).map(({ template, lead, why }) => [template.id, lead, why?.code]);
  assert.deepEqual(of({ side: 'blue', year: 1985 }), [['nato-carrier-group', 'Forrestal', undefined],
    ['nato-amphibious-group', 'LHA_Tarawa', undefined]]);
  assert.deepEqual(of({ side: 'red', year: 1985 }), [['east-carrier-group', null, 'NO_SHIP_THEN']]);
  assert.deepEqual(of({ side: 'red', year: 1995 }, { type: 'Mi-24P', category: 'helicopter' }),
    [['east-carrier-group', 'KUZNECOW', undefined]]);
  assert.deepEqual(of({ side: 'blue', year: 2004 }, { type: 'FA-18C_hornet', category: 'plane' })
    .map(([, , code]) => code), [undefined, 'SHIP_REFUSES']);
});

test(`the order refuses a ship that is not one, on ${THEATRE}`, () => {
  const { result } = play(orderOf([{ ...HINDS, ship: 'Tarawa' }], 'bad'), terrain, blank());
  assert.deepEqual(result.refused[0].params, { field: 'players.flights.ship' });
});

seaTest('a training keeps the ship that the flights leave from', () => {
  const { after } = play(orderOf([HINDS], 'school'), terrain, blank()), [was] = shipsIn(after);
  const { state, refused } = trainingFrom(after, { terrain, tables, around: 'twin', random: createRandom('chance') });
  assert.ok(state, JSON.stringify(refused));
  const [fleet, ...more] = shipsIn(state);
  assert.deepEqual([more.length, fleet.x, fleet.y], [0, was.x, was.y]);
  pilotsIn(state).forEach(({ route }) => assert.deepEqual([route[0].padUnitId, route.at(-1).padUnitId],
    [fleet.units[0].id, fleet.units[0].id]));
});

seaTest('the briefing of its side tells the ship, where it is and who guards it', () => {
  const { after } = play(orderOf([HINDS], 'told'), terrain, blank());
  const { sections } = writeBriefing(after, { lang: 'fr', side: 'blue' });
  const said = sections.flatMap(({ lines }) => lines.map(({ text }) => text)).join(' ').replace(/\s/g, ' ');
  assert.match(said, /LHA-1 Tarawa est au départ/);
  assert.match(said, /repêcher les équipages/);
});

seaTest('a radar aircraft and a tanker go with a ship in one draw, and the next one takes all three away', () => {
  const both = { extras: { fighters: false, patrols: false, friendly: false, awacs: true, tanker: true } };
  // the situation that is wanted: a sky where both may turn, which some draws leave none of
  const seeds = ['all three', ...Array.from({ length: 9 }, (_, i) => `all three ${i}`)];
  const drawn = (seed) => play(orderOf([HORNETS], seed, both), terrain, blank());
  const seed = seeds.find((one) => !codes(drawn(one).result).includes('NO_SAFE_CIRCUIT')), { after, result } = drawn(seed);
  assert.equal(pilotsIn(after)[0].route[0].padUnitId, shipsIn(after)[0].units[0].id, `${codes(result)}`);
  const slots = (state) => groups(state).map(({ meta }) => meta?.slot ?? '').filter((slot) => /^(awacs|tanker|fleet)/.test(slot)).sort();
  for (const wanted of ['awacs', 'fleet', 'tanker']) {
    assert.ok(slots(after).some((slot) => slot.startsWith(wanted)), `${wanted}: ${slots(after)} ${codes(result)}`);
  }
  assert.deepEqual(contents(play(orderOf([HORNETS], seed, both), terrain, after).after), contents(after));
  assert.deepEqual(slots(play(orderOf([{ type: 'FA-18C_hornet', count: 2 }], 'none'), terrain, after).after), []);
});

seaTest('helicopters are offered the other ships where one was seen to stand, and the draw puts the one asked for alone', () => {
  const offered = (year, category) => fleetsOf({ side: 'blue', year }, { type: category === 'plane' ? 'FA-18C_hornet' : 'Mi-24P',
    category }, tables).filter(({ why }) => !why).map(({ template }) => template.lone).filter(Boolean);
  assert.ok(offered(1984, 'helicopter').includes('hms_invincible'));
  assert.ok(!offered(1975, 'helicopter').includes('hms_invincible'));
  assert.ok(!offered(1984, 'helicopter').some((type) => /KUZNECOW|CV_1143_5|Essex/.test(type)));
  assert.deepEqual(offered(1984, 'plane'), []);
  const wish = { template: 'ship:hms_invincible', alone: true, rescue: true };
  const { after, result } = play(orderOf([{ ...HINDS, ship: wish }], 'lone', { date: '1984-05-12', period: 'coldWar' }), terrain,
    blank());
  const [ship, ...others] = shipsIn(after);
  assert.equal(others.length, 0);
  assert.deepEqual(ship.units.map(({ type }) => type), ['hms_invincible']);
  assert.equal(pilotsIn(after)[0].route[0].padUnitId, ship.units[0].id);
  assert.ok(!codes(result).some((code) => /SHIP|SEA/.test(code)), `${codes(result)}`);
});
