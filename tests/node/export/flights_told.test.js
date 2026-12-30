/** Where the flights start and come back to, by a name and never by a number, and what is left of them when there are too many to read. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withMeta } from '../../../src/core/state.js';
import { groups } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { dcsTexts } from '../../../src/export/in_dcs.js';
import { exportPackages } from '../../../src/export/packages.js';
import { exportWork } from '../../../src/export/work.js';
import { flatland } from '../engine/flatland.js';
import { apply, blank, orderWith, play } from '../engine/mission_kit.js';
import { assertSound } from './checks.js';
import { GOAL, HOME, ROUTE, defended } from './missions.js';

const linesOf = ({ sections }, id) => (sections.find((s) => s.id === id)?.lines ?? []).map(({ text }) => text.replaceAll('\u00a0', ' '));
const textOf = ({ sections }) => sections.flatMap(({ lines }) => lines.map(({ text }) => text)).join('\n');
const workOf = (state, options) => JSON.parse(exportWork(state, options).file.keys.briefing_state_v2);

test('a flight that attacks nothing arrives over the objective, and one that has weapons attacks it', () => {
  const said = (type) => {
    const players = { flights: [{ type, count: 2 }] }, objective = { near: { x: 60000, y: 20000 } };
    const { after } = play(orderWith({ sessionMin: 90, objective, players }), flatland);
    const [fr, en] = ['fr', 'en'].map((lang) => writeBriefing(after, { lang, terrain: flatland }));
    [fr, en].forEach((briefing) => assertSound(briefing, type));
    return [fr, en].map((briefing) => linesOf(briefing, 'execution').join('\n'));
  };
  const [[transport, inEnglish], [hind]] = ['C-130J-30', 'Mi-24P'].map(said);
  assert.match(transport, /de l’objectif : arrivée au cap \d{3}°/);
  assert.doesNotMatch(transport, /attaque/);
  assert.match(inEnglish, /of the objective: arrival on heading \d{3}°/);
  assert.match(hind, /de l’objectif : attaque au cap \d{3}°/);
});

test('a flight that leaves a FARP, on its pad or beside it, has its name on the way out and on the way back', () => {
  const sideOf = ({ name }) => (name === 'South' ? 'blue' : 'red'),
    sides = flatland.airfields.map((a) => ({ op: 'set_airbase', input: { airbaseId: a.id, side: sideOf(a) } })),
    flights = [
      { type: 'Mi-24P', count: 4 },
      { type: 'UH-1H', count: 2 },
    ],
    order = orderWith({ sessionMin: 90, objective: { near: { x: 60000, y: 20000 } }, players: { flights, farp: true } }),
    { after } = play(order, flatland, apply(blank(), sides, flatland));
  const [fr, en] = ['fr', 'en'].map((lang) => writeBriefing(after, { lang, terrain: flatland }));
  [fr, en].forEach((briefing) => assertSound(briefing, 'a forward pad'));
  const [out, , back] = linesOf(fr, 'execution');
  assert.match(out, /^FLT-01 : départ de FARP-01, cap/);
  assert.match(back, /^Retour à FARP-01 par WP4\./);
  assert.deepEqual(linesOf(fr, 'flights').slice(0, 2), [
    'FLT-01 : 4 Mi-24P, sur un plot de FARP-01, moteurs coupés.',
    'FLT-02 : 2 UH-1H, au sol à côté de FARP-01, moteurs coupés.',
  ]);
  const [away, , home] = linesOf(en, 'execution');
  assert.match(`${away} ${home}`, /take-off from FARP-01, .* Back to FARP-01 via WP4\./);
  assert.ok(linesOf(en, 'flights').includes('FLT-02: 2 UH-1H, on the ground beside FARP-01, engines off.'));
  assert.ok(linesOf(fr, 'timings').some((line) => /^FLT-02 : .* et arrivée à/.test(line)));
  // a pad that was given another name is still said to be one
  const pad = groups(after).find(({ units }) => units[0].type === 'FARP');
  const renamed = apply(after, [{ op: 'set_unit', input: { unitId: pad.units[0].id, name: 'Paris' } }], flatland);
  assert.match(linesOf(writeBriefing(renamed, { terrain: flatland }), 'execution')[0], /départ de FARP Paris,/);
});

test('a base that nobody can name is « un aérodrome »: its number is in no text', () => {
  const m = defended(),
    base = 98765;
  m.flight('blue', 'HIND 1', 'Mi-24P', 2, ROUTE, { base });
  m.flight('blue', 'EAGLE', 'F-15C', 2, [HOME, GOAL, HOME], { base, player: false, task: 'CAP' });
  for (const lang of ['fr', 'en'])
    for (const intel of ['known', 'exact', 'none']) {
      const briefing = writeBriefing(m.state, { lang, intel });
      assertSound(briefing, 'a base without a name');
      assert.ok(!textOf(briefing).includes(String(base)));
    }
  const ways = linesOf(writeBriefing(m.state), 'execution');
  assert.match(ways[0], /^HIND 1 : départ d’un aérodrome, cap/);
  assert.match(ways[2], /^Retour à l’aérodrome par WP4\./);
  assert.match(ways[3], /^EAGLE .* Départ d’un aérodrome\./);
  const [first] = Object.values(exportPackages(m.state).files[0].file.flights[0].route.points ?? {});
  assert.deepEqual([first?.airdromeId, first?.name], [base, 'BASE'], 'the readers of the file still have its number');
  assert.deepEqual(workOf(m.state).mission.farp, []);
});

const FLIGHTS = 40;
/** Forty flights, each by its own way, or all by the same one. */
function crowd(isScattered) {
  const m = defended(),
    wayOf = (i) => ROUTE.map((p, at) => ({ ...p, x: p.x + (at % 5 ? 70 * i : 0) })), // the first point and the last are the base
    ids = Array.from({ length: FLIGHTS }, (_, i) => {
      return m.flight('blue', `HIND ${i + 1}`, 'Mi-24P', 2, isScattered ? wayOf(i) : ROUTE, { base: 38 });
    });
  return { state: m.state, ids };
}
const flightsIn = (briefing) => new Set(textOf(briefing).match(/HIND \d+/g));

test('a briefing that nobody would read to the end tells twelve flights and counts the others', () => {
  const { state } = crowd(true);
  for (const lang of ['fr', 'en']) {
    const briefing = writeBriefing(state, { lang });
    assertSound(briefing, 'forty flights');
    assert.equal(flightsIn(briefing).size, 12);
    const { blueTask } = dcsTexts(state, { lang }),
      others = { fr: 'Et 28 autres vols de joueurs.', en: 'And 28 other flights of players.' }[lang];
    assert.ok(blueTask.length < 7000 && blueTask.includes(others), blueTask);
  }
  const same = writeBriefing(crowd(false).state);
  assert.equal(flightsIn(same).size, FLIGHTS, 'told in few lines, they are all there');
});

test('a flight that somebody wrote about is one of the twelve, and the file of Mission Plan has the way of each', () => {
  const { state, ids } = crowd(true),
    key = `fr.blue.flights.${ids.at(-1)}`,
    briefing = { [key]: { text: 'HIND 40 : en réserve.', from: '' } };
  const read = writeBriefing(withMeta(state, { briefing }));
  assert.equal(flightsIn(read).size, 12);
  assert.ok(linesOf(read, 'flights').includes('HIND 40 : en réserve.'));
  // fourteen of them are not cut to twelve: what somebody wrote is never lost without a word
  const many = Object.fromEntries(ids.slice(0, 14).map((id, i) => [`fr.blue.flights.${id}`, { text: `Note ${i}.`, from: '' }])),
    told = writeBriefing(withMeta(state, { briefing: many }), { everyLine: true });
  assert.equal(linesOf(told, 'flights').filter((line) => line.startsWith('Note')).length, 14);
  assert.ok(told.sections.every(({ lines }) => lines.every(({ gone }) => !gone)));
  assert.ok(linesOf(told, 'flights').includes('Et 26 autres vols de joueurs.'));
  const { phases, mission } = workOf(state);
  assert.deepEqual([phases.length, phases.every(({ execution }) => execution.length > 1)], [FLIGHTS, true]);
  assert.ok(mission.objectives.join('').length < 6000);
});
