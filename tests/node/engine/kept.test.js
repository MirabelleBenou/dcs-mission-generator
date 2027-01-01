/** Several flights when nobody goes over the objective, or when the route of one is its author's: everybody has his hours all the same. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups, tasksAt } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { teamOf } from '../../../src/core/team.js';
import { THEATRE, apply, inSlot, orderWith, play } from './mission_kit.js';
import { startMinAt } from './judge.js';
import { terrain as syria } from './theatre.js';

const DRAWS = Number(process.env.MG_DRAWS || 1);
const HINDS = { type: 'Mi-24P', count: 4 };
const byAi = (type, role) => ({ type, count: 2, crew: 'ai', role });
const FOUR = [HINDS, byAi('Mirage-F1CE', 'cap'), byAi('F-4E-45MC', 'strike'), byAi('F-16C_50', 'sead')];
const with4 = (changes = {}) => orderWith({ period: 'modern', sessionMin: 90, ...changes, players: { flights: FOUR, ...changes.players } });
const codes = ({ refused }) => refused.map((r) => r.code);
const teamIn = (state) => state.meta.generator.summary.package;
const told = (state) => writeBriefing(state, { terrain: syria }).sections.find((s) => s.id === 'team')?.lines.map((l) => l.text) ?? [];

/** The same flights, but that of a slot is the one that is there, with one of its points moved by its author. */
function withOwnRoute(order, slot, { index = 1, byM = 2500 } = {}) {
  const first = play(order, syria).after, [{ id, route }] = inSlot(first, slot), { x, y } = route[index];
  const state = apply(first, [{ op: 'move_waypoint', input: { groupId: id, index, to: { x: x + byM, y } } }], syria);
  const flights = order.players.flights.map((flight, i) => (slot === `flight${i + 1}` ? { groupId: id } : flight));
  return { state, id, order: { ...order, players: { flights } } };
}

test('patrols alone: who does what and when is told all the same, without an hour over the objective', () => {
  const flights = [byAi('F-15C', 'cap'), { type: 'Mirage-F1CE', count: 2, role: 'cap' }];
  const { after, result } = play(with4({ players: { flights } }), syria);
  assert.ok(codes(result).includes('NOBODY_TO_COVER'));
  assert.equal(teamIn(after).flights.length, 2);
  const team = teamOf(after, groups(after)), lines = told(after);
  assert.deepEqual([team.members.length, team.isOld, team.members.some(({ atS }) => atS !== null)], [2, false, false]);
  assert.equal(lines.filter((line) => /^FLT-/.test(line)).length, 2);
  assert.ok(!lines.some((line) => line.startsWith('Heure H')), lines.join());
  const alone = play(with4({ players: { flights: flights.slice(0, 1) } }), syria).after;
  assert.equal(teamIn(alone), undefined, 'one flight has nobody to share its hours with');
});

test('a flight that keeps the route of its author is told at the hours of that route, and nothing of it is changed', () => {
  for (let i = 0; i < 4 * DRAWS; i++) for (const slot of ['flight1', 'flight2', 'flight3', 'flight4']) {
    const mine = withOwnRoute(with4({ seed: `W${i}`, side: i % 2 ? 'red' : 'blue' }), slot, { index: i % 2 ? 1 : 2 });
    const { after, result } = play(mine.order, syria, mine.state); // the judge compares its route, and its hours with those that are told
    assert.ok(codes(result).includes('ROUTE_KEPT'));
    assert.equal(teamIn(after).flights.length, 4);
    const team = teamOf(after, groups(after));
    assert.deepEqual([team.members.length, team.isOld, team.members.some((m) => m.isOld)], [4, false, false]);
    assert.equal(told(after).filter((line) => /^FLT-/.test(line)).length, 4);
  }
});

test('when the only flight over the objective has the route of its author, the others are set by its hour', () => {
  // a battery is a group on any map, and stays the objective of the second draw
  const { state, order, id } = withOwnRoute(with4({ seed: 'W5', objective: { kind: 'artillery' } }), 'flight1');
  const over = groups(state).find((g) => g.id === id).route.find((p) => p.name === 'OBJ');
  const { after, result } = play({ ...order, objective: { groupId: state.meta.objective.group } }, syria, state);
  const { atS, flights } = teamIn(after);
  assert.ok(Math.abs(atS - over.etaS) <= 60 || codes(result).includes('KEPT_APART'), `${atS} ${over.etaS}`);
  const [hinds, cap, attack] = flights;
  assert.ok(cap.onStationS < attack.onStationS && attack.onStationS < atS && hinds.atS <= atS);
});

test('whoever is to strike and goes elsewhere is told so; an hour that leaves the engines out is told with them', () => {
  const first = with4({ seed: 'W6' }), { id } = inSlot(play(first, syria).after, 'flight1')[0];
  const state = play(first, syria).after, { route } = groups(state).find((g) => g.id === id);
  const way = [[20000, 0], [20000, 20000], [0, 20000]].map(([north, east], i) => (
    { pos: { x: route[0].x + north, y: route[0].y + east }, altM: 100, altRef: 'AGL', speedKmh: 180, name: `P${i}` }));
  const own = apply(state, [{ op: 'set_route', input: { groupId: id, points: way } }], syria);
  const { after, result } = play({ ...first, players: { flights: [{ groupId: id }, ...FOUR.slice(1)] } }, syria, own);
  assert.ok(codes(result).includes('KEPT_ELSEWHERE'));
  const [mine] = teamIn(after).flights;
  const enginesS = startMinAt(groups(after).find((g) => g.id === id), { after, terrain: syria }) * 60;
  assert.deepEqual([mine.startS, mine.takeOffS, mine.lateS, mine.atS], [0, enginesS, enginesS, undefined]);
  assert.equal(teamOf(after, groups(after)).members.find((m) => m.group.id === id).isOld, false);
});

test('an escort goes with a flight whose route is not ours', () => {
  const flights = [byAi('F-4E-45MC', 'strike'), byAi('F-15C', 'escort')];
  const { state, order, id } = withOwnRoute(with4({ seed: 'W7', players: { flights } }), 'flight1', { index: 2 });
  const { after } = play(order, syria, state), [escort] = inSlot(after, 'flight2');
  const escorts = escort.route.flatMap((_, i) => tasksAt(after, escort.id, i)).find(({ task }) => task === 'escort');
  assert.equal(escorts?.params.targetId, id);
});

/** A place to strike near, a base from where the fuel is enough, another from where it is not. */
const FUEL = { Syria: ['Hama', 'Shayrat', 'King Hussein Air College'], GermanyCW: ['Bindersleben', 'Frankfurt', 'Peenemunde'],
  Caucasus: ['Sukhumi-Babushara', 'Kutaisi', 'Anapa-Vityazevo'], PersianGulf: ['Al Ain Intl', 'Al Minhad AFB', 'Shiraz Intl'],
  Nevada: ['Tonopah', 'Tonopah Test Range', 'Laughlin'], Normandy: ['Merville Calonne', 'Amiens-Glisy', 'Lessay'] };

test('what flies longer than its fuel lets is said with the time that it waits', () => {
  const [town, near, far] = FUEL[THEATRE];
  const field = (name) => syria.airfields.find((a) => a.name === name);
  const fuelFrom = (name) => {
    const patrol = { ...byAi('MiG-21Bis', 'cap'), airfieldId: field(name).id }, { x, y } = field(town);
    const order = with4({ sessionMin: 180, seed: 'F1', players: { flights: [HINDS, patrol] }, objective: { near: { x: x + 25000, y } } });
    return play(order, syria).result.refused.find(({ code }) => code === 'BEYOND_FUEL')?.params;
  };
  assert.equal(fuelFrom(near), undefined);
  const { type, lengthM, rangeM } = fuelFrom(far);
  assert.ok(type === 'MiG-21Bis' && lengthM > rangeM, `${lengthM} ${rangeM}`);
});
