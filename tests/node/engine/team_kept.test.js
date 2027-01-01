/** A team whose flights somebody changed is still that team at the next draw, and what is told of a flight that keeps its route is true. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { groups, tasksAt } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { pictureOf } from '../../../src/export/picture.js';
import { THEATRE, apply, inSlot, orderWith, play, tables } from './mission_kit.js';
import { terrain as syria } from './theatre.js';

const HINDS = { type: 'Mi-24P', count: 4 };
const byAi = (type, role) => ({ type, count: 2, crew: 'ai', ...(role && { role }) });
const byPlayers = (type, role) => ({ type, count: 2, role });
const FOUR = [HINDS, byAi('Mirage-F1CE', 'cap'), byAi('F-4E-45MC', 'strike'), byAi('F-16C_50', 'sead')];
const GENRES = ['strike', 'support', 'interdiction', 'airDefence'];
const orderOf = (flights, changes = {}) => orderWith({ period: 'modern', sessionMin: 90, ...changes, players: { flights } });
const codes = ({ refused }) => refused.map((r) => r.code);
const teamIn = (state) => state.meta.generator.summary.package;
const flightsIn = (state) => groups(state).filter((g) => g.meta?.role === 'flight');
const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const ATTACKS = ['attackGroup', 'bombPoint', 'engageGroup'];
const attacks = (state, g) => g.route.some((_, i) => tasksAt(state, g.id, i).some(({ task }) => ATTACKS.includes(task)));
/** The order for the next draw: the page only names the flights that are there. */
const again = (state, order, seed, changes = {}) => ({ ...order, seed, ...changes,
  players: { flights: order.players.flights.map((_, i) => ({ groupId: inSlot(state, `flight${i + 1}`)[0].id })) } });

const TEAMS = {
  'planes of players': [byPlayers('F-4E-45MC', 'strike'), byPlayers('F-16C_50', 'sead')],
  'planes of the AI': [byAi('F-4E-45MC', 'strike'), byAi('F-16C_50', 'sead')],
  'one flight of the AI': [byAi('F-4E-45MC', 'strike')],
  'helicopters of players and of the AI': [HINDS, byAi('Mi-24P')],
};
for (const [name, flights] of Object.entries(TEAMS)) test(`${name}, all of them changed, still work together at the next draw`, () => {
  for (const [i, genre] of GENRES.entries()) {
    const order = orderOf(flights, { genre, seed: `D${i}` }), first = play(order, syria).after;
    const changes = flightsIn(first).map((g) => ({ op: 'set_group', input: { groupId: g.id, name: `Perso ${g.name}` } }));
    const touched = apply(first, changes, syria), { after, result } = play(again(touched, order, `D${i}b`), syria, touched);
    const [was, is] = [first, after].map((state) => teamIn(state).flights.map(({ role, crew }) => `${role} ${crew}`));
    assert.deepEqual(is, was);
    if (codes(result).some((code) => ['AI_CANNOT_STRIKE', 'AI_CANNOT_ATTACK', 'NO_RADAR_TO_HUNT'].includes(code))) continue;
    flightsIn(after).filter((g) => !g.players).forEach((g) => assert.ok(attacks(after, g), `${genre}: ${g.name} attacks`));
  }
});

test('a flight that keeps its route and goes elsewhere is not told on station where it lands', () => {
  for (let i = 0; i < 8; i++) for (const slot of ['flight3', 'flight4']) {
    const order = orderOf(FOUR, { seed: `L${i}`, genre: GENRES[i % 4] }), first = play(order, syria).after;
    const [{ id, name }] = inSlot(first, slot);
    const held = apply(first, [{ op: 'lock_groups', input: { groupIds: [id], locked: true } }], syria);
    const { after } = play(again(held, order, `L${i}b`), syria, held), { route } = groups(after).find((g) => g.id === id);
    const told = teamIn(after).flights.find((f) => f.name === name);
    assert.ok(told.onStationS < route.at(-1).etaS - 60 && told.untilS < route.at(-1).etaS - 60, `L${i} ${slot}`);
  }
});

test('when the only flight over the objective has an hour of its own, the others are set by it, and a short session is said', () => {
  let short = 0;
  for (let i = 0; i < 16; i++) {
    const order = orderOf(FOUR, { seed: `H${i}`, genre: GENRES[i % 4], sessionMin: 60 }), first = play(order, syria).after;
    const [{ id }] = inSlot(first, 'flight1'), store = createStore(first, { terrain: syria, tables });
    // where the last route cannot be flown from so late, the page refuses the hour
    if (!store.run('set_start', { groupId: id, start: 'parkingCold', startS: 900 }).ok) continue;
    const { after, result } = play(again(store.state, order, `H${i}b`), syria, store.state), { atS, flights } = teamIn(after);
    assert.equal(flights.find((f) => f.slot === 'flight1').atS, atS, `H${i}: somebody is over the objective at H`);
    assert.ok(!codes(result).includes('OWN_HOUR'), 'nobody goes without it');
    const { route } = groups(after).find((g) => g.id === id), over = route.findIndex((p) => p.name === 'OBJ');
    const backS = route.slice(over + 1).reduce((sum, p, k) => sum + metres(route[over + k], p), 0) / 1000 / 180 * 3600;
    // fifteen minutes over the objective, then home
    if (atS + 900 + backS <= 62 * 60) continue;
    assert.ok(['TOO_SHORT_TOGETHER', 'TOO_FAR_FOR_SESSION'].some((code) => codes(result).includes(code)), `H${i}: ${codes(result)}`);
    short++;
  }
  assert.ok(short > 3, `${short} of them`);
});

test('a hidden site is not shown by the route of a flight that kept it as its target', () => {
  let seen = 0;
  for (let i = 0; i < 12; i++) {
    const flights = [HINDS, ...['cap', 'strike', 'sead'].map((role, k) => byPlayers(FOUR[k + 1].type, role))];
    const order = orderOf(flights, { seed: `S${i}`, difficulty: 'hard' }), first = play(order, syria).after;
    const aim = teamIn(first).flights.find((f) => f.slot === 'flight3').targetId, [{ id, route: [, point] }] = inSlot(first, 'flight3');
    if (!aim) continue;
    const kept = apply(first, [{ op: 'lock_groups', input: { groupIds: [aim], locked: true } },
      { op: 'move_waypoint', input: { groupId: id, index: 1, to: { x: point.x + 4000, y: point.y } } }], syria);
    const { after } = play(again(kept, order, `S${i}b`), syria, kept);
    assert.equal(teamIn(after).flights.find((f) => f.slot === 'flight3').targetId, aim);
    const { picture } = pictureOf(after, { intel: 'none', side: 'blue', terrain: syria }), place = groups(after).find((g) => g.id === aim);
    const shown = picture.flights.find((f) => f.id === id).route, flown = groups(after).find((g) => g.id === id).route;
    const over = flown.findIndex((p) => p.name === 'TGT');
    assert.ok(metres(flown[over], place) < 1000, `S${i}: its route leads there`);
    assert.ok(metres(shown[over], flown[over]) > 1, `S${i}: and the point over it is told as vaguely as the rest`);
    seen++;
  }
  assert.ok(seen > 2);
});

/** Nevada and Normandy are 450 km from one end to the other: planes reach the middle from almost any airfield, and few are too far. */
const isWide = { skip: ['Nevada', 'Normandy'].includes(THEATRE) && `almost every airfield of ${THEATRE} is within reach` };
test('an airfield given to the enemy too far from a flight that stays costs a sentence, and not the mission', isWide, () => {
  let said = 0;
  // where a front line parts the sides, the objective is beyond it all the same, and only the airfield is told
  const code = tables.theatres.theatres[THEATRE].front ? 'AIRFIELDS_ACROSS_THE_LINE' : 'ENEMY_BASES_TOO_FAR';
  for (const [i, genre] of [...GENRES, ...GENRES].entries()) {
    const order = orderOf(FOUR, { seed: `X${i}`, genre }), first = play(order, syria).after, { objective } = first.meta.generator.summary;
    // one of the two farthest that the map has: where it has few, the eighth is no longer far
    const far = syria.airfields.filter((a) => a.runways.length).toSorted((a, b) => metres(b, objective) - metres(a, objective))[i % 2];
    const [{ id }] = inSlot(first, 'flight1');
    const held = apply(first, [{ op: 'set_airbase', input: { airbaseId: far.id, side: 'red' } },
      { op: 'lock_groups', input: { groupIds: [id], locked: true } }], syria);
    const { result } = play(again(held, order, `X${i}b`), syria, held);
    assert.ok(result.summary, `${genre}: ${codes(result)}`);
    if (codes(result).includes(code)) said++;
  }
  assert.ok(said > 3, `${said} times`);
});

test('the hours of a patrol alone leave time for the engines, and the briefing says how much', () => {
  const { after } = play(orderOf([byPlayers('Mirage-F1CE', 'cap')], { seed: 'Q1' }), syria);
  const lines = writeBriefing(after, { lang: 'fr', terrain: syria }).sections.find((s) => s.id === 'timings').lines.map((l) => l.text);
  assert.ok(lines.some((line) => /laissent au moins 1[5-9]\smin pour la mise en route/.test(line)), lines.join('\n'));
});
