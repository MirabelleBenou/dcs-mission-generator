/** Two forces that wait for the players: whom they wait for, when they fire, and what becomes of them when something else is drawn. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { firstShotAtM, opensAtM } from '../../../src/engine/strength.js';
import { withWake } from '../../../src/engine/waiting.js';
import { flatland } from './flatland.js';
import { apply, blank, inSlot, named, orderWith, play, tables } from './mission_kit.js';

const [HINDS, PHANTOMS] = [{ type: 'Mi-24P', count: 4 }, { type: 'F-4E-45MC', count: 2 }];
const OF_1970 = { date: '1970-06-15' }, MECHANISED = { objective: { kind: 'mechanised' } };
const supportOf = (changes) => orderWith({ genre: 'support', ...changes });
const seeds = (count) => Array.from({ length: count }, (_, i) => `G${i}`);
const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const nearest = (a, b) => Math.min(...a.units.flatMap((one) => b.units.map((other) => metres(one, other))));
const fightsIn = (state) => runOperation({ state, terrain: null, tables }, 'list_triggers', {}).sentences
  .filter(({ recipe }) => recipe === 'fightWaits');
const locked = (state, ...names) => apply(state, names.map((name) => (
  { op: 'set_group', input: { groupId: named(state, name).id, locked: true } })), flatland);
const NOT_THIS_FIGHT = [{ genre: 'strike', objective: { kind: 'depot' } }, { genre: 'interdiction', objective: { kind: 'any' } },
  { genre: 'airDefence', objective: { kind: 'any' } }];

test('two forces that a padlock keeps go on waiting when something else is drawn, for whoever is still there', () => {
  seeds(2).forEach((seed) => NOT_THIS_FIGHT.forEach((next) => {
    const order = supportOf({ seed, players: { flights: [HINDS, { ...PHANTOMS, role: 'cap', crew: 'ai' }] } });
    const { after } = play(order, flatland), [was] = fightsIn(after), [hinds] = inSlot(after, 'flight1');
    assert.deepEqual(was.values.flights, [hinds.id]);
    const again = (held) => fightsIn(play({ ...order, ...next }, flatland, locked(after, ...held)).after);
    const pair = ({ values: { groupId, otherId, distanceM } }) => [groupId, otherId, distanceM];
    const [alone] = again(['OBJ-01']), [watched] = again(['OBJ-01', 'FRD-01', hinds.name]);
    assert.deepEqual([pair(alone), pair(watched)], [pair(was), pair(was)], next.genre);
    assert.equal(alone.values.flights, undefined, 'its flight has gone: any aircraft of the side wakes them');
    assert.deepEqual(watched.values.flights, [hinds.id], 'its flight is still there');
    assert.deepEqual(alone.problems, []);
  }));
});

test('held forces wait through any number of draws, and a fight that is drawn again waits once', () => {
  const order = supportOf({ seed: 'G2' }), { after } = play(order, flatland), held = locked(after, 'OBJ-01');
  const [strike, interdiction] = NOT_THIS_FIGHT.map((next) => ({ ...order, ...next }));
  const twice = play(interdiction, flatland, play(strike, flatland, held).after).after;
  assert.deepEqual([fightsIn(twice).length, Boolean(named(twice, 'FRD-01'))], [1, true]);
  assert.equal(fightsIn(play({ ...order, seed: 'other' }, flatland, held).after).length, 1);
  const freed = apply(held, [{ op: 'set_group', input: { groupId: named(held, 'OBJ-01').id, locked: false } }], flatland);
  assert.deepEqual(fightsIn(play(strike, flatland, freed).after), [], 'nobody holds them any more');
});

test('planes of players that open the way for helicopters count from the hour at which these should be there, and no sooner', () => {
  seeds(4).forEach((seed) => {
    const { after, result: { summary } } = play(supportOf({ seed, players: { flights: [HINDS, PHANTOMS] } }), flatland);
    const [{ values }] = fightsIn(after), [hinds, planes] = ['flight1', 'flight2'].map((slot) => inSlot(after, slot)[0]);
    const overS = hinds.route.find(({ name }) => name === 'OBJ').etaS;
    assert.deepEqual([values.flights, values.others], [[hinds.id], [planes.id]]);
    assert.ok(Math.abs(values.othersAfterS - overS) < 2, `${values.othersAfterS} ${overS}`);
    assert.ok(Math.min(...planes.route.map((p) => metres(p, summary.contact))) < values.othersM, 'their way goes through their zone');
  });
  const ofTheAi = play(supportOf({ seed: 'G0', players: { flights: [HINDS, { ...PHANTOMS, crew: 'ai', role: 'support' }] } }), flatland);
  assert.equal(fightsIn(ofTheAi.after)[0].values.others, undefined, 'the AI is there even when nobody plays');
});

test('when the hour of the team is put back, the planes count from the new one; an hour that somebody chose stays his', () => {
  const { after } = play(supportOf({ seed: 'G0', ...MECHANISED, players: { flights: [HINDS, PHANTOMS] } }), flatland);
  const [hinds] = inSlot(after, 'flight1'), [{ id: sentenceId, values }] = fightsIn(after);
  const later = (state) => apply(state, [{ op: 'set_start', input: { groupId: hinds.id, start: 'parkingCold', startS: 1800 } },
    { op: 'set_team_hour', input: { groupId: hinds.id } }], flatland);
  const movedS = later(after).meta.generator.summary.package.atS - after.meta.generator.summary.package.atS;
  assert.ok(movedS > 1700);
  assert.equal(fightsIn(later(after))[0].values.othersAfterS, values.othersAfterS + movedS);
  const chosen = apply(after, [{ op: 'set_trigger', input: { sentenceId, values: { othersAfterS: 5000 } } }], flatland);
  assert.equal(fightsIn(later(chosen))[0].values.othersAfterS, 5000);
});

/** By how much the first shot comes after the players, in seconds. */
const shotAfterS = ({ contact, flights }) => contact.atS - Math.min(...flights.map(({ overS }) => overS ?? Infinity));

/** A mission as the engine draws it: this rule is told here, and not by the judge that every other mission goes through. */
function drawnAlone(order) {
  const result = draw(order, { terrain: flatland, state: blank(), tables });
  return { result, after: apply(blank(), result.operations, flatland) };
}

test('tanks open with high explosive from where they wake: the first shot comes as the players arrive, and never minutes before', () => {
  const laws = seeds(8).flatMap((seed) => [{}, OF_1970, MECHANISED].flatMap((changes) => [HINDS, PHANTOMS].map((flight) => {
    const { after, result: { summary } } = drawnAlone(supportOf({ seed, ...changes, players: { flights: [flight] } }));
    const [foe, ours] = ['OBJ-01', 'FRD-01'].map((name) => named(after, name)), { waits } = summary.contact, lateS = shotAfterS(summary);
    const isInRange = nearest(foe, ours) < firstShotAtM(foe.units, ours.units, tables);
    assert.equal(Boolean(waits.isInRange), isInRange, seed);
    if (!isInRange) assert.ok(lateS > 60 && lateS < 240, `${seed}: ${lateS} s`);
    else assert.ok(lateS >= -90 && lateS <= 0, `${seed}: ${lateS} s`);
    if (isInRange) assert.ok(flight === HINDS ? waits.distanceM <= 4000 : waits.distanceM >= 9000, `${flight.type} ${waits.distanceM} m`);
    return isInRange;
  })));
  assert.ok(laws.includes(true) && laws.includes(false));
});

test('the range at which a type opens is in the table, with where it comes from, and only says when the first shot is fired', () => {
  const { types } = tables.groundRanges, isTank = ([, { family }]) => family === 'tank';
  Object.entries(tables.vehicles.types).filter(isTank).forEach(([type]) => {
    const { m, source, like } = types[type]?.opens ?? {};
    assert.ok(m >= 2000 && ['seen', 'base', 'assumed'].includes(source), type);
    if (source === 'assumed') assert.equal(types[like].opens.m, m, `${type} as ${like}`);
  });
  assert.deepEqual(['T-55', 'M-60', 'BMP-2', 'M-2 Bradley'].map((type) => types[type].opens.source), Array(4).fill('seen'));
  const opens = ['T-55', 'M-60', 'Chieftain_mk3', 'PT_76'].map((type) => firstShotAtM([{ type }], [{ type }], tables));
  assert.deepEqual(opens, [8000, 8000, 5000, 2000]);
  // with tanks that open at 3 km, the same mission is drawn: another sentence, another hour, and nothing else
  const near = Object.fromEntries(Object.entries(types).map(([type, row]) => (
    [type, row.opens ? { ...row, opens: { ...row.opens, m: Math.min(row.opens.m, 3000) } } : row])));
  const others = { ...tables, groundRanges: { ...tables.groundRanges, types: near } }, order = supportOf({ seed: 'G0', ...OF_1970 });
  const [far, close] = [tables, others].map((its) => draw(order, { terrain: flatland, state: blank(), tables: its }));
  const placed = ({ operations }) => JSON.parse(JSON.stringify(operations.filter(({ op, input }) => op !== 'set_generator'
    && input.recipe !== 'fightWaits'), (key, value) => (key === 'why' ? undefined : value)));
  assert.deepEqual(placed(close), placed(far));
  assert.ok(close.summary.contact.waits.drivesS >= 150 && far.summary.contact.waits.drivesS === 0);
});

test('a force of the user that stands, and has ours in range already, wakes as the flights arrive', () => {
  ['BMP-2', 'T-72B', 'T-55'].forEach((type) => {
    const pos = { x: 13000, y: 43000 }, units = Array.from({ length: 4 }, () => ({ type }));
    const state = apply(blank(), [{ op: 'add_group', input: { side: 'red', country: 'CJTF Red', units, pos } }], flatland);
    const { after, result: { summary } } = play(supportOf({ objective: { groupId: groups(state)[0].id } }), flatland, state);
    const lateS = shotAfterS(summary), [{ values }] = fightsIn(after);
    assert.equal(summary.contact.waits.isInRange, true, type);
    assert.ok(lateS >= -90 && lateS <= 0, `${type}: ${lateS} s`);
    assert.ok(values.distanceM <= 4000, `${type}: ${values.distanceM} m`);
  });
});

test('nobody is sent to a place from where neither of the two would ever fire', () => {
  [3, 9, 28, 30, 52].forEach((n) => {
    const { after } = play(supportOf({ seed: `N${n}`, ...MECHANISED }), flatland);
    const atTheEnd = (g) => ({ units: g.units.map((u) => ({ type: u.type, x: u.x + (g.route.at(-1) ?? g).x - g.x,
      y: u.y + (g.route.at(-1) ?? g).y - g.y })) });
    const pair = ['OBJ-01', 'FRD-01'].map((name) => named(after, name));
    const [comes, stands] = pair[0].route.length > 1 ? pair : pair.toReversed();
    const [a, b] = [comes, stands].map(atTheEnd), rangeM = opensAtM(b.units, a.units, tables);
    assert.ok(nearest(a, b) <= rangeM, `N${n}: ${Math.round(nearest(a, b))} m for ${rangeM}`);
  });
});

/** A flight goes straight to the objective, `turnedDeg` from where ours stand `apartM` in front of it: { leadS, passesM, distanceM }. */
function straightTo({ apartM, turnedDeg, kmh, drivesS = 0 }) {
  const along = (metres, deg) => ({ x: metres * Math.cos(deg * Math.PI / 180), y: metres * Math.sin(deg * Math.PI / 180) });
  const FAR_M = 80000, overS = 3600, ours = along(apartM, turnedDeg);
  const flight = { slot: 'flight1', kmh, overS, route: { key: 1, points: [along(FAR_M, 0), { x: 0, y: 0, name: 'OBJ' }] } };
  const scene = { base: along(FAR_M, 0), objective: { x: 0, y: 0, advance: {} },
    story: { contact: { ...ours, stance: 'holds', atS: 0, waits: { drivesS } } } };
  const world = { order: { side: 'blue' }, players: { kmh }, mission: { groups: [] } };
  const { distanceM } = withWake(world, scene, [flight]).story.contact.waits;
  const passesM = turnedDeg < 90 ? Math.abs(ours.y) : apartM;
  const entersM = ours.x + Math.sqrt(distanceM ** 2 - ours.y ** 2);
  return { leadS: entersM / (kmh / 3.6) - drivesS, passesM, distanceM };
}

test('whatever the side by which he comes, nobody wakes tanks more than a minute and a half before he is there, nor misses them', () => {
  for (const kmh of [160, 180, 250, 780]) for (const drivesS of [0, 40]) for (let apartM = 1500; apartM <= 2900; apartM += 100) {
    for (let turnedDeg = 0; turnedDeg <= 180; turnedDeg += 5) {
      const flown = { kmh, drivesS, apartM, turnedDeg }, { leadS, passesM, distanceM } = straightTo(flown), what = JSON.stringify(flown);
      assert.ok(leadS <= 90, `${what}: ${Math.round(leadS)} s before`);
      assert.ok(distanceM >= passesM + 250, `${what}: ${distanceM} m, and he passes at ${Math.round(passesM)}`);
    }
  }
});
