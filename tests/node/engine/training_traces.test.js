/** What could still tell the real mission in a training: a frequency of an older draw, a number that counts on from it, a picture. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, keys, setIn } from '../../../src/core/lua.js';
import { withMeta, withRoot } from '../../../src/core/state.js';
import { groups, rawGroup } from '../../../src/core/views.js';
import { storedEntry } from '../../../src/core/zip.js';
import { createRandom } from '../../../src/engine/random.js';
import { trainingFrom } from '../../../src/engine/training.js';
import { withFileRules } from '../triggers/helpers.js';
import { apply, named, orderWith, play, tables } from './mission_kit.js';
import { syria } from './syria.js';

const TEAM = [{ type: 'Mi-24P', count: 4 }, { type: 'Mirage-F1CE', count: 2, role: 'cap', crew: 'ai' },
  { type: 'F-4E-45MC', count: 2, role: 'strike' }];
const wanted = (changes = {}) => orderWith({ period: 'modern', sessionMin: 90, seed: 'REAL-3', lang: 'fr', ...changes,
  players: { flights: TEAM, ...changes.players } });
const real = (changes) => play(wanted(changes), syria).after;
const train = (state, more = {}) => {
  const made = trainingFrom(state, { terrain: syria, tables, random: createRandom('chance'), ...more });
  assert.ok(made.state, JSON.stringify(made.problem));
  return made;
};
const flights = (state) => groups(state).filter((g) => g.meta?.role === 'flight');
const heard = (state) => [state.meta.generator.summary.package?.commonMhz, ...flights(state).map((g) => g.frequencyMhz)];
const channels = (state) => flights(state).flatMap((g) => Object.values(rawGroup(state, g.id).units).map((u) => JSON.stringify(u.Radio)));

/** The mission as a version that drew the frequencies from the seed had made it: its notes say nothing of them. */
function older(state, mhz = [305.5, 306.5, 307.5]) {
  const { generator } = state.meta, team = generator.summary.package;
  const retuned = apply(state, flights(state).flatMap((g, i) => [
    { op: 'set_group', input: { groupId: g.id, frequencyMhz: mhz[i], touch: false } },
    ...(g.players ? [{ op: 'set_radio', input: { unitIds: g.units.map((u) => u.id), radio: 1, touch: false,
      channels: [{ channel: 1, mhz: mhz[i] }, { channel: 2, mhz: 304.5 }] } }] : [])]), syria);
  const old = team.flights.map(({ tuning: _, ...flight }) => flight);
  const summary = { ...generator.summary, package: { ...team, flights: old, commonMhz: 304.5 } };
  return withMeta(retuned, { generator: { ...generator, summary } });
}
const equipped = (state) => apply(state, flights(state).filter((g) => g.players)
  .map(({ id }) => ({ op: 'set_payload', input: { groupId: id, fuelShare: 0.8 } })), syria);

test('a flight that a new draw left as it was still has the frequency of an older one: the whole team is given others', () => {
  const plain = train(real()), before = equipped(older(real()));
  const again = play(wanted({ players: { flights: flights(before).map(({ id }) => ({ groupId: id })) } }), syria, before).after;
  const [hinds, , phantoms] = flights(again);
  assert.deepEqual([hinds.frequencyMhz, phantoms.frequencyMhz], [305.5, 307.5], 'the new draw did not touch them');
  const { state, left } = train(again);
  assert.equal(left.radios, 3);
  assert.deepEqual(heard(state), heard(plain.state));
  assert.deepEqual(channels(state), channels(plain.state));
});

test('without a team in the notes, an unusual frequency may come from an older one: it goes, with the channels', () => {
  const alone = real({ players: { flights: [TEAM[0]] } }), [{ id, units }] = flights(alone);
  const set = [{ op: 'set_group', input: { groupId: id, frequencyMhz: 305.5 } }, { op: 'set_radio', input: {
    unitIds: units.map((u) => u.id), radio: 1, channels: [{ channel: 1, mhz: 305.5 }] } }];
  const { state, left } = train(apply(alone, set, syria)), plain = train(alone);
  assert.deepEqual([left.radios, plain.left.radios], [1, 0]);
  assert.deepEqual([heard(state), channels(state)], [heard(plain.state), channels(plain.state)]);
});

const HIS = { side: 'blue', country: 'CJTF Blue' };
/** Trucks, a pad with its stock and a flight on it, and another that follows this one, that somebody placed once the mission was drawn. */
function withHis(state) {
  const { x, y } = flights(state)[0];
  const at = (dx) => ({ x: x + dx, y });
  return apply(state, [
    { op: 'add_group', input: { ...HIS, name: 'Camions', pos: at(3000), units: [{ type: 'Ural-375' }, { type: 'Ural-375' }] } },
    { op: 'add_farp', input: { ...HIS, name: 'Poste', pos: at(6000), kind: 'farp' } },
    { op: 'add_flight', input: { ...HIS, name: 'Navette', type: 'Mi-8MT', count: 1, player: false, start: 'parkingCold',
      padId: '$1.unitId' } },
    { op: 'add_flight', input: { ...HIS, name: 'Veille', type: 'Mi-24P', count: 2, player: false, role: 'cas', start: 'air',
      pos: at(-20000), route: [{ pos: at(-40000) }] } },
    { op: 'add_task', input: { groupId: '$3.groupId', index: 1, task: 'follow', params: { targetId: '$2.groupId' } } },
  ], syria);
}
const NAMES = ['Camions', 'Poste', 'Navette', 'Veille'];
const placed = (state) => NAMES.map((name) => named(state, name));

test('what was placed after the draw takes the numbers that follow those of the flights, and what names it follows', () => {
  const [easy, hard] = ['easy', 'hard'].map((difficulty) => withHis(real({ difficulty })));
  assert.notDeepEqual(placed(easy).map((g) => g.id), placed(hard).map((g) => g.id), 'the real ones say how much was drawn');
  const [one, two] = [easy, hard].map((mission) => train(mission));
  const numbers = ({ state }) => placed(state).map((g) => [g.id, ...g.units.map((u) => u.id)]);
  assert.deepEqual(numbers(one), numbers(two));
  assert.ok(Math.max(...placed(one.state).map((g) => g.id)) < 12);
  assert.deepEqual(one.stays.numbered, []);

  const { state } = one, [, pad, shuttle, watch] = placed(state), padId = pad.units[0].id;
  assert.equal(shuttle.route[0].padUnitId, padId);
  const told = JSON.stringify(rawGroup(state, watch.id).route);
  assert.ok(told.includes(`"groupId":${shuttle.id}`), told);
  const stocks = keys(get(state.docs.warehouses.root, 'warehouses')), units = groups(state).flatMap((g) => g.units.map((u) => u.id));
  assert.ok(stocks.includes(padId), 'its stock is still its own');
  assert.deepEqual(stocks.filter((id) => !units.includes(id)), []);
});

test('one that a trigger or a script names by its number keeps it, and is named', () => {
  const mission = withHis(real()), [trucks, , shuttle, watch] = placed(mission);
  const watched = withFileRules(mission, [
    { predicate: 'triggerOnce', eventlist: '', comment: 'Perdus', actions: [], rules: [{ predicate: 'c_group_dead', group: trucks.id }] },
    { predicate: 'triggerOnce', eventlist: '', comment: 'Suivi', rules: [{ predicate: 'c_time_after', seconds: 5 }],
      actions: [{ predicate: 'a_do_script', text: `follow(${watch.units[1].id})` }] }]);
  const { state, stays } = train(watched), now = placed(state);
  assert.deepEqual(stays.numbered.toSorted(), ['Camions', 'Veille']);
  assert.deepEqual([now[0].id, now[3].units[1].id], [trucks.id, watch.units[1].id]);
  assert.notEqual(now[2].id, shuttle.id);
});

test('a group that somebody placed and made the objective is still the objective under its new number', () => {
  const bare = real({ players: { flights: [TEAM[0]] } }), { x, y } = bare.meta.generator.summary.objective;
  const depot = { side: 'red', country: 'CJTF Red', name: 'Le dépôt', pos: { x: x + 4000, y }, units: [{ type: 'Ural-375' }] };
  const mission = apply(bare, [{ op: 'add_group', input: depot }, { op: 'set_objective', input: { groupId: '$0.groupId' } }], syria);
  const { state } = train(mission, { around: 'same' }), { id } = named(state, 'Le dépôt');
  assert.notEqual(id, named(mission, 'Le dépôt').id);
  assert.equal(state.meta.objective.group, id);
});

test('the picture that a trigger shows goes with it, and is counted', () => {
  const mission = real({ players: { flights: [TEAM[0]] } }), file = 'photo.jpg', key = 'ResKey_Action_77';
  const shown = withFileRules(mission, [{ predicate: 'triggerOnce', eventlist: '', comment: 'Photo',
    rules: [{ predicate: 'c_time_after', seconds: 5 }], actions: [{ predicate: 'a_out_picture', file: key, seconds: 10 }] }]);
  const withFile = withRoot(shown, 'mapResource', setIn(shown.docs.mapResource.root, [key], file));
  const entry = storedEntry(`l10n/DEFAULT/${file}`, new TextEncoder().encode('picture'));
  const { state, stays } = train(Object.freeze({ ...withFile, files: Object.freeze([...withFile.files, entry]) }));
  assert.ok(state.files.some(({ name }) => name.endsWith(file)));
  assert.deepEqual([stays.triggers, stays.files], [1, 1]);
});
