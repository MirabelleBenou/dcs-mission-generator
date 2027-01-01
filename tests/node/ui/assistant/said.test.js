/** What a model reads: every code with its sentence, in English whatever the page speaks, and the places and the hours in words. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listOperations, runOperation } from '../../../../src/core/ops/registry.js';
import { clock, groupById, groups } from '../../../../src/core/views.js';
import { draftOn } from '../../../../src/ui/assistant/draft.js';
import { sunOf } from '../../../../src/ui/assistant/hours.js';
import { pointOf } from '../../../../src/ui/assistant/places.js';
import { missionSummary } from '../../../../src/ui/assistant/summary.js';
import { proposalOf } from '../../../../src/ui/assistant/changes.js';
import { t } from '../../../../src/ui/i18n.js';
import { smallMission } from '../../core/helpers.js';
import { blankDraft, change, env, run, tables } from './kit.js';

const COUNTRYSIDE = { place: 'Homs', towards: 'E', km: 15 };
const FAMILIES = /^(draw|refusal|warning|check|why)\.([A-Z0-9_]+)/;
const CODES = new Set([...Object.keys(env.english).flatMap((key) => FAMILIES.exec(key)?.[2] ?? []),
  ...Object.keys(tables.triggerRecipes.traps)].filter((code) => code.includes('_')));
const RE_CODE = /(?<![\w-])[A-Z]{2,}[A-Z0-9]*(?:_[A-Z0-9]+)+(?![\w-])/g;

/** The codes that stand alone: in a sentence, in a list, or without a sentence beside them. */
function bareCodes(value, beside = null) {
  if (typeof value === 'string' && beside?.says) return [];
  if (typeof value === 'string') return (value.match(RE_CODE) ?? []).filter((one) => CODES.has(one));
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([name, item]) => bareCodes(item, ['code', 'refused'].includes(name) ? value : null));
}
const DRAW = { genre: 'strike', objective: { kind: 'samSite' }, difficulty: 'hard',
  flights: [{ aircraft: 'plane', count: 2, role: 'strike' }] };
const drawn = () => run(blankDraft(), 'draw_mission', DRAW).draft;

/** The first group has no loadout: it is skipped, and it is said why. */
const COPY = (from, to) => ({ fromGroupId: from, toGroupIds: [1, to], sections: ['orders', 'payload'] });

/** An input for each question, of the mission that `drawn` makes. */
const QUESTIONS = { list_objects: { kind: 'group' }, get_object: { ref: { kind: 'group', id: 1 } }, list_types: { category: 'vehicle' },
  list_airbases: {},
  list_equipment: { type: 'F-16C_50', what: 'payloads' }, find_references: { ref: { kind: 'group', id: 1 } }, check_mission: {},
  list_triggers: {}, describe_mission: {}, list_templates: {} };

test('no code is left alone in what the questions answer', () => {
  const target = { kind: 'group', id: groups(drawn().state).find(({ meta }) => meta.slot === 'objective').id };
  const { draft } = change(drawn(), ['add_trigger', { recipe: 'endMission', values: { target, text: 'Done.' } }]);
  const base = groups(draft.state).find(({ meta }) => meta.role === 'flight').route[0].airbaseId;
  const asked = { ...QUESTIONS, list_stands: { airbaseId: base, type: 'F-16C_50' } };
  for (const { name } of listOperations().filter(({ kind }) => kind === 'read')) {
    assert.ok(name in asked, `${name}: say here how it is asked`);
    const { answer, isError } = run(draft, 'read_mission', { question: name, input: asked[name] });
    assert.equal(isError, false, `${name} ${JSON.stringify(answer)}`);
    assert.deepEqual(bareCodes(answer), [], name);
  }
  const { sentences: [{ traps }] } = run(draft, 'read_mission', { question: 'list_triggers' }).answer;
  assert.deepEqual(traps, [tables.triggerRecipes.traps.ENDS_FOR_THE_SERVER.en]);
});

test('no code is left alone in what a draw, a change or a refusal says', () => {
  const cover = { aircraft: 'plane', role: 'cap', serves: 0 }, draft = run(blankDraft(), 'draw_mission', { ...DRAW,
    flights: [...DRAW.flights, cover] }).draft;
  const [flight, other] = groups(draft.state).filter(({ meta }) => meta.role === 'flight');
  const calls = [['draw_mission', DRAW], ['draw_mission', { genre: 'interdiction', session_min: 45 }],
    ['change_mission', { operations: [{ op: 'set_start', input: { groupId: flight.id, type: 'parkingCold', airbaseId: 21 } }] }],
    ['change_mission', { operations: [{ op: 'copy_settings', input: COPY(flight.id, other.id) }] }],
    ['change_mission', { operations: [{ op: 'set_unit', input: { unitId: 9999, type: 'T-55' } }] }],
    ['change_mission', { operations: [{ op: 'add_group', input: { units: 3 } }] }],
    ['draw_mission', { objective: { near: { place: 'Nowhereville' } } }], ['find_place', { name: 'Nowhereville' }]];
  for (const [name, input] of calls) {
    const { answer } = run(draft, name, input);
    assert.deepEqual(bareCodes(answer), [], `${name} ${JSON.stringify(answer).slice(0, 400)}`);
    assert.ok(!answer.refused || answer.says.length > 10, JSON.stringify(answer));
  }
  assert.deepEqual(bareCodes(missionSummary({ state: draft.state, ...env })), []);
});

test('the tool answers in English and the page goes on in French', () => {
  const { answer, draft } = run(blankDraft(), 'draw_mission', { objective: { kind: 'depot', near: { place: 'Alep' } } });
  assert.match(answer.objective.title, /Fuel|dump/);
  assert.match(answer.notDone.map(({ says }) => says).join(), /closer to the place you asked/);
  assert.equal(t('assistant.drop'), 'Écarter');
  assert.match(proposalOf(draft, env).notDone.join(), /plus près du lieu demandé/);
  const { answer: no } = run(draft, 'change_mission', { operations: [{ op: 'set_unit', input: { unitId: 9999 } }] });
  assert.doesNotMatch(no.says, /é|Refusé/);
});

test('what a file keeps and what it has of strange are sentences', async () => {
  const { toKnow = [], keptAsIs = [] } = missionSummary({ state: await smallMission(), ...env });
  assert.ok(toKnow.every(({ says }) => says.includes(' ')), JSON.stringify(toKnow));
  assert.ok(keptAsIs.every((one) => /^\d+ \w/.test(one)), JSON.stringify(keptAsIs));
});

// ---- the sun

test('the model is told when the sun rises and sets, and whether the mission starts at night', () => {
  const { answer, draft } = run(blankDraft(), 'draw_mission', { start: '22:00' });
  assert.equal(answer.sun.atStart, 'night');
  assert.ok(answer.sun.rises < '06:00' && answer.sun.sets > '19:00');
  assert.deepEqual(missionSummary({ state: draft.state, ...env }).sun, answer.sun);
  assert.equal(sunOf(change(draft, ['set_date_time', { startS: 12 * 3600 }]).draft.state).atStart, 'day');
});

// ---- places

test('a place on the road is the nearest road from there, in any input that takes a place', () => {
  const where = { state: blankDraft().state, ...env }, road = pointOf(where, { ...COUNTRYSIDE, onRoad: true });
  assert.ok(env.terrain.roads.nearest(road, 50, { tracks: false }));
  const { answer } = run(blankDraft(), 'find_place', { name: 'Homs', towards: 'E', km: 15, onRoad: true });
  assert.deepEqual([answer.x, answer.y, answer.nearestRoadM <= 1], [road.x, road.y, true]);
  const units = [{ type: 'Ural-375', count: 1 }], pos = { ...COUNTRYSIDE, onRoad: true };
  const { draft } = change(blankDraft(), ['add_group', { side: 'red', pos, units }]);
  const [group] = groups(draft.state);
  assert.ok(Math.hypot(group.x - road.x, group.y - road.y) < 1);
});

test('the airfields at a distance from a place are one question', () => {
  const { answer } = run(blankDraft(), 'read_mission', { question: 'list_airbases', input: { near: { place: 'Alep' }, radiusM: 70000 } });
  assert.ok(answer.airbases.length > 3 && answer.airbases.every(({ distanceM }) => distanceM <= 70000));
  assert.ok(answer.airbases.some(({ stands }) => stands.plane > 4));
});

test('what is put says what it is, where it stands and how far that is from the place that was asked', () => {
  const { answer, draft } = change(blankDraft(), ['put_template', { template: 'east-convoy', side: 'red', pos: COUNTRYSIDE }],
    ['add_group', { side: 'red', pos: { place: 'Homs' }, units: [{ type: 'T-55', count: 4 }] }]);
  for (const one of answer.returned) assert.ok(one.where && one.units && one.kmFromAskedPlace <= 3.5, JSON.stringify(one));
  const metres = draft.steps[0].aside.find(({ index }) => index === 0)?.metres ?? 0;
  assert.ok(metres > 0, 'a column goes to the nearest road');
});

// ---- types

test('a weapon has its name beside its code, in an answer that is not cut', () => {
  const ask = (what) => run(blankDraft(), 'read_mission', { question: 'list_equipment', input: { type: 'F-16C_50', what } }).answer;
  const { items, names } = ask('payloads');
  assert.ok(items.every(({ pylons }) => Object.values(pylons).every((code) => names[code])), JSON.stringify(names).slice(0, 300));
  const { weapons } = ask('weapons');
  assert.ok(Object.values(weapons).every((text) => /^.+; stations \d/.test(text)) && JSON.stringify(weapons).length < 13000);
});

test('a name of an aircraft means one that somebody can fly', () => {
  const { answer } = run(blankDraft(), 'read_mission', { question: 'list_types', input: { category: 'plane', text: 'F-16' } });
  assert.deepEqual([answer.types[0].type, answer.types[0].flyable], ['F-16C_50', true]);
  const patrol = { side: 'blue', type: 'F-16', count: 2, player: false, start: 'air', pos: { place: 'Homs' }, role: 'cap',
    route: [{ pos: { place: 'Hama' }, altM: 5000, speedKmh: 700 }, { pos: { place: 'Alep' }, altM: 5000, speedKmh: 700 }] };
  assert.equal(groups(change(blankDraft(), ['add_flight', patrol]).draft.state)[0].units[0].type, 'F-16C_50');
  const flights = [{ aircraft: 'plane' }, { aircraft: 'F-16', role: 'cap', serves: 0 }];
  const typeOf = (side, type) => groups(change(blankDraft(), ['add_flight', { ...patrol, side, type }]).draft.state)[0].units[0].type;
  assert.match(typeOf('red', 'MiG-29'), /^MiG-29[AS]$/, 'one that this side flew');
  const ofAi = run(blankDraft(), 'draw_mission', { period: 'modern', flights });
  assert.ok(ofAi.answer.flights.some(({ units, crew }) => units === '2 x F-16C_50' && crew === 'ai'), JSON.stringify(ofAi.answer.flights));
});

test('a whole group on the ground takes another type at once, and the card says which', () => {
  const { draft: first } = change(blankDraft(), ['add_group', { side: 'red', pos: COUNTRYSIDE, units: [{ type: 'T-72B', count: 4 }] }]);
  const [{ id }] = groups(first.state), { draft } = change(draftOn(first.state), ['set_group_type', { groupId: id, type: 'T-55' }]);
  assert.deepEqual(groupById(draft.state, id).units.map(({ type }) => type), ['T-55', 'T-55', 'T-55', 'T-55']);
  assert.match(proposalOf(draft, env).changes.join(), /T-55/);
});

test('the groups that have missiles are marked, whatever the difficulty', () => {
  const guns = { side: 'red', pos: { place: 'Hama', towards: 'E', km: 12 }, units: [{ type: 'ZSU-23-4 Shilka', count: 1 }] };
  const { draft } = change(blankDraft(), ['put_template', { template: 'east-sa8', side: 'red', pos: COUNTRYSIDE }], ['add_group', guns]);
  const marked = missionSummary({ state: draft.state, ...env }).groups.map(({ missiles }) => Boolean(missiles));
  assert.deepEqual([marked[0], marked.at(-1)], [true, false]);
});

test('what is taken out of a drawn mission has a name on the card, a unit or a group', () => {
  const draft = drawn(), first = groups(draft.state).find(({ units, meta }) => units.length > 2 && meta.role === 'airDefence')
    ?? groups(draft.state).find(({ units }) => units.length > 2);
  const ctx = { state: draft.state, terrain: env.terrain, tables };
  assert.ok(runOperation(ctx, 'describe_mission', {}).mission.units > 3 && clock(draft.state).startS);
  const gone = change(draft, ['delete_objects', { refs: [{ kind: 'group', id: first.id }], evenIfReferenced: true }]).draft;
  assert.match(proposalOf(gone, env).changes.join('\n'), /Supprimer\s: \S/);
  const [flight] = groups(draft.state).filter(({ meta }) => meta.role === 'flight'), away = { groupId: flight.id, start: 'parkingCold' };
  const joined = change(draft, ['set_start', { ...away, airbaseId: 21 }]).draft;
  assert.match(proposalOf(joined, env).notDone.join('\n'), /passe au camp|rejoint|camp/, 'what an operation warns of is on the card');
  const fog = change(draft, ['set_weather', { fog: { visibilityM: 800, thicknessM: 200 } }]).draft;
  assert.match(proposalOf(fog, env).changes.join('\n'), /brouillard/);
});
