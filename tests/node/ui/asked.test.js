/** What the form asks of the generator. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GENRES } from '../../../src/engine/genres.js';
import { draw } from '../../../src/engine/draw.js';
import { engineOrder, freshOrder, lastForm, orderFor, outOfOrder, withOldCards, withPlaces } from '../../../src/ui/panels/asked.js';
import { FLIGHT_ROLES, flightRole, roleOptions, tooRecent } from '../../../src/core/roles.js';
import { withFoes } from '../../../src/ui/panels/cover.js';
import { PRESETS, composed, crewFor, flightsFor, presetOf } from '../../../src/ui/panels/presets.js';
import { groups } from '../../../src/core/views.js';
import { apply, blank, tables } from '../engine/mission_kit.js';
import { flatland } from '../engine/flatland.js';

const drawn = (form, state = blank()) => draw(engineOrder(form, state), { terrain: flatland, state, tables });

test('nothing has to be filled in: each genre draws with what the form starts from', () => {
  Object.keys(GENRES).forEach((genre) => {
    const { summary, refused } = drawn({ ...freshOrder(), genre, seed: 'START' });
    assert.equal(summary?.genre, genre, JSON.stringify(refused));
  });
});

test('in close support the friendly forces are not asked for twice', () => {
  const asked = (genre) => engineOrder({ ...freshOrder(), genre, friendly: true }, blank()).extras.friendly;
  assert.deepEqual([asked('support'), asked('strike')], [false, true]);
});

test('a mission of the first version, whose order has no genre, is a strike', () => {
  const { operations } = drawn({ ...freshOrder(), seed: 'OLD' });
  const state = apply(blank(), operations, flatland);
  const { genre, ...form } = state.meta.generator.order.form;
  assert.equal(genre, 'strike');
  const old = { ...state, meta: { ...state.meta, generator: { ...state.meta.generator, order: { ...state.meta.generator.order, form } } } };
  assert.equal(orderFor(old, { ...freshOrder(), genre: 'support' }).genre, 'strike');
});

// ---- a mission of several flights

const flights = (...list) => ({ ...freshOrder(), seed: 'JOINT', flights: list });
const askedOf = (form) => engineOrder(form, blank()).players.flights;
const HIND = { type: 'Mi-24P', count: 4 };

test('what nobody chose for a flight is not in the order: one flight is asked for as it was before', () => {
  assert.deepEqual(askedOf(flights({ ...HIND, airfieldId: null })), [HIND]);
  assert.deepEqual(askedOf(flights({ ...HIND, airfieldId: null, role: undefined, crew: undefined })), [HIND]);
});

test('each flight says its role and who flies it', () => {
  const list = [{ type: 'Mirage-F1CE', count: 2, role: 'cap', crew: 'ai' },
    { type: 'F-4E-45MC', count: 2, airfieldId: 7, role: 'sead' }, HIND];
  assert.deepEqual(askedOf(flights(...list)), list);
});

test('a role that the type cannot have in that year is left to the generator, and comes back with the year', () => {
  const late = flights({ type: 'Ka-50', count: 2, role: 'strike' });
  assert.deepEqual(askedOf(late), [{ type: 'Ka-50', count: 2 }]);
  assert.deepEqual(askedOf({ ...late, period: 'modern' }), [{ type: 'Ka-50', count: 2, role: 'strike' }]);
});

test('a role is refused with its reason', () => {
  const why = (type, year) => Object.fromEntries(roleOptions(type, year, tables).filter((option) => option.why)
    .map(({ role, why: { code, params } }) => [role, params.year ?? code]));
  assert.deepEqual(why('F-4E-45MC', 1985), {});
  assert.deepEqual(why('Mirage-F1CE', 1985), { sead: 'NO_WEAPON' });
  assert.deepEqual(why('UH-1H', 1985), { sead: 'NO_WEAPON', cap: 'NO_TASK', escort: 'NO_TASK' });
  assert.deepEqual(why('F-16C_50', 1983), { strike: 1984, support: 1984, sead: 1984, cap: 1984, escort: 1984 });
  // what carries no weapon at all has none of these roles, whatever its tasks in DCS
  assert.deepEqual(Object.keys(why('C-130J-30', 2008)), FLIGHT_ROLES);
  assert.deepEqual([tooRecent('F-16C_50', 1985, tables), tooRecent('F-4E-45MC', 1985, tables)], [1991, null]);
});

test('an order with roles is one that the generator takes', () => {
  const { summary, refused } = drawn(flights({ type: 'F-4E-45MC', count: 2, role: 'sead' }, HIND));
  assert.ok(summary, JSON.stringify(refused));
});

// ---- those who keep the sky, and who they meet

test('a flight that keeps the sky ticks the fighters; the last one that goes takes them away, unless the user asked for them', () => {
  const [cap, escort] = ['cap', 'escort'].map((role) => ({ type: 'F-15C', count: 2, role }));
  const withCards = (order, list) => ({ ...order, ...withFoes(null, order, { flights: list }) });
  const start = { ...freshOrder(), flights: [HIND] };
  assert.equal(start.fighters, false);
  for (const one of [cap, escort, { type: 'F-15C', count: 2 }]) assert.equal(withCards(start, [HIND, one]).fighters, true, one.role);
  assert.equal(withCards(start, [HIND, { type: 'F-4E-45MC', count: 2, role: 'strike' }]).fighters, false);
  const called = withCards(start, [HIND, cap]);
  assert.equal(withCards(called, [HIND]).fighters, false);
  const unticked = { ...called, fighters: false, isCalled: false };
  assert.equal(withCards(unticked, [HIND, { ...cap, count: 4 }]).fighters, false, 'the box is obeyed as long as nobody else keeps the sky');
  assert.equal(withCards(unticked, [HIND, cap, escort]).fighters, true);
  assert.equal(withCards({ ...start, fighters: true }, [HIND]).fighters, true);
  assert.deepEqual(engineOrder(unticked, blank()).extras.fighters, false);
});

test('the planes that go with helicopters are for the AI, those that go alone for the pilots', () => {
  const eagle = { type: 'F-15C', count: 2, role: 'cap' };
  assert.deepEqual(crewFor([HIND, HIND], 1, 'F-15C', tables), { crew: 'ai' });
  assert.deepEqual([crewFor([HIND], 0, 'F-15C', tables), crewFor([HIND, eagle], 1, 'F-4E-45MC', tables), crewFor([HIND, eagle], 1, 'UH-1H',
    tables)], [{}, {}, {}]);
});

// ---- « Compose for me »

const missions = ['blue', 'red'].flatMap((side) => [1986, 2008].map((year) => ({ side, year })));

test('helicopters alone are what the form starts from', () => {
  for (const mission of missions) assert.equal(presetOf(freshOrder(), mission, tables), 'alone');
});

test('each set only has aircraft that existed that year, that a player can fly, and that can do what they are asked', () => {
  for (const side of ['blue', 'red'])
    for (let year = 1960; year <= 2020; year += 1)
      for (const preset of PRESETS) {
        const { flights: list } = composed(preset, { side, year }, tables);
        assert.equal(list.length >= 1 && list.length <= 6, true);
        for (const { type, role } of list.slice(1)) {
          assert.equal(tooRecent(type, year, tables), null, `${type} in ${year}`);
          assert.equal(flightRole({ type, role }, year, tables), role, `${type}, ${role} in ${year}`);
          assert.ok(type in tables.threatWeights.aircraft && tables.aircraft.types[type].task, type);
        }
      }
});

test('East and West each fly their own, in both periods', () => {
  const full = (side, year) => composed('full', { side, year }, tables),
    typesOf = ({ flights: list }) => list.map(({ type, role = '' }) => `${type} ${role}`.trim());
  assert.deepEqual(typesOf(full('blue', 1986)), ['Mi-24P', 'F-4E-45MC strike', 'Mirage-F1CE cap', 'F-4E-45MC sead']);
  assert.deepEqual(typesOf(full('blue', 2008)), ['Mi-24P', 'A-10C strike', 'M-2000C cap', 'F-16C_50 sead']);
  assert.deepEqual(typesOf(full('red', 1986)), ['Mi-24P', 'Su-25 strike', 'MiG-21Bis cap']);
  assert.deepEqual(full('red', 1986).missing, [{ role: 'sead', from: 1990 }], 'the Su-25T is the first of the East that one can fly');
  assert.deepEqual(typesOf(full('red', 2008)), ['Mi-24P', 'Su-25 strike', 'MiG-29S cap', 'Su-25T sead']);
});

test('what was composed follows the side and the year; what somebody made stays', () => {
  const [before, after] = [{ side: 'blue', year: 1986 }, { side: 'red', year: 2008 }];
  const { flights: list } = composed('full', before, tables);
  assert.deepEqual(flightsFor({ flights: list }, before, after, tables), composed('full', after, tables).flights);
  const mine = list.with(1, { ...list[1], count: 3 });
  assert.equal(flightsFor({ flights: mine, preset: 'full' }, before, after, tables), mine);
  assert.equal(presetOf({ flights: mine, preset: 'full' }, before, tables), null);
  assert.equal(presetOf({ flights: list.with(1, { ...list[1], crew: undefined }) }, before, tables), null, 'pilots fly one of them');
});

test('a set that lacks an aircraft one year has it back another year', () => {
  const [east, later] = [1986, 2008].map(year => ({ side: 'red', year })), { flights: list } = composed('full', east, tables);
  assert.equal(presetOf({ flights: list, preset: 'full' }, east, tables), 'full', 'and not the other set, which is the same that year');
  assert.deepEqual(flightsFor({ flights: list, preset: 'full' }, east, later, tables), composed('full', later, tables).flights);
});

test('the generator takes each set', () => {
  for (const mission of missions)
    for (const preset of PRESETS) {
      const form = flights(...composed(preset, mission, tables).flights), period = mission.year < 1992 ? 'coldWar' : 'modern';
      const { summary, refused } = drawn({ ...form, period, side: mission.side });
      assert.ok(summary, `${preset} ${JSON.stringify(mission)}: ${JSON.stringify(refused)}`);
    }
});

// ---- a flight that is taken off the map

const byAi = (type, role) => ({ type, count: 2, role, crew: 'ai' });
const TOGETHER = [HIND, byAi('F-4E-45MC', 'strike'), byAi('Mirage-F1CE', 'cap'), byAi('F-4E-45MC', 'sead')];
/** The mission after a draw, noted as the page does. */
function play(form, state = blank()) {
  const asked = engineOrder(form, state), { operations } = draw(asked, { terrain: flatland, state, tables });
  return apply(state, withPlaces(operations, asked, state), flatland);
}
const again = (state, seed) => play({ ...lastForm(state), seed }, state);
const flightsIn = (state) => groups(state).filter(({ meta }) => meta?.role === 'flight');
const typesIn = (state) => flightsIn(state).map(({ units: [{ type }] }) => type).sort();
const without = (state, ...some) => apply(state, [{ op: 'delete_objects', input: { evenIfReferenced: true,
  refs: some.map(({ id }) => ({ kind: 'group', id })) } }], flatland);
const flying = (state, type) => flightsIn(state).filter(({ units }) => units[0].type === type);

test('a flight that is taken off the map goes out of the order, and the next draw leaves it out', () => {
  const first = play(flights(...TOGETHER)), [mirages] = flying(first, 'Mirage-F1CE'), after = without(first, mirages);
  assert.deepEqual(outOfOrder(first, after), { again: null });
  assert.deepEqual(lastForm(after).flights.map(({ type }) => type), ['Mi-24P', 'F-4E-45MC', 'F-4E-45MC']);
  assert.deepEqual(typesIn(again(after, 'NEXT')), ['F-4E-45MC', 'F-4E-45MC', 'Mi-24P']);
  assert.equal(lastForm(first).flights.length, 4, 'and undoing one undoes the other');
  const [tanks] = groups(first).filter(({ category, side }) => category === 'vehicle' && side === 'red');
  assert.equal(outOfOrder(first, without(first, tanks)), null, 'the order did not ask for that');
});

test('a flight that was equipped stays that of its own card, whatever goes away before it', () => {
  const first = play(flights(...TOGETHER)), bySlot = (a, b) => a.meta.slot.localeCompare(b.meta.slot);
  const [strike, sead] = flying(first, 'F-4E-45MC').sort(bySlot);
  const named = apply(first, [{ op: 'set_group', input: { groupId: sead.id, name: 'Weasel' } }], flatland);
  const next = again(without(named, strike), 'NEXT');
  assert.deepEqual(typesIn(next), ['F-4E-45MC', 'Mi-24P', 'Mirage-F1CE']);
  assert.equal(flying(next, 'F-4E-45MC')[0].name, 'Weasel');
});

test('an order keeps somebody to fly: the last flight of pilots comes back, and it says so', () => {
  const first = play(flights(...TOGETHER)), [hinds] = flying(first, 'Mi-24P'), after = without(first, hinds);
  assert.equal(outOfOrder(first, after).again.type, 'Mi-24P');
  assert.equal(flying(again(after, 'NEXT'), 'Mi-24P').length, 1);
  // the others can still go, and nothing more is said of the pilots
  const [mirages] = flying(after, 'Mirage-F1CE');
  assert.deepEqual(outOfOrder(after, without(after, mirages)), { again: null });
  const alone = play(flights(HIND));
  assert.equal(outOfOrder(alone, without(alone, ...flightsIn(alone))).again.type, 'Mi-24P');
});

/** The same mission as a version that did not note its cards left it. */
const asBefore = (state) => {
  const { generator } = state.meta, { form } = generator.order;
  const order = { ...generator.order, form: { ...form, flights: form.flights.map(({ placed, ...card }) => card) } };
  return { ...state, meta: { ...state.meta, generator: { ...generator, order } } };
};

test('the order of an older mission is bound to its flights when it is opened: one that is taken away does not come back', () => {
  for (const cards of [TOGETHER, [HIND, { type: 'UH-1H', count: 2 }]]) {
    const first = play(flights(...cards)), opened = withOldCards(asBefore(first));
    assert.deepEqual(opened.meta.generator.order.form.flights, first.meta.generator.order.form.flights);
    const last = flying(opened, cards.at(-1).type).at(-1), after = without(opened, last);
    assert.deepEqual(outOfOrder(opened, after), { again: null });
    assert.equal(flightsIn(again(after, 'NEXT')).length, cards.length - 1);
    // one that the older version had taken away already is not asked for either
    assert.equal(flightsIn(again(withOldCards(without(asBefore(first), last)), 'NEXT')).length, cards.length - 1);
  }
  const noted = play(flights(...TOGETHER));
  assert.equal(withOldCards(noted), noted);
  assert.equal(withOldCards(blank()), blank());
});

test('a flight that was given another aircraft is still that of its card: the next draw adds none', () => {
  const first = play(flights(HIND, { ...byAi('F-4E-45MC', 'strike'), count: 1 })), [phantom] = flying(first, 'F-4E-45MC');
  const changed = apply(first, [{ op: 'set_unit', input: { unitId: phantom.units[0].id, type: 'A-10A' } }], flatland);
  assert.deepEqual(typesIn(again(changed, 'NEXT')), ['A-10A', 'Mi-24P']);
  assert.deepEqual(lastForm(changed).flights.map(({ type }) => type), ['Mi-24P', 'A-10A']);
});
