/** The judge of the genres must see what is wrong too. Each case spoils a good mission in one way. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { flatland } from './flatland.js';
import { judgeGenre } from './judge_genres.js';
import { apply, inSlot, named, orderWith, play, tables } from './mission_kit.js';

const HINDS = { type: 'Mi-24P', count: 4 };
const PHANTOMS = { type: 'F-4E-45MC', count: 4 };
const LIGHTNINGS = { type: 'MiG-21Bis', count: 2 };
const ANYWHERE = { ...flatland, ground: () => 'free' };

/** A good mission of a genre, what changes it, and what the judge says of it then. */
function goodOne(genre, changes = {}) {
  const order = orderWith({ genre, difficulty: 'hard', players: { flights: [HINDS, PHANTOMS] }, ...changes });
  const { before, after, result } = play(order, flatland);
  const verdict = ({ state = after, noted = {}, told = result, terrain = flatland }) => {
    const { generator } = state.meta;
    const summary = { ...generator.summary, ...noted };
    const spoiled = { ...state, meta: { ...state.meta, generator: { ...generator, summary } } };
    return judgeGenre({ before, after: spoiled }, order, told, { terrain, tables });
  };
  const moved = (group, by, { x, y } = group) => apply(after, [{ op: 'move_objects', input: {
    refs: [{ kind: 'group', id: group.id }], to: { x: x + by, y } } }], ANYWHERE);
  const asInput = ({ x, y, speedKmh, altM, altRef, etaS, formation, name, timeLocked }) => ({
    pos: { x, y }, ...(timeLocked ? { etaS } : { speedKmh }), ...(formation && { formation }), ...(name && { altM, altRef, name }),
  });
  const rerouted = (group, change) => apply(after, [{ op: 'set_route', input: {
    groupId: group.id, points: group.route.slice(1).map((p) => change(asInput(p))),
    touch: false } }], ANYWHERE); // as a generator that is wrong would write it
  return { after, verdict, moved, rerouted, find: (name) => named(after, name), flight: (n) => inSlot(after, `flight${n}`)[0] };
}
const says = (lines, rule) => assert.ok(lines.some((line) => line.startsWith(rule)), `${rule}: ${lines}`);

test('what is won, and with what', () => {
  const { verdict, after } = goodOne('support');
  assert.deepEqual(verdict({}), []);
  const { success } = after.meta.generator.summary;
  says(verdict({ noted: { genre: 'strike' } }), 'G0');
  says(verdict({ noted: { success: { ...success, code: 'STOP_BEFORE' } } }), 'G1 success');
  says(verdict({ noted: { success: { ...success, friendsId: 999 } } }), 'S1 nobody to help');
});

test('close support: too far, behind a hill, too weak, awake too soon or too late, or without its smoke', () => {
  const { verdict, moved, find, rerouted, after } = goodOne('support', { seed: 'S1' });
  const [foe, ours] = [find('OBJ-01'), find('FRD-01')];
  const [comes, waits] = foe.route.length > 1 ? [foe, ours] : [ours, foe];
  says(verdict({ state: moved(waits, 9000) }), 'S2 not face to face');
  const inHole = (p) => (Math.hypot(p.x - comes.route[1].x, p.y - comes.route[1].y) > 900 ? 0 : -60);
  says(verdict({ terrain: { ...flatland, altitudeM: inHole } }), 'S2 a hill between them');
  const bare = { ...flatland, ground: () => 'free', roads: { ...flatland.roads, nearest: () => null } };
  says(verdict({ terrain: bare }), 'S3 nothing between them');
  const fewer = (group) => apply(after, [{ op: 'delete_objects', input: {
    refs: group.units.slice(2).map(({ id }) => ({ kind: 'unit', id })), evenIfReferenced: true } }], ANYWHERE);
  says(verdict({ state: fewer(foe) }), 'S4 not a stronger enemy');
  const { sentences } = runOperation({ state: after, terrain: null, tables }, 'list_triggers', {});
  const sentenceId = sentences.find(({ recipe }) => recipe === 'fightWaits').id;
  says(verdict({ state: apply(after, [{ op: 'delete_trigger', input: { sentenceId } }], ANYWHERE) }), 'S5 they do not wait');
  const wakesAt = (distanceM) => apply(after, [{ op: 'set_trigger', input: { sentenceId, values: { distanceM } } }], ANYWHERE);
  says(verdict({ state: wakesAt(90000) }), 'S6 awake from the start');
  says(verdict({ state: wakesAt(40000) }), 'S6 another hour is told');
  const [near, contact] = [comes.route[1], after.meta.generator.summary.contact];
  says(verdict({ state: moved(comes, 0, near) }), 'S6 in range from the start');
  // these are tanks, that fire as they wake: woken from further away, they do so too soon
  says(verdict({ state: wakesAt(12000), noted: { contact: { ...contact, atS: contact.atS - 160 } } }), 'S6 the players miss');
  says(verdict({ state: apply(after, [{ op: 'delete_trigger', input: { sentenceId: 1 } }], ANYWHERE) }), 'S8 smoke');
});

test('close support: carriers that come too fast, or so slowly that the players miss the fight', () => {
  const { verdict, find, rerouted, after } = goodOne('support', { seed: 'S1', difficulty: 'normal', objective: { kind: 'mechanised' } });
  assert.deepEqual(verdict({}), []);
  const { contact } = after.meta.generator.summary, comes = ['OBJ-01', 'FRD-01'].map(find).find(({ route }) => route.length > 1);
  says(verdict({ state: rerouted(comes, (p) => ({ ...p, speedKmh: 90 })) }), 'S6 no time');
  const slow = rerouted(comes, (p) => ({ ...p, speedKmh: 2 }));
  says(verdict({ state: slow, noted: { contact: { ...contact, atS: 9000 } } }), 'S6 the players miss');
});

/** A mission with one more group of the user, whatever the ground. */
const withGroup = (state, side, type, { x, y }) => apply(state, [{ op: 'add_group', input: {
  side, country: side === 'red' ? 'CJTF Red' : 'CJTF Blue', units: [{ type }], pos: { x, y } } }], ANYWHERE);

test('close support: woods between the two, a force that drives over somebody, or that reaches nobody', () => {
  const { verdict, find, after } = goodOne('support', { seed: 'S1' });
  assert.deepEqual(verdict({}), []);
  const [foe, ours] = [find('OBJ-01'), find('FRD-01')];
  const comes = foe.route.length > 1 ? foe : ours;
  const waits = comes === foe ? ours : foe;
  const to = comes.route.at(-1);
  const middle = { x: (to.x + waits.x) / 2, y: (to.y + waits.y) / 2 };
  const wooded = { ...flatland, ground: (p) => (Math.hypot(p.x - middle.x, p.y - middle.y) < 700 ? 'forest' : 'free') };
  says(verdict({ terrain: wooded }), 'S2 woods or houses');
  const halfway = { x: (comes.x + to.x) / 2, y: (comes.y + to.y) / 2 };
  says(verdict({ state: withGroup(after, 'red', 'Ural-375', halfway) }), 'S11 drives over');
});

test('interdiction: a column that meets our troops or drives over a truck, and one that is to be stopped once it is there', () => {
  const { verdict, find, after } = goodOne('interdiction');
  const column = find('OBJ-01');
  const [a, b] = flatland.roads.path(column.route[0], column.route.at(-1)).points;
  const on = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  says(verdict({ state: withGroup(after, 'blue', 'M-60', { x: on.x + 3000, y: on.y + 3000 }) }), 'I7 meets our troops');
  says(verdict({ state: withGroup(after, 'red', 'Ural-375', on) }), 'I8 drives over');
  const { success } = after.meta.generator.summary;
  says(verdict({ noted: { success: { ...success, code: 'DESTROY_OBJECTIVE' } } }), 'I9 there is time to stop it');
});

test('interdiction: a column that is missed, already through, or without the end that was told', () => {
  const { verdict, find, rerouted, after } = goodOne('interdiction');
  assert.deepEqual(verdict({}), []);
  const column = find('OBJ-01');
  says(verdict({ state: rerouted(column, (p) => ({ ...p, speedKmh: 12 })) }), 'I2 the players miss it');
  says(verdict({ state: rerouted(find('OBJ-01-AD'), (p) => ({ ...p, speedKmh: 12 })) }), 'I4 another pace');
  const { end, meeting } = after.meta.generator.summary;
  says(verdict({ noted: { end: { ...end, x: end.x + 900 } } }), 'I3 another end');
  says(verdict({ noted: { end: { ...end, atS: end.atS + 300 } } }), 'I3 another hour');
  says(verdict({ noted: { meeting: { ...meeting, atS: end.atS - 300 } } }), 'I3 through too soon');
  says(verdict({ state: apply(after, [{ op: 'delete_objects', input: {
    refs: inSlot(after, 'decoy').map(({ id }) => ({ kind: 'group', id })) } }], ANYWHERE) }), 'I5 no decoy');
});

test('air defence: nobody to cover the site, everybody at once, helicopters that are seen', () => {
  const { verdict, after, flight, rerouted } = goodOne('airDefence', { players: { flights: [HINDS, HINDS] } });
  assert.deepEqual(verdict({}), []);
  const without = (slots) => apply(after, [{ op: 'delete_objects', input: { evenIfReferenced: true,
    refs: slots.flatMap((slot) => inSlot(after, slot)).map(({ id }) => ({ kind: 'group', id })) } }], ANYWHERE);
  says(verdict({ state: without(['short', 'short2', 'short3', 'medium', 'second1', 'second2']) }), 'D3 nobody covers it');
  says(verdict({ state: rerouted(flight(1), (p) => ({ ...p, altM: 300 })) }), 'D6 seen from afar');
  const jets = goodOne('airDefence', { players: { flights: [LIGHTNINGS, PHANTOMS] } });
  const [over, first] = [1, 2].map((n) => jets.flight(n).route.find((p) => p.name === 'OBJ').etaS);
  const together = (p) => (p.etaS === undefined ? p : { ...p, etaS: p.etaS + over - first });
  says(jets.verdict({ state: jets.rerouted(jets.flight(2), together) }), 'D5 before the hunters');
  const free = ({ etaS, ...p }) => (etaS === undefined ? p : { ...p, speedKmh: 200 });
  says(verdict({ state: rerouted(flight(1), free) }), 'G2 no hour');
});
