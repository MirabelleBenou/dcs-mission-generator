/** What a draw is told and what it tells: the way of a column, the year, who flies, and what another draw moves. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../../src/core/geo.js';
import { briefing, clock, groupById, groups } from '../../../../src/core/views.js';
import { changesOf, proposalOf } from '../../../../src/ui/assistant/changes.js';
import { draftOn, onMission } from '../../../../src/ui/assistant/draft.js';
import { pointOf } from '../../../../src/ui/assistant/places.js';
import { missionSummary } from '../../../../src/ui/assistant/summary.js';
import { blankDraft, change, env, freshState, run, tables } from './kit.js';

const WAY = { from: { place: 'Homs' }, to: { place: 'Hama' } };
const placeIn = (draft, place) => pointOf({ state: draft.state, ...env }, { place });
const objectiveIn = ({ state }) => groupById(state, state.meta.objective.group);
const textOf = (draft, seen) => changesOf(draft, env, [], seen).map(({ text }) => text).join('\n');

// ---- the way of a column

test('a column goes from where it is asked to where it is asked, and the answer says when it gets there', () => {
  const { draft, answer, isError } = run(blankDraft(), 'draw_mission', { objective: WAY });
  assert.equal(isError, false, JSON.stringify(answer));
  const column = objectiveIn(draft), [homs, hama] = ['Homs', 'Hama'].map((name) => placeIn(draft, name));
  assert.deepEqual([answer.genre, answer.objective.kind, column.side], ['interdiction', 'convoy', 'red']);
  assert.ok(distance(column, homs) < 5000 && distance(column.route.at(-1), hama) < 3000);
  assert.match(answer.objective.goesTo, /Hama$/);
  assert.ok(answer.objective.arrivesAt > answer.objective.metBy.at, 'the flights are there before it gets there');
  assert.match(textOf(draft), /Colonne logistique, à Homs[^]*Elle roule vers Hama, et y arrive à \d\d:\d\d/);
});

test('the other way round is the other way round, and the column of before goes away', () => {
  const first = run(blankDraft(), 'draw_mission', { objective: WAY }).draft;
  const { draft, answer } = run(first, 'draw_mission', { objective: { from: WAY.to, to: WAY.from } });
  assert.match(answer.objective.goesTo, /Homs$/);
  const columns = groups(draft.state).filter(({ meta }) => meta.source === 'placed');
  assert.deepEqual(columns.map(({ id }) => id), [objectiveIn(draft).id]);
  const depot = run(draft, 'draw_mission', { genre: 'strike', objective: { kind: 'depot' } });
  assert.equal(depot.answer.objective.kind, 'depot');
  assert.ok(groups(depot.draft.state).every(({ meta }) => meta.source === 'generated'));
});

test('a column keeps its road when another setting changes, and grows with the difficulty', () => {
  const { draft: first } = run(blankDraft(), 'draw_mission', { objective: WAY, difficulty: 'easy' });
  const { draft } = run(first, 'draw_mission', { difficulty: 'hard', same_dice: true });
  const [was, is] = [first, draft].map(objectiveIn);
  assert.ok(distance(was.route.at(-1), is.route.at(-1)) < 1 && is.units.length > was.units.length);
  const later = run(first, 'draw_mission', { start: '14:00' }).draft;
  assert.deepEqual([objectiveIn(later).id, clock(later.state).startS], [was.id, 14 * 3600]);
});

test('a way that cannot be is refused with its reason, and the draft has not moved', () => {
  const start = blankDraft(), cases = [[{ from: WAY.from }, 'MISSING_FIELD'], [{ from: WAY.from, to: WAY.from }, 'TOO_CLOSE'],
    [{ ...WAY, near: WAY.to }, 'BAD_VALUE']];
  for (const [objective, code] of cases) {
    const { draft, answer } = run(start, 'draw_mission', { objective });
    assert.deepEqual([draft === start, answer.refused], [true, code], JSON.stringify(answer));
  }
  assert.equal(run(start, 'draw_mission', { genre: 'strike', objective: WAY }).answer.refused, 'BAD_VALUE');
});

test('without both ends, the answer and the card say where the column really goes', () => {
  const { draft, answer } = run(blankDraft(), 'draw_mission', { genre: 'interdiction' });
  assert.ok(answer.objective.goesTo && answer.objective.arrivesAt && answer.objective.metBy.where, JSON.stringify(answer.objective));
  assert.match(textOf(draft), /Elle (finit sa route|roule vers) .*\d\d:\d\d/);
});

// ---- the year

test('the period chooses the year while no mission is open, at the first draw and after', () => {
  const first = run(blankDraft(), 'draw_mission', { period: 'modern' });
  assert.equal(first.answer.date, '2008-05-12');
  const night = run(blankDraft(), 'draw_mission', { start: '22:00', flights: [{ aircraft: 'helicopter', count: 4 }] });
  assert.equal(night.answer.date, '1986-05-12');
  const { draft, answer } = run(night.draft, 'draw_mission', { period: 'modern' });
  const { flights, period } = draft.state.meta.generator.order.form;
  assert.deepEqual([answer.date, answer.start, period, flights[0].count], ['2008-05-12', '22:00', 'modern', 4]);
  assert.equal(draft.isFresh, true);
  assert.ok(tables.aircraft.types[flights[0].type].helicopter, 'what was asked of the flights is kept');
  assert.equal(groups(draft.state).filter(({ meta }) => meta.role === 'flight').length, 1);
});

test('a mission that is open keeps what the user put in it, whatever the period', () => {
  const tanks = { side: 'red', pos: { place: 'Homs', towards: 'E', km: 15 }, units: [{ type: 'T-55', count: 4 }] };
  const start = draftOn(change(blankDraft(), ['add_group', tanks]).draft.state);
  const { draft, answer } = run(start, 'draw_mission', { period: 'modern' });
  assert.equal(answer.date, '2008-05-12');
  assert.equal(groups(draft.state).filter(({ meta }) => meta.source === 'placed').length, 1);
});

// ---- nothing in silence

test('a flight that is given to the AI, or stays with players, is said to both', () => {
  const cover = { aircraft: 'plane', role: 'cap', serves: 0 }, flights = [{ aircraft: 'plane' }, cover, { ...cover, crew: 'players' }];
  const { draft, answer } = run(blankDraft(), 'draw_mission', { flights });
  assert.deepEqual(answer.flights.map(({ crew }) => crew).toSorted(), ['ai', 'players', 'players']);
  assert.match(answer.otherwise.join('\n'), /Flight 2: given to the AI[^]*Flight 3: it stays with players/);
  assert.match(proposalOf(draft, env).notDone.join('\n'), /Vol 2\s: confié à l’IA[^]*Vol 3\s: il reste à des joueurs/);
});

test('a flight that has no place is named', () => {
  const { draft } = run(blankDraft(), 'draw_mission', { flights: [{ aircraft: 'plane', count: 2 }, { aircraft: 'plane', count: 4 }] });
  const { generator } = draft.state.meta, { form } = generator.order;
  const meta = { ...draft.state.meta, generator: { ...generator, order: { ...generator.order, form: { ...form,
    flights: form.flights.map(({ placed, ...card }, i) => (i ? card : { ...card, placed })) } } } };
  const missing = { ...draft, state: { ...draft.state, meta } };
  assert.match(proposalOf(missing, env).notDone.join('\n'), /Vol 2, 4 × .+\s: non posé/);
  assert.equal(proposalOf(draft, env).notDone.some((text) => /non posé/.test(text)), false);
  const bombers = { aircraft: 'B-52H', crew: 'ai', role: 'strike' };
  const { answer } = run(blankDraft(), 'draw_mission', { flights: [bombers, {}] });
  assert.match(answer.notPlaced.join(), /^Flight 1, 2 × B-52H: not placed/);
});

test('what another draw moves is said to the model and to the person, and not what stays', () => {
  const asked = { genre: 'strike', objective: { kind: 'depot', near: { place: 'Alep' } },
    flights: [{ aircraft: 'F-16', count: 2, from: 'Hama' }] };
  const first = run(blankDraft(), 'draw_mission', asked), same = run(first.draft, 'draw_mission', { same_dice: true });
  assert.equal(first.answer.sinceLastDraw, undefined);
  assert.equal(same.answer.sinceLastDraw, undefined, JSON.stringify(same.answer.sinceLastDraw));
  const flights = [{ aircraft: 'F-16', count: 2, from: 'Abu al-Duhur' }];
  const { draft, answer } = run(first.draft, 'draw_mission', { same_dice: true, difficulty: 'hard', flights });
  assert.match(answer.sinceLastDraw.join('\n'), /another base: 2 × \S+ leaves from Abu al-Duhur, no longer from Hama/);
  assert.match(answer.sinceLastDraw.join('\n'), /New: /);
  const card = proposalOf(draft, env, [], first.draft).notDone.join('\n');
  assert.match(card, /part d’Abu al-Duhur, et non plus de Hama/);
  assert.doesNotMatch(proposalOf(draft, env).notDone.join('\n'), /et non plus/, 'the same proposal has nothing new to say');
});

test('a proposal says nothing any more of a distance that was put right', () => {
  const near = { place: 'Alep' }, { draft } = run(blankDraft(), 'draw_mission', { genre: 'strike', objective: { kind: 'depot', near } });
  const isFar = (one) => proposalOf(one, env).notDone.some((text) => /lieu demandé/.test(text));
  assert.ok(isFar(draft));
  const site = groups(draft.state).filter(({ meta }) => meta.slot === 'objective').map(({ id }) => ({ kind: 'group', id }));
  assert.equal(isFar(change(draft, ['move_objects', { refs: site, byBearingDeg: 90, byDistanceM: 9000 }]).draft), false);
});

// ---- the title

test('the title goes with the draw that gave it, and one that somebody wrote stays', () => {
  const first = run(blankDraft(), 'draw_mission', {}).draft, second = run(first, 'draw_mission', {}).draft;
  const titles = [first, second].map(({ state }) => briefing(state).title);
  assert.ok(titles.every(Boolean) && titles[0] !== titles[1], titles.join());
  const named = change(first, ['set_briefing', { title: 'Mercredi' }]).draft;
  assert.equal(briefing(run(named, 'draw_mission', {}).draft.state).title, 'Mercredi');
});

test('a proposal that is made again on a mission that changed keeps what its draw had to say', () => {
  const { draft } = run(blankDraft(), 'draw_mission', { objective: WAY }), again = onMission(draft, freshState('coldWar'), env);
  assert.ok(again.ok);
  const kinds = ({ steps }) => steps.map(({ isAim, draw }) => [Boolean(isAim), Boolean(draw)]);
  assert.deepEqual(kinds(again.draft), kinds(draft));
});

test('« we will be two » in a transport: the crews who come go back for the others, and the summary says by when and how often', () => {
  const asked = { genre: 'transport', side: 'red', session_min: 120, flights: [{ aircraft: 'Mi-8MT', count: 4 }] };
  const { draft, isError, answer } = run(blankDraft(), 'draw_mission', { ...asked, expected_players: 2 });
  assert.equal(isError, false, JSON.stringify(answer));
  const { lift } = draft.state.meta.generator.summary;
  assert.deepEqual(lift.loads.map(({ come, trips }) => [come, trips]), [[2, 2]]);
  const { lastDraw } = missionSummary({ state: draft.state, ...env, english: env.english });
  assert.equal(lastDraw.expected_players, 2);
  assert.match(lastDraw.transport.menDownBefore, /^\d\d:\d\d$/);
  assert.deepEqual(lastDraw.transport.flights.map(({ groups: n, trips, aircraftWithACrew }) => [n, trips, aircraftWithACrew]), [[4, 2, 2]]);
  const all = run(blankDraft(), 'draw_mission', { ...asked, expected_players: 9 }).draft.state.meta.generator.summary.lift;
  assert.deepEqual(all.loads.map(({ come, trips }) => [come, trips]), [[4, 1]], 'more than there are seats is everybody');
});

test('the sizes of two forces and the start of their fight are asked in words, told back, and kept by the next draw', () => {
  const wanted = { enemy_size: 'large', our_size: 'small', fight_starts: 'before', fight_minutes: 5 };
  const { draft, answer, isError } = run(blankDraft(), 'draw_mission', { genre: 'support', ...wanted });
  assert.equal(isError, false, JSON.stringify(answer));
  assert.match(JSON.stringify(answer), /times our troops/);
  const again = run(draft, 'draw_mission', { difficulty: 'hard' }).draft;
  for (const { state } of [draft, again]) {
    const { forces, fight } = state.meta.generator.order, { lastDraw } = missionSummary({ state, ...env });
    assert.deepEqual([forces, fight], [{ enemy: 'large', friends: 'small' }, { starts: 'before', minutes: 5 }]);
    assert.deepEqual(Object.fromEntries(Object.keys(wanted).map((name) => [name, lastDraw[name]])), wanted);
  }
});
