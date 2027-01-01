/** « Mets un peu de vie sur la base »: one operation for the assistant, one line on the card, one line in what he reads. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLife, lifeOf } from '../../../../src/core/life.js';
import { groups } from '../../../../src/core/views.js';
import { proposalOf } from '../../../../src/ui/assistant/changes.js';
import { missionSummary } from '../../../../src/ui/assistant/summary.js';
import { blankDraft, change, env, run, syria } from './kit.js';

const incirlik = syria.airfields.find(({ name }) => name === 'Incirlik').id;
const FLIGHT = ['add_flight', { side: 'blue', country: 'USA', type: 'F-16', count: 4, player: true, start: 'parkingCold',
  airbaseId: incirlik }];
const living = ({ state }) => groups(state).filter(isLife);
const isFarFrom = (flight) => ({ units: [unit] }) => flight.units.every((one) => Math.hypot(one.x - unit.x, one.y - unit.y) >= 25);

test('a word is enough, with the flight in the same list: nothing goes on its stands', () => {
  const { draft, answer, isError } = change(blankDraft(), FLIGHT, ['set_life', { level: 'light' }]);
  assert.equal(isError, false, JSON.stringify(answer));
  const flight = groups(draft.state).find(({ players }) => players === 4), { lifeOfTheBases: said } = answer;
  assert.ok(living(draft).length > 4 && living(draft).every(isFarFrom(flight)));
  assert.deepEqual([said.level, said.put, said.bases], ['light', living(draft).length, 'Incirlik']);
});

test('the card says it in one line, and so does what he reads of the mission', () => {
  const { draft } = change(blankDraft(), FLIGHT, ['set_life', { level: 'rich' }]), { changes } = proposalOf(draft, env);
  const lines = changes.filter((line) => JSON.stringify(line).includes('objets'));
  assert.equal(lines.length, 1, JSON.stringify(changes));
  assert.match(JSON.stringify(lines[0]), /Incirlik/);
  assert.ok(!JSON.stringify(changes).includes('AMB-'));
  const summary = missionSummary({ state: draft.state, ...env });
  assert.equal(summary.groups.length, 1);
  assert.equal(summary.lifeOfTheBases.put, living(draft).length);
});

test('another level takes the place of the first, and none takes everything away', () => {
  const { draft: first } = change(blankDraft(), FLIGHT, ['set_life', { level: 'light' }]);
  const { draft: more } = change(first, ['set_life', { level: 'rich' }]);
  assert.ok(living(more).length > living(first).length);
  assert.equal(lifeOf(more.state).asked.seed, lifeOf(first.state).asked.seed);
  const { draft: none, answer } = change(more, ['set_life', { level: 'none' }]);
  assert.deepEqual([living(none).length, answer.done], [0, true]);
});

test('without a player the base is said, with its side', () => {
  const asked = { operations: [{ op: 'set_life', input: { level: 'normal' } }] }, nobody = run(blankDraft(), 'change_mission', asked);
  assert.deepEqual([nobody.isError, nobody.answer.refused, nobody.answer.params.why], [true, 'NOTHING_TO_FILL', 'NO_BASE_OF_PLAYERS']);
  const { draft, isError } = change(blankDraft(), ['set_life', { level: 'normal', bases: [{ airbaseId: incirlik }], side: 'blue' }]);
  assert.ok(!isError && living(draft).every(({ side, country }) => side === 'blue' && country === 'USA'));
});

test('an order says how lived in the bases look; the next one keeps it until another word', () => {
  const order = { genre: 'strike', side: 'blue', flights: [{ aircraft: 'F-16', count: 2 }], life: 'normal' };
  const { draft, answer } = run(blankDraft(), 'draw_mission', order);
  assert.equal(answer.lifeOfTheBases.put, living(draft).length);
  const { draft: again } = run(draft, 'draw_mission', { difficulty: 'hard' });
  assert.ok(living(again).length > 0);
  const { draft: bare } = run(again, 'draw_mission', { life: 'none' });
  assert.equal(living(bare).length, 0);
});

test('a transport is drawn with life in one order, and he reads both', () => {
  const order = { genre: 'transport', side: 'blue', flights: [{ aircraft: 'UH-1H', count: 2 }], life: 'normal' };
  const { draft, answer, isError } = run(blankDraft(), 'draw_mission', order);
  assert.equal(isError, false, JSON.stringify(answer));
  assert.equal(answer.lifeOfTheBases.put, living(draft).length);
  assert.ok(living(draft).length > 0);
  const summary = missionSummary({ state: draft.state, ...env });
  assert.equal(summary.lifeOfTheBases.put, living(draft).length);
  assert.ok(JSON.stringify(summary).includes('transport'), 'the mission of transport is read too');
});
