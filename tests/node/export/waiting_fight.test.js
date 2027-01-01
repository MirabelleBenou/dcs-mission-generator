/** Two forces that wait for the players: the page and the briefing say so first, and give no hour but that of flights that are on time. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { storyOf } from '../../../src/export/story.js';
import { flatland } from '../engine/flatland.js';
import { apply, blank, inSlot, named, orderWith, tables } from '../engine/mission_kit.js';

const TANKS = { date: '1970-06-15' }, CARRIERS = { objective: { kind: 'mechanised' } };
/** A close support as the engine draws it, which has its own judges. */
function supportOf(changes) {
  const order = orderWith({ genre: 'support', seed: 'G0', ...changes });
  return apply(blank(), draw(order, { terrain: flatland, state: blank(), tables }).operations, flatland);
}
const told = (state) => storyOf(state, groups(state), 'blue');
const overOf = (state) => inSlot(state, 'flight1')[0].route.find(({ name }) => name === 'OBJ').etaS;
const briefing = (state, lang) => writeBriefing(state, { lang, side: 'blue', terrain: flatland, intel: 'known' }).sections
  .find(({ id }) => id === 'situation').lines.map(({ text }) => text).join('\n').replace(/[\u00a0\u202f]/g, ' ');
const startLater = (state, seconds) => apply(state, [{ op: 'set_start', input: {
  groupId: inSlot(state, 'flight1')[0].id, start: 'parkingCold', startS: seconds } }], flatland);
const fightIn = (state) => runOperation({ state, terrain: null, tables }, 'list_triggers', {}).sentences
  .find(({ recipe }) => recipe === 'fightWaits');

test('the hour of the contact goes with that of the flight over the objective, as it is now', () => {
  for (const kind of [TANKS, CARRIERS]) {
    const drawn = supportOf(kind), later = startLater(drawn, 1800), { shotsAfterS } = drawn.meta.generator.summary.contact.waits;
    assert.ok(overOf(later) - overOf(drawn) > 1700);
    for (const state of [drawn, later]) assert.ok(Math.abs(told(state).atS - overOf(state) - shotsAfterS) < 2);
    const minuteIn = (state) => /vers (\d+) h ?(\d*)/.exec(briefing(state, 'fr')).slice(1).reduce((sum, n) => sum * 60 + Number(n), 0);
    assert.equal(minuteIn(later) - minuteIn(drawn), 30);
  }
});

test('the briefing says first that the fight waits for a flight; tanks that fire at once begin as it arrives', () => {
  const [carriers, tanks] = [CARRIERS, TANKS].map(supportOf);
  const onTime = /premiers tirs viennent environ 2 min après.*si les vols sont à l’heure/;
  assert.match(briefing(carriers, 'fr'), /^Le combat attend l’arrivée d’un vol/);
  assert.match(briefing(carriers, 'fr').split('\n')[0], onTime);
  assert.match(briefing(carriers, 'en'), /^The fight waits for a flight to arrive.*about 2 min after.*if the flights are on time/);
  assert.match(briefing(tanks, 'fr'), /^Le combat commence à l’arrivée des vols.*déjà à portée de tir.*si les vols sont à l’heure/);
  assert.match(briefing(tanks, 'en'), /^The fight begins as the flights arrive.*already in range.*if the flights are on time/);
  for (const state of [carriers, tanks]) assert.doesNotMatch(briefing(state, 'fr'), /contact est attendu/);
});

test('without flights, without the sentence or with another distance, no hour is promised', () => {
  const drawn = supportOf(CARRIERS), { id: sentenceId } = fightIn(drawn);
  const changed = (op, input) => told(apply(drawn, [{ op, input }], flatland));
  assert.deepEqual(changed('set_trigger', { sentenceId, values: { distanceM: 3000 } }).waits.afterS, null);
  const awake = changed('delete_trigger', { sentenceId });
  assert.deepEqual([awake.waits, awake.atS], [undefined, drawn.meta.generator.summary.contact.waits.drivesS]);
  const nobody = supportOf({ ...CARRIERS, players: { flights: [], expected: 4, kind: 'helicopter' } });
  assert.equal(told(nobody).atS, null);
  assert.match(briefing(nobody, 'fr'), /attend l’arrivée d’un vol.*environ 2 min après cette arrivée\.\n/);
});

test('each of the two forces says that it waits, and what it does then, never an hour that is not one', () => {
  const stances = ['G0', 'G1', 'G2', 'G3', 'G4', 'G5'].flatMap((seed) => [TANKS, CARRIERS].map((kind) => {
    const state = supportOf({ ...kind, seed }), { contact } = state.meta.generator.summary;
    const [foe, ours] = ['OBJ-01', 'FRD-01'].map((name) => named(state, name).meta.why.map(({ code }) => code));
    for (const codes of [foe, ours]) {
      assert.equal(codes.filter((code) => ['WAITS_FOR_PLAYERS', 'WAITS_IN_RANGE'].includes(code)).length, 1);
      assert.ok(!codes.includes('COMES_TO_OURS') && !codes.includes('COMES_TO_THEM'));
    }
    assert.deepEqual([foe.includes('THEN_COMES_TO_OURS'), ours.includes('THEN_GOES_TO_THEM')],
      [contact.stance === 'holds', contact.stance === 'advances']);
    return contact.stance;
  }));
  assert.equal(new Set(stances).size, 2);
});

test('the reasons say who is stronger than whom', () => {
  const [fr, en] = ['fr', 'en'].map((lang) => JSON.parse(readFileSync(`src/i18n/${lang}.json`, 'utf8'))['why.STRONGER']);
  assert.match(fr, /L’adversaire.*nos troupes/);
  assert.match(en, /enemy.*our troops/);
});

test('only troops that are weaker than the enemy are said not to hold for long', () => {
  const HOLDS = /elles ne tiendront pas longtemps/, sized = (enemy, friends) => supportOf({ ...CARRIERS, forces: { enemy, friends } });
  const [weaker, stronger] = [sized('medium', 'small'), sized('small', 'large')];
  assert.deepEqual([weaker, stronger].map((state) => state.meta.generator.summary.contact.ratio > 1), [true, false]);
  assert.match(briefing(weaker, 'fr'), HOLDS);
  assert.doesNotMatch(briefing(stronger, 'fr'), HOLDS);
  // somebody gave them more vehicles since
  const ours = named(weaker, 'FRD-01');
  const more = apply(weaker, Array.from({ length: 6 }, () => ({ op: 'add_unit', input: { groupId: ours.id } })), flatland);
  assert.doesNotMatch(briefing(more, 'fr'), HOLDS);
});
