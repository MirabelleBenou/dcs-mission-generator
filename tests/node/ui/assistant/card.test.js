/** What the card says before « Apply »: who flies, what stands in front of them, what changes into what, and no name of the program. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clock, groupById, groups } from '../../../../src/core/views.js';
import { becomes, changesOf, proposalOf } from '../../../../src/ui/assistant/changes.js';
import { draftOn } from '../../../../src/ui/assistant/draft.js';
import { typeName } from '../../../../src/ui/names.js';
import { groupTitle } from '../../../../src/ui/titles.js';
import { drawnText } from '../../../../src/ui/why.js';
import { blankDraft, change, env, run, tables } from './kit.js';

const STRIKE = { genre: 'strike', start: '22:00', difficulty: 'easy', flights: [{ aircraft: 'OH58D', count: 4, from: 'Minakh' }],
  objective: { kind: 'depot', near: { place: 'Aleppo' } } };
const draws = (input, draft = blankDraft()) => {
  const { draft: next, answer, isError } = run(draft, 'draw_mission', input);
  assert.equal(isError, false, JSON.stringify(answer));
  return next;
};
const TANKS = ['add_group', { side: 'red', pos: { place: 'Homs', towards: 'E', km: 15 }, units: [{ type: 'T-72B', count: 3 }] }];
const changed = (base, ...operations) => change(draftOn(base.state ?? base), ...operations).draft;
const CODE = /\b(OBJ|AD|GRD|PTL|CVY|FRD|FTR)-\d/;

// ---- what a draw puts

test('the flights are said with their number, their aircraft, their role and their base, and the day with its hour', () => {
  const [hour, , flights] = proposalOf(draws(STRIKE), env).changes;
  assert.match(hour, /^Changer l’heure\s: 22:00, le 12 mai 1986$/);
  assert.match(flights, /^Vols\s: 4 × OH-58D, attaque, de Minakh$/);
  const two = draws({ genre: 'airDefence', flights: [{ aircraft: 'plane', count: 2 }, { aircraft: 'plane', role: 'cap', serves: 0 }] });
  assert.match(proposalOf(two, env).changes.join('\n'), /Vols\s: 2 × [^;]+, SEAD, d[^;]+\s; 2 × [^;]+, CAP, d[^;]+, IA\n/);
});

test('the enemy is said site by site, with how hard it is and all that fires at who flies, and with no code of the draw', () => {
  for (const [difficulty, word] of [['easy', 'facile'], ['normal', 'normal'], ['hard', 'difficile']]) {
    const draft = draws({ ...STRIKE, difficulty }), { changes, details } = proposalOf(draft, env);
    const enemy = changes.find((line) => line.startsWith('Adversaire')), all = [...changes, ...details].join('\n');
    assert.match(enemy, new RegExp(`^Adversaire ${word}\\s: Dépôt de carburant et de munitions, `));
    const red = groups(draft.state).filter(({ side, category }) => side === 'red' && category === 'vehicle').flatMap(({ units }) => units);
    const names = (families) => new Set(red.filter(({ type }) => families.includes(tables.vehicles.types[type]?.family)
      && tables.threatWeights.units[type]?.rangeM > 0).map(({ type }) => typeName(tables, 'vehicle', type)));
    for (const name of names(['sam', 'aaa'])) assert.ok(enemy.includes(name), `${name}: ${enemy}`);
    const [around] = enemy.split(/\s; /), guards = groups(draft.state).filter(({ meta }) => meta.role === 'airDefence');
    for (const name of guards.flatMap(({ units }) => units).map(({ type }) => typeName(tables, 'vehicle', type)))
      assert.ok(!names(['sam', 'aaa']).has(name) || around.includes(name), `${name}, with the objective: ${around}`);
    for (const { type } of red) assert.ok(all.includes(typeName(tables, 'vehicle', type)), type);
    assert.doesNotMatch(all, CODE);
  }
});

test('the short lines are few; what each site is made of, the name of the mission and the airfields are in the details', () => {
  const { changes, details } = proposalOf(draws(STRIKE), env);
  assert.ok(changes.length <= 5, changes.join('\n'));
  for (const start of [/^Dépôt de carburant et de munitions\s: \d/, /^Posé\s: /, /^Nommer la mission\s: /, /^Changer les camps\s: /])
    assert.ok(details.some((line) => start.test(line)) && !changes.some((line) => start.test(line)), String(start));
  // what he changes of them himself is no part of the draw
  const named = run(draws(STRIKE), 'change_mission', { operations: [{ op: 'set_briefing', input: { title: 'À moi' } }] }).draft;
  assert.ok(proposalOf(named, env).changes.some((line) => /^Nommer la mission\s: .*À moi/.test(line)));
  assert.deepEqual(proposalOf(changed(blankDraft(), TANKS), env).details, [], 'nothing is folded without a draw');
});

test('a flight that another draw leaves as it is says so, and a draw without a gun says that it has none', () => {
  const first = draws(STRIKE), flight = groups(first.state).find(({ meta }) => meta.role === 'flight');
  const kept = draftOn(changed(first, ['set_group', { groupId: flight.id, name: 'HAWK' }]).state);
  const again = draws({ difficulty: 'hard' }, kept);
  assert.match(proposalOf(again, env).changes.join('\n'), /Vols\s: 4 × OH-58D, attaque, d[^;\n]+, déjà là\n/);
  const bare = change(first, ['delete_objects', { refs: groups(first.state).filter(({ side, units }) => side === 'red'
    && units.some(({ type }) => tables.threatWeights.units[type]?.rangeM > 0)).map(({ id }) => ({ kind: 'group', id })) }]).draft;
  assert.match(changesOf(bare, env).map(({ text }) => text).join('\n'), /Adversaire facile\s: Dépôt [^;\n]+, sans arme antiaérienne posée/);
});

test('a group of the draw that somebody touched, and that goes away before another draw, is named', () => {
  const first = draws(STRIKE), flight = groups(first.state).find(({ meta }) => meta.role === 'flight');
  const own = draftOn(changed(first, ['set_group', { groupId: flight.id, name: 'HAWK' }]).state);
  const without = changed(own, ['delete_objects', { refs: [{ kind: 'group', id: flight.id }] }]);
  const { changes } = proposalOf(draws({ difficulty: 'hard' }, without), env);
  assert.match(changes.join('\n'), /\nSupprimer\s: HAWK, 4 × OH-58D(\n|$)/);
});

test('a flight does what the draw made it do, and not what was asked, and the answer to the model says the same', () => {
  const ROLES = { strike: 'attaque', support: 'appui', sead: 'SEAD', cap: 'CAP', escort: 'escorte' };
  const orders = [{ genre: 'strike', flights: [{ aircraft: 'F-15C', count: 2, role: 'escort' }] },
    { genre: 'strike', flights: [{ aircraft: 'F-4E', count: 2 }, { aircraft: 'F-4E', count: 2, role: 'sead', crew: 'ai' },
      { aircraft: 'F-15C', count: 2, role: 'escort', crew: 'ai' }] },
    { genre: 'airDefence', flights: [{ aircraft: 'plane', count: 2 }, { aircraft: 'plane', role: 'cap', serves: 0 }] }];
  for (const order of orders) {
    const { draft, answer } = run(blankDraft(), 'draw_mission', order), { summary } = draft.state.meta.generator;
    const line = proposalOf(draft, env).changes.find((one) => one.startsWith('Vols'));
    const drawn = groups(draft.state).filter(({ meta }) => meta.role === 'flight');
    assert.equal(answer.flights.length, drawn.length);
    for (const { id, units, task, meta } of drawn) {
      const { role } = answer.flights.find((one) => one.id === id), noted = summary.package?.flights.find(({ slot }) => slot === meta.slot);
      if (noted) assert.equal(role, noted.role);
      assert.ok(line.includes(`${units.length} × `) && line.includes(`, ${ROLES[role]}, `), `${role} (${task}): ${line}`);
    }
  }
  const flightOf = ({ state }) => groups(state).find(({ meta }) => meta.role === 'flight'), alone = draws(orders[0]);
  assert.equal(flightOf(alone).task, 'CAP');
  assert.match(proposalOf(alone, env).changes.join('\n'), /Vols\s: 2 × F-15C, CAP, /);
  // somebody gives it another task afterwards: it does that one
  const attack = draws({ genre: 'strike', flights: [{ aircraft: 'F-4E', count: 2 }] });
  const turned = change(attack, ['set_task', { groupId: flightOf(attack).id, task: 'CAP' }]).draft;
  assert.match(proposalOf(attack, env).changes.join('\n'), /Vols\s: 2 × F-4E, attaque, /);
  assert.match(proposalOf(turned, env).changes.join('\n'), /Vols\s: 2 × F-4E, CAP, /);
});

test('a base without enough room is named, and never by the key of a role', () => {
  const told = drawnText({ role: 'flight', code: 'BASE_FULL', params: { type: 'F-15C', count: 3, wanted: 'HS16', base: 'Al-Dumayr' } });
  assert.match(told, /à la base choisie \(Hélistation 16 \(HS16\)\)/);
  assert.match(told, /départ d’Al-Dumayr\.$/);
  assert.doesNotMatch(told, /order\.role/);
  const role = drawnText({ role: 'flight', code: 'ROLE_NOT_POSSIBLE', params: { type: 'F-15C', wanted: 'sead', why: 'NO_TASK' } });
  assert.match(role, /«\sSEAD\s», pas pour cet appareil/);
});

test('without its objective, what stood around it is still there, and is said', () => {
  const first = draws(STRIKE), goal = groups(first.state).find(({ meta }) => meta.slot === 'objective');
  const bare = change(first, ['delete_objects', { refs: [{ kind: 'group', id: goal.id }], evenIfReferenced: true }]).draft;
  const { changes } = proposalOf(bare, env);
  const enemy = changes.filter((line) => line.startsWith('Adversaire')).join('\n'), red = groups(first.state)
    .filter(({ id, side, category }) => id !== goal.id && side === 'red' && category === 'vehicle').flatMap(({ units }) => units);
  const arms = red.filter(({ type }) => ['sam', 'aaa'].includes(tables.vehicles.types[type]?.family)
    && tables.threatWeights.units[type]?.rangeM);
  assert.ok(arms.length > 0);
  for (const { type } of arms) assert.ok(enemy.includes(typeName(tables, 'vehicle', type)), `${type}: ${enemy}`);
});

// ---- what changes into what

test('a type says what it was and what it is, and an hour that changes alone is no date', () => {
  const base = changed(blankDraft(), TANKS), [group] = groups(base.state);
  const typed = group.units.map(({ id }) => ['set_unit', { unitId: id, type: 'T-55' }]);
  assert.deepEqual(proposalOf(changed(base, ...typed), env).changes, ['Changer un type\u202f: T-72B → T-55 (× 3)']);
  const own = changed(base, ['set_group', { groupId: group.id, name: 'Garde' }]);
  assert.deepEqual(proposalOf(changed(own, typed[0]), env).changes, ['Changer un type\u202f: Garde, T-72B → T-55']);
  const { date } = clock(base.state);
  assert.deepEqual(proposalOf(changed(base, ['set_date_time', { startS: 22 * 3600 }]), env).changes, ['Changer l’heure\u202f: 22:00']);
  const other = proposalOf(changed(base, ['set_date_time', { date: '1984-06-02' }]), env).changes;
  assert.ok(date !== '1984-06-02' && /^Changer la date\s: 2 juin 1984$/.test(other.join()), other.join());
});

test('each wind that changes is said at its height, and no other', () => {
  const base = changed(blankDraft(), TANKS), wind = (altM, speedKmh) => changed(base, ['set_weather',
    { winds: [{ altM, fromDeg: 270, speedKmh }] }]);
  const [ground, middle, high] = [[0, 18], [2000, 36], [8000, 54]].map((one) => proposalOf(wind(...one), env).changes.join());
  assert.match(ground, /^Changer la météo\s: vent au sol [^,]+, de 270°$/);
  assert.match(middle, /^Changer la météo\s: vent à 2\s000 m [^,]+, de 270°$/);
  assert.match(high, /^Changer la météo\s: vent à 8\s000 m [^,]+, de 270°$/);
});

// ---- a thing that is touched on the map

test('a thing of the proposal says what becomes of it', () => {
  const base = changed(blankDraft(), TANKS, ['add_group', { ...TANKS[1], pos: { place: 'Hama', towards: 'E', km: 15 } }]);
  const [first, second] = groups(base.state), draft = changed(base, ['set_unit', { unitId: first.units[0].id, type: 'T-55' }], TANKS);
  const fresh = groups(draft.state).find(({ id }) => !groupById(base.state, id));
  assert.deepEqual(becomes(draft, `group ${first.id}`), ['Changer un type\u202f: T-72B → T-55']);
  assert.deepEqual([second, fresh].map(({ id }) => becomes(draft, `group ${id}`)), [['La proposition n’y change rien.'], ['Nouveau.']]);
  const drawn = draws(STRIKE), [one] = groups(drawn.state);
  assert.deepEqual(becomes(drawn, `group ${one.id}`), ['Nouveau, posé par le tirage.']);
});

// ---- what was refused, and what the checks find

test('men for a helicopter without a cabin, and the end of a group that is carried away, are refused with their reason', () => {
  const carried = { why: 'carried', id: 4, group: 'HOM-1', sentence: 'Transport' }, lines = proposalOf(blankDraft(), env, [
    { op: 'carry_troops', error: { code: 'NO_CABIN', params: { type: 'Ka-50' } } },
    { op: 'add_trigger', error: { code: 'CARRIED_COUNTS_AS_DEAD', params: carried } },
    { op: 'add_trigger', error: { code: 'LOAD_ALREADY_THERE', params: { id: 5, distanceM: 20 } } },
  ]).refused;
  assert.match(lines[0], /Ka-50 n’a pas de soute pour des hommes/);
  assert.match(lines[1], /emmène HOM-1\s: il disparaît en montant à bord/);
  assert.match(lines[2], /déjà à 20 m de ce lieu/);
});

test('what was refused is said in words: no field, no code, and « refused » only once', () => {
  const draft = blankDraft(), refused = [
    ['move_objects', 'MISSING_FIELD', { field: 'refs' }], ['move_objects', 'UNKNOWN_FIELD', { field: 'byKm' }],
    ['set_weather', 'BAD_VALUE', {}],
    ['add_group', 'BAD_GROUND', { why: 'land', type: 'MOSCOW' }], ['add_group', 'BAD_GROUND', { why: 'forest' }],
    ['set_date_time', 'BAD_VALUE', { field: 'date' }], ['set_group', 'OPERATION_FAILED', { code: 'NAME_TAKEN',
      params: { name: 'A', free: 'B' } }]].map(([op, code, params]) => ({ op, error: { code, params } }));
  const lines = proposalOf(draft, env, refused).refused;
  assert.equal(lines.length, 6, 'the same mistake twice is said once');
  assert.match(lines[0], /^Déplacer\s: l’assistant s’y est mal pris/);
  assert.match(lines.join('\n'), /Poser un groupe\s: un navire ne tient que sur l’eau\.\n[^]*Cette date n’existe pas[^]*«\sB\s» est libre/);
  assert.doesNotMatch(lines.join('\n'), /refs|byKm|Refusé|[A-Z]_[A-Z]/);
  const inland = { ...env, terrain: Object.assign(Object.create(env.terrain), { isLandlocked: true }) };
  assert.match(proposalOf(draft, inland, [refused[3]]).refused[0], /cette carte n’a pas de mer/);
});

test('a check of the proposal names a site by what it is', () => {
  const draft = draws({ ...STRIKE, difficulty: 'hard' }), flight = groups(draft.state).find(({ meta }) => meta.role === 'flight');
  // a site of the draw that stands half way to the objective
  const site = groups(draft.state).find(({ name }) => /^AD-\d+$/.test(name)), [from, to] = flight.route;
  const halfWay = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const { checks } = proposalOf(change(draft, ['move_objects', { refs: [{ kind: 'group', id: site.id }], to: halfWay }]).draft, env);
  assert.ok(checks.some((line) => /à portée de tir/.test(line) && line.includes(groupTitle(site))), checks.join('\n'));
  assert.doesNotMatch(checks.join('\n'), CODE);
});

test('a decoy is told to who makes the mission, and a group named by its type is named once', () => {
  const draft = draws({ genre: 'interdiction', difficulty: 'hard', flights: [{ aircraft: 'plane', count: 2 }],
    objective: { kind: 'convoy' } });
  const enemy = proposalOf(draft, env).changes.find((line) => line.startsWith('Adversaire'));
  assert.match(enemy, /Colonne logistique, leurre/);
  const put = changed(blankDraft(), ['add_group', { side: 'red', pos: { place: 'Homs', towards: 'E', km: 15 },
    units: [{ type: 'ZSU-23-4 Shilka', count: 2 }] }]);
  assert.match(proposalOf(put, env).changes.join('\n'), /Poser un groupe\s: 2 × ZSU-23-4 Shilka$/m);
});
