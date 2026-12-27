/** What the page says of a draw once somebody has moved something. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { before, test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { groups } from '../../../src/core/views.js';
import { distance } from '../../../src/core/geo.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { checksSummary, whyNotLooked } from '../../../src/ui/panels/checks.js';
import { targetName } from '../../../src/ui/names.js';
import { objectiveOf } from '../../../src/ui/titles.js';
import { reasonsNow, whyText } from '../../../src/ui/why.js';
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
});
