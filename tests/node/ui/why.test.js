/** What the page says of a draw once somebody has moved something. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { before, test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { timesOf } from '../../../src/core/session.js';
import { groups } from '../../../src/core/views.js';
import { distance } from '../../../src/core/geo.js';
import { draw } from '../../../src/engine/draw.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { checksSummary, whyNotLooked } from '../../../src/ui/panels/checks.js';
import { written } from '../../../src/ui/refusals.js';
import { targetName } from '../../../src/ui/names.js';
import { objectiveOf } from '../../../src/ui/titles.js';
import { asItStands, isPast, reasonsNow, whyText } from '../../../src/ui/why.js';
import { EVERYTHING, blank, orderWith, play } from '../engine/mission_kit.js';

const tables = loadTables(), texts = JSON.parse(fs.readFileSync('src/i18n/fr.json', 'utf8'));
let terrain;

before(async () => {
  useLanguage('fr', texts);
  const { file } = JSON.parse(fs.readFileSync('data/terrain/index.json', 'utf8')).Syria;
  terrain = await openTerrain(new Uint8Array(fs.readFileSync(`data/terrain/${file}`)));
});

/** A mission of the generator with a convoy, and its objective a site of vehicles that can be moved. */
function drawn() {
  for (const seed of 'ABCDEFGHIJ') {
    const { after } = play(orderWith({ seed, objective: { kind: 'artillery' }, extras: EVERYTHING }), terrain, blank());
    const store = createStore(after, { terrain, tables }), convoy = groups(after).find(({ meta }) => says(meta.why, 'DRIVES_TO_OBJECTIVE'));
    if (convoy) return { store, convoy: () => groups(store.state).find(({ id }) => id === convoy.id) };
  }
  throw new Error('no draw has a convoy');
}

const says = (reasons, code) => reasons?.find(reason => reason.code === code);
const ofDraw = store => reasonsNow(store, null, store.state.meta.generator.summary.objective.why);
const ofGroup = (store, group) => reasonsNow(store, group, group.meta.why);

/** Somewhere at least this far where the vehicles can stand. */
function move(store, id, metres) {
  for (let deg = 0; deg < 360; deg += 10)
    for (const more of [0, 500, 1000, 2000])
      if (store.run('move_objects', { refs: [{ kind: 'group', id }], byBearingDeg: deg, byDistanceM: metres + more }).ok) return;
  throw new Error('nowhere to go');
}

test('what the draw said stays to the letter as long as nothing has moved', () => {
  const { store, convoy } = drawn(), then = reasons => reasons.map(({ code, params }) => ({ code, params, old: false }));
  assert.deepEqual(ofDraw(store), then(store.state.meta.generator.summary.objective.why));
  assert.deepEqual(ofGroup(store, convoy()), then(convoy().meta.why));
});

test('an objective that drives has not moved because it starts elsewhere; its reasons date from the draw once somebody moves it', () => {
  for (const genre of ['support', 'interdiction']) {
    const { result, after } = ['A', 'B', 'C', 'D', 'E', 'F'].map(seed => play(orderWith({ genre, seed, side: 'blue' }), terrain, blank()))
      .find(({ result: { summary } }) => summary?.start && summary.contact?.stance !== 'advances');
    const store = createStore(after, { terrain, tables }), { why } = result.summary.objective;
    assert.deepEqual(ofDraw(store), why.map(({ code, params }) => ({ code, params: params ?? {}, old: false })), genre);
    move(store, store.state.meta.objective.group, 6000);
    assert.ok(ofDraw(store).some(({ old }) => old), genre);
  }
});

test('when the objective moves, its distances are measured again, and the rest dates from the draw', () => {
  const { store } = drawn(), was = ofDraw(store);
  move(store, store.state.meta.objective.group, 6000);
  const now = ofDraw(store), goal = objectiveOf(store.state), { base } = store.state.meta.generator.summary;
  const flight = says(now, 'FLIGHT_FROM_BASE');
  assert.ok(Math.abs(flight.params.distanceM - distance(base, goal)) < 1 && !flight.old);
  assert.notEqual(Math.round(flight.params.distanceM), says(was, 'FLIGHT_FROM_BASE').params.distanceM);
  const { place, distanceM } = says(now, 'NEAR_PLACE').params;
  assert.ok([...terrain.towns, ...terrain.airfields].some(p => p.name === place && Math.abs(distance(p, goal) - distanceM) < 1));
  for (const { code, old } of now) if (['ROAD_NEARBY', 'HIGH_GROUND'].includes(code)) assert.ok(old, code);
});

test('a convoy that no longer goes to the objective does not say so', () => {
  const { store, convoy } = drawn();
  assert.ok(says(ofGroup(store, convoy()), 'DRIVES_TO_OBJECTIVE'));
  move(store, store.state.meta.objective.group, 15000);
  const now = ofGroup(store, convoy());
  assert.equal(says(now, 'DRIVES_TO_OBJECTIVE'), undefined);
  assert.ok(Math.abs(says(now, 'FROM_OBJECTIVE').params.distanceM - distance(objectiveOf(store.state), convoy())) < 1);
});

test('a group that was locked is measured from the objective of the next draw', () => {
  const { store, convoy } = drawn(), { id, meta: { why } } = convoy(), goal = objectiveOf(store.state);
  assert.ok(store.run('set_group', { groupId: id, locked: true }).ok);
  assert.deepEqual(ofGroup(store, convoy()).filter(({ old }) => old), [], 'it is still where its draw put it');
  const next = [...'KLMNOPQRST'].map(seed => play(orderWith({ seed, objective: { kind: 'depot' } }), terrain, store.state));
  const { after } = next.find(({ result, after: state }) => result.summary && distance(objectiveOf(state), goal) > 30000);
  const kept = groups(after).find(group => group.id === id), said = reasonsNow({ state: after, terrain }, kept, why);
  assert.ok(Math.abs(says(said, 'FROM_OBJECTIVE').params.distanceM - distance(objectiveOf(after), kept)) < 1);
  assert.ok(says(said, 'ON_THE_ROAD').old);
});

test('no group of a draw that nobody touched has a reason of another time, and each says its own heading', () => {
  let turned = 0;
  for (const [kind, seed] of ['samSite', 'depot', 'artillery'].flatMap(name => ['whole', 'again', 'third'].map(seed => [name, seed]))) {
    const { after } = play(orderWith({ seed, difficulty: 'hard', objective: { kind }, extras: EVERYTHING }), terrain, blank());
    for (const group of groups(after).filter(({ meta }) => meta?.why)) {
      const now = reasonsNow({ state: after, terrain }, group, group.meta.why), facing = says(now, 'FACES_PLAYERS');
      assert.ok(now.every(({ old }) => !old), `${kind}: ${group.name}`);
      if (!facing) continue;
      assert.equal(facing.params.headingDeg, group.headingDeg);
      turned += Math.round(group.headingDeg) !== says(group.meta.why, 'FACES_PLAYERS').params.headingDeg;
    }
  }
  assert.ok(turned > 0, 'no vehicle was turned from its front: nothing was tried');
});

test('a way under fire says whether the objective is counted: the check leaves it aside, the sheet of the flight does not', () => {
  assert.match(texts['check.ROUTE_UNDER_FIRE'], /hors de l’objectif/);
  assert.match(whyText({ code: 'ROUTE_UNDER_FIRE', params: { distanceM: 20000 } }), /^Passe 20 km sous le feu, objectif compris$/);
});

test('a place takes the right « de »', () => {
  const theatres = { theatres: { Here: { airports: { 1: 'Al Qusayr' } } } };
  assert.equal(targetName({ kind: 'runway', airfieldId: 1 }, { theatres }, 'Here'), 'Piste d’Al Qusayr');
  assert.match(whyText({ code: 'OTHER_BASE', params: { wanted: 'Hama', base: 'An Nasiriyah' } }), /départ d’An Nasiriyah$/);
  assert.match(whyText({ code: 'NEAR_PLACE', params: { place: 'Yabroud', distanceM: 3000, headingDeg: 0 } }), /de Yabroud$/);
});

test('a number says one or several, and a type that nobody knows says its name', () => {
  const [good, toSee] = ['good', 'toSee'].map(state => ({ state }));
  assert.equal(checksSummary([good, toSee, toSee]), '1 bon, 2 à voir');
  assert.equal(checksSummary([good, good, toSee]), '2 bons, 1 à voir');
  assert.match(whyNotLooked('unknownType', { types: ['T-55'] }), /T-55\.$/);
  assert.equal(whyNotLooked('noPlayers'), 'Aucun vol de joueurs.');
  const since = whyNotLooked('unknownType', { types: ['UH-60A'] }, 'TOO_RECENT').replace(/\u202f/g, ' ');
  assert.equal(since, 'Nous ne savons pas depuis quand sert : UH-60A.');
  // a ship is called by its name, not by that of DCS
  assert.equal(written({ ship: 'KUZNECOW', types: ['KUZNECOW'] }).ship, 'Amiral Kouznetsov');
  assert.equal(written({ ship: 'KUZNECOW', types: ['KUZNECOW'] }).types, 'Amiral Kouznetsov');
});

test('the way of a flight takes as long before and after somebody has touched it, and what is waited is said apart', () => {
  const flights = [{ type: 'Mi-24P', count: 4, role: 'strike' }, { type: 'F-4E-45MC', count: 2, role: 'strike', crew: 'ai' },
    { type: 'Mirage-F1CE', count: 2, role: 'cap', crew: 'ai' }];
  const waited = new Set();
  for (const [seed, players] of [['A', { flights }], ['B', { flights }], ['C', undefined], ['D', undefined]]) {
    const { after } = play(orderWith({ seed, sessionMin: 90, ...(players && { players }) }), terrain, blank());
    const store = createStore(after, { terrain, tables }), all = groups(after).filter(({ meta }) => says(meta?.why, 'ROUTE'));
    assert.ok(all.length, seed);
    for (const { id, name, frequencyMhz, meta } of all) {
      const ways = () => says(ofGroup(store, groups(store.state).find(group => group.id === id)), 'ROUTE'), before = ways();
      const { lengthM, minutes } = says(meta.why, 'ROUTE').params;
      assert.ok(Math.abs(before.params.minutes - minutes) <= 1, `${seed} ${name}: ${before.params.minutes} min, drawn as ${minutes}`);
      assert.ok(Math.abs(before.params.lengthM - lengthM) <= 200, `${seed} ${name}: ${before.params.lengthM} m, drawn as ${lengthM}`);
      assert.ok(store.run('set_group', { groupId: id, frequencyMhz: frequencyMhz + .5 }).ok);
      assert.deepEqual(ways(), before, `${seed} ${name}`);
      if (before.params.groundMin) waited.add('ground');
      if (before.params.airMin) waited.add('air');
    }
  }
  assert.deepEqual([...waited].sort(), ['air', 'ground']);
});

test('106 km at 180 km/h take 35 minutes, whatever is waited before; the sentence tells one from the other', () => {
  const at = (km, etaS, more) => ({ x: km * 1000, y: 0, speedKmh: 180, etaS, speedLocked: true, ...more });
  const start = at(0, 0, { type: 'parkingCold', timeLocked: true }), end = at(106.2, 3184), said = params => whyText({ code: 'ROUTE',
    params: { lengthM: 106200, minutes: params.flownMin, ...params } }).replaceAll('\u00a0', ' ');
  const straight = timesOf([start, at(28, 560), { ...end, etaS: 2124 }]);
  assert.deepEqual(straight, { flownMin: 35, groundMin: 0, airMin: 0 });
  assert.equal(said(straight), 'Route de 106 km, 35 min de vol');
  const late = timesOf([start, at(28, 1620, { timeLocked: true, speedLocked: false }), end]);
  assert.deepEqual(late, { flownMin: 35, groundMin: 18, airMin: 0 });
  assert.equal(said(late), 'Route de 106 km, 35 min de vol, après 18 min au sol');
  // the DCS editor makes the speed out of the hour: nobody flies at 62 km/h to be on time
  assert.deepEqual(timesOf([start, at(28, 1620, { timeLocked: true, speedLocked: false, speedKmh: 62 }), end]), late);
  const held = timesOf([start, at(28, 560), at(38, 760 + 1200, { timeLocked: true }), at(106.2, 3324)]);
  assert.deepEqual(held, { flownMin: 35, groundMin: 0, airMin: 20 });
  assert.equal(said(held), 'Route de 106 km, 35 min de vol, plus 20 min d’attente en l’air');
});

test('how strong two forces were dates from the draw once somebody gave vehicles to one of them, and warns of nothing', () => {
  const order = orderWith({ genre: 'support', seed: 'A', forces: { enemy: 'large' } }), { after } = play(order, terrain, blank());
  const store = createStore(after, { terrain, tables }), crushed = { role: 'objective', code: 'FORCE_CRUSHED' };
  assert.deepEqual([says(ofDraw(store), 'STRONGER').old, isPast(store.state, crushed)], [false, false]);
  const { friendsId } = after.meta.generator.summary.success;
  assert.ok(store.run('add_unit', { groupId: friendsId }).ok);
  assert.deepEqual([says(ofDraw(store), 'STRONGER').old, isPast(store.state, crushed)], [true, true]);
  assert.equal(isPast(store.state, { code: 'MAY_NOT_SEE' }), false);
});

/** A close support over Syria: its store, and what the draw said of the hour of the fight, as it stands now. */
function fightOf(fight, flights) {
  const order = orderWith({ genre: 'support', seed: 'A', fight, players: { flights } });
  const { operations, summary, refused } = draw(order, { terrain, state: blank(), tables });
  const store = createStore(blank(), { terrain, tables });
  assert.ok(store.run('apply_batch', { label: 'test', operations }).ok);
  const run = (op, input) => assert.ok(store.run(op, input).ok, op);
  const sentence = () => store.run('list_triggers', {}).sentences.find(({ recipe }) => recipe === 'fightWaits');
  return { store, run, sentence, success: store.state.meta.generator.summary.success, summary,
    now: code => asItStands(store.state, refused.find(one => one.code === code)), drawn: code => refused.find(one => one.code === code),
    old: code => [...ofDraw(store), ...groups(store.state).filter(({ meta }) => meta.slot === 'friends')
      .flatMap(group => ofGroup(store, group))].filter(one => one.code.startsWith(code)).map(one => one.old) };
}

test('the minutes that the flights have, and how near they wake the two forces, are past once the sentence says another distance', () => {
  const PLANES = [{ type: 'F-4E-45MC', count: 2 }], ask = () => fightOf({ starts: 'before', minutes: 10 }, PLANES);
  const { run, sentence, now, drawn: said, old } = ask();
  assert.equal(now('FIGHT_NOT_SO_SOON'), said('FIGHT_NOT_SO_SOON'));
  assert.deepEqual(new Set(old('WAITS_')), new Set([false]));
  const { id, values } = sentence();
  run('set_trigger', { sentenceId: id, values: { ...values, distanceM: values.distanceM - 20000 } });
  assert.equal(now('FIGHT_NOT_SO_SOON'), null);
  assert.deepEqual(new Set(old('WAITS_')), new Set([true]));
  const other = ask();
  other.run('delete_trigger', { sentenceId: other.sentence().id });
  assert.deepEqual([other.now('FIGHT_NOT_SO_SOON'), new Set(other.old('WAITS_'))], [null, new Set([true])]);
});

test('how late the flights come after a fight that waits for nobody follows their hour, and goes when somebody makes it wait', () => {
  const HINDS = { type: 'Mi-24P', count: 2 }, GONE = 'FRIENDS_GONE';
  const parties = [[HINDS], [HINDS, { type: 'F-4E-45MC', count: 2 }], [HINDS, { type: 'Mirage-F1CE', count: 2, role: 'cap', crew: 'ai' }]];
  for (const flights of parties) {
    const { store, run, now, drawn: said, success, old } = fightOf({ starts: 'atOnce' }, flights);
    assert.equal(now(GONE), said(GONE), 'nobody has touched anything');
    const inFlight = groups(store.state).filter(({ meta }) => meta.role === 'flight');
    for (const { id } of inFlight) run('set_start', { groupId: id, start: 'parkingCold', startS: 5400 });
    assert.ok(now(GONE).params.minutes > said(GONE).params.minutes + 45, `${now(GONE).params.minutes} ${said(GONE).params.minutes}`);
    run('add_trigger', { recipe: 'fightWaits', values: { groupId: success.groupId, otherId: success.friendsId, distanceM: 8000,
      side: 'blue' } });
    assert.equal(now(GONE), null);
    assert.ok(old('COMES_TO_').every(Boolean));
  }
});
