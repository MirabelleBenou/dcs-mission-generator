/** What the briefing says of the men to take somewhere, of a crate to deliver, and of what the AI carries. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeBriefing } from '../../../src/export/briefing.js';
import { carriageOf } from '../../../src/core/carriage.js';
import { clock, groupById } from '../../../src/core/views.js';
import { tables } from '../core/helpers.js';
import { LEVELS } from '../../../src/export/picture.js';
import { storeWithTriggers, withTroops } from '../triggers/helpers.js';

const [FIRST, SECOND, LIFT, CRATE] = [15, 16, 17, 18],
  DROP = { x: 30000, y: 20000 };

/** The small mission with a helicopter of players on the ground beside the men. */
async function mission() {
  const kit = withTroops(await storeWithTriggers([])),
    who = { side: 'blue', country: 'CJTF Blue', type: 'UH-1H', count: 1, player: true, start: 'groundCold' };
  const { groupId: pilots } = kit.does('add_flight', { ...who, name: 'PILOTS', pos: { x: 21000, y: 13000 } });
  const linesOf = (options = {}) => {
    const { sections } = writeBriefing(kit.store.state, { lang: 'fr', side: 'blue', ...options });
    return Object.fromEntries(sections.map(({ id, lines }) => [id, lines.map(({ text }) => text.replaceAll(/[\u00a0\u202f]/g, ' '))]));
  };
  const taken = (more) => kit.does('carry_troops', { groupIds: [FIRST, SECOND], flightId: pilots, to: DROP, language: 'fr', ...more });
  return { ...kit, pilots, linesOf, taken };
}
const has = (lines, ...texts) =>
  texts.forEach((text) => assert.ok(lines.some((line) => line.includes(text)), `${text}\n${lines.join('\n')}`));

test('the players read who waits, where, what to do, how long to wait, and when it is done', async () => {
  const { linesOf, taken } = await mission();
  assert.ok(linesOf().objective.includes('Aucun objectif n’est désigné.'));
  taken();
  const { situation, objective, execution } = linesOf();
  has(situation, '16 fantassins, en 2 groupes, attendent un hélicoptère');
  assert.ok(![...situation, ...objective].some((line) => /aucun objectif/i.test(line)));
  has(objective, 'PILOTS : emmener 16 fantassins, en 2 groupes, jusqu’à la dépose');
  has(objective, 'à la marque « Prise » de la carte F10 et attendez 20 s');
  has(objective, 'Chaque appareil embarque 8 fantassins au plus (800 kg)',
    'à la marque « Dépose » de la carte F10 et attendez 15 s', '2 voyages');
  has(objective, 'une fois les 2 groupes à terre');
  has(execution, 'PILOTS : départ du sol, cap', 'vers la prise, à 3', 'vers la dépose, à 1');
  for (const intel of LEVELS) has(linesOf({ intel }).objective, 'emmener 16 fantassins');
  has(linesOf({ lang: 'en' }).objective, 'Land at the “Prise” mark on the F10 map and wait for 20 s');
});

test('the hours of the AI are those at which it is on the ground: the approach, and the time that the men take', async () => {
  const { does, store, linesOf } = await mission();
  const flight = { type: 'Mi-8MT', count: 1, player: false },
    { flightId } = does('carry_troops', { groupIds: [FIRST, SECOND], flight, to: DROP, menEach: 24, language: 'fr' });
  const startS = clock(store.state).startS,
    [, pick, drop] = groupById(store.state, flightId).route,
    told = (etaS) => new Date((startS + etaS) * 1000).toISOString().slice(11, 16).replace(/^0?(\d+):(\d+)$/, '$1 h $2');
  // 16 men: a minute to come down, 112 s to climb aboard, and a minute again
  const { fromS, toS } = carriageOf(store.state, tables, FIRST).hours;
  assert.deepEqual([Math.round(fromS - pick.etaS), Math.round(toS - drop.etaS)], [60, 232]);
  const all = Object.values(linesOf()).flat().join('\n');
  assert.ok(all.includes(told(fromS)), `${told(fromS)}\n${all}`);
});

test('the settings of the sentence are those of the briefing: the wait, the marks, how many groups make a success', async () => {
  const { linesOf, taken, does } = await mission(),
    { sentenceId } = taken();
  does('set_trigger', { sentenceId, values: { boardS: 45, enough: 1, fromMark: null } });
  const { objective } = linesOf();
  has(objective, 'Posez-vous à la prise et attendez 45 s', 'une fois un groupe sur 2 à terre');
});

test('the route that is offered has its two points, and the hours are told once', async () => {
  const { linesOf, taken, does, pilots } = await mission();
  taken();
  const at = (pos, name, afterIndex) => does('add_waypoint', { groupId: pilots, afterIndex, point: { pos, name } });
  at({ x: 20100, y: 10050 }, 'PRISE', 0);
  at(DROP, 'DÉPOSE', 1);
  const { execution, timings } = linesOf();
  has(execution, 'PILOTS : départ du sol, cap', 'par PRISE', 'La route s’arrête à DÉPOSE');
  const [hours] = timings.filter((line) => line.startsWith('PILOTS'));
  assert.match(hours, /^PILOTS : prise à 8 h 0\d et dépose à 8 h \d\d\.$/);
});

test('a crate is told with what it weighs, where it goes, and how near', async () => {
  const { linesOf, does } = await mission();
  const values = { loadId: CRATE, to: { x: 26000, y: 12000 }, toMark: 'Livraison', distanceM: 150 };
  const { sentenceId } = does('add_trigger', { recipe: 'loadDelivered', values });
  const { situation, objective } = linesOf();
  has(situation, 'Une charge attend un hélicoptère', 'Caisses de munitions, 1 500 kg');
  has(objective, 'Livrer une charge à l’élingue', 'à moins de 150 m de la marque « Livraison » de la carte F10', 'décrochée là');
  does('set_trigger', { sentenceId, values: { toMark: null } });
  has(linesOf().objective, 'à moins de 150 m de cet endroit');
  has(linesOf({ lang: 'en' }).objective, 'Ammunition crates, 1,500 kg');
});

test('what the AI carries is told with the AI, and is what the mission is about when there is nothing else', async () => {
  const { linesOf, taken } = await mission();
  taken({ flightId: LIFT });
  const { situation, objective, execution } = linesOf();
  has(situation, '16 fantassins, en 2 groupes, attendent un hélicoptère');
  assert.deepEqual(objective.length, 1);
  has(objective, 'LIFT, vol de l’IA, emmène 16 fantassins, en 2 groupes, jusqu’à la dépose');
  has(execution, 'LIFT (2 UH-1H, IA) prend 16 fantassins', 'et les dépose');
  assert.ok(!execution.some((line) => line.includes('fait du transport')));
});

test('with an objective, the transport comes after it; and the other side reads nothing of it', async () => {
  const { linesOf, taken, does } = await mission();
  taken();
  does('set_objective', { groupId: 4 });
  const { situation, objective } = linesOf();
  assert.ok(objective.findIndex((line) => line.startsWith('PILOTS')) > 0);
  has(situation, '16 fantassins');
  assert.ok(!situation.some((line) => line.startsWith('Force amie') && line.includes('8 fantassins')));
  for (const intel of LEVELS) {
    const all = Object.values(linesOf({ side: 'red', intel })).flat().join('\n');
    assert.doesNotMatch(all, /Prise|Dépose|dépose|PILOTS : emmener|attendent un hélicoptère/);
  }
});
