/** What the form asks of the generator. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GENRES } from '../../../src/engine/genres.js';
import { draw } from '../../../src/engine/draw.js';
import { engineOrder, freshOrder, lastForm, orderFor, outOfOrder, settingOf, withOldCards,
  withPlaces } from '../../../src/ui/panels/asked.js';
import { FLIGHT_ROLES, flightRole, roleOptions, tooRecent } from '../../../src/core/roles.js';
import { coversIn, withCast, withFoes } from '../../../src/ui/panels/cover.js';
import { PRESETS, attackFlight, castFor, castForGenre, composed, crewFor, flightsFor, lacksAttack,
  presetOf } from '../../../src/ui/panels/presets.js';
import { withUsual } from '../../../src/ui/panels/usual.js';
import { groups } from '../../../src/core/views.js';
import { apply, blank, tables } from '../engine/mission_kit.js';
import { flatland } from '../engine/flatland.js';

const HIND = { type: 'Mi-24P', count: 4 };
/** An order whose main flight was chosen. */
const started = () => ({ ...withUsual(freshOrder()), flights: [{ ...HIND, airfieldId: null }] });

const drawn = (form, state = blank()) => draw(engineOrder(form, state), { terrain: flatland, state, tables });

test('the main flight is enough: each genre draws with what the form starts from', () => {
  Object.keys(GENRES).forEach((genre) => {
    const { summary, refused } = drawn({ ...started(), genre, seed: 'START' });
    assert.equal(summary?.genre, genre, JSON.stringify(refused));
  });
});

test('in close support the friendly forces are not asked for twice', () => {
  const asked = (genre) => engineOrder({ ...started(), genre, friendly: true }, blank()).extras.friendly;
  assert.deepEqual([asked('support'), asked('strike')], [false, true]);
});

test('a mission of the first version, whose order has no genre, is a strike', () => {
  const { operations } = drawn({ ...started(), seed: 'OLD' });
  const state = apply(blank(), operations, flatland);
  const { genre, ...form } = state.meta.generator.order.form;
  assert.equal(genre, 'strike');
  const old = { ...state, meta: { ...state.meta, generator: { ...state.meta.generator, order: { ...state.meta.generator.order, form } } } };
  assert.equal(orderFor(old, { ...started(), genre: 'support' }).genre, 'strike');
});

// ---- a mission of several flights

const flights = (...list) => ({ ...started(), seed: 'JOINT', flights: list });
const askedOf = (form) => engineOrder(form, blank()).players.flights;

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
  const start = { ...started(), flights: [HIND] };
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
  assert.deepEqual(crewFor([eagle, eagle], 1, 'Mi-24P', tables), { crew: 'ai' }, 'and helicopters that go with planes too');
  assert.deepEqual(crewFor([{ ...eagle, crew: 'ai' }, eagle], 1, 'Mi-24P', tables), {}, 'somebody has to fly');
});

// ---- « Compose for me »

const VIPER = { type: 'F-16C_50', count: 2, airfieldId: null };
const missions = ['blue', 'red'].flatMap((side) => [1986, 2008].map((year) => ({ genre: 'strike', side, year, seed: 'CAST-1' })));
const compose = (preset, setting, own = HIND) => composed(preset, setting, [own], tables);
const rolesOf = ({ flights: [, ...others] }) => others.map(({ role }) => role);

test('a flight that nobody comes with is alone, and the date of an open mission says the period', () => {
  const first = withUsual(freshOrder()), modern = apply(blank(), [{ op: 'set_date_time', input: { date: '2010-06-01' } }], flatland);
  assert.equal(presetOf(first, settingOf(null, first), tables), 'alone');
  for (const mission of missions) assert.equal(presetOf(started(), mission, tables), 'alone');
  assert.deepEqual([blank(), modern].map((state) => withUsual(orderFor(state, freshOrder())).period), ['coldWar', 'modern']);
});

test('those who come do what the main flight does not, and there is somebody to cover', () => {
  const roles = (own, year = 2008) => ['alone', 'supported', 'full'].map((preset) =>
    rolesOf(compose(preset, { genre: 'strike', side: 'blue', year, seed: 'A' }, own)).join(' '));
  assert.deepEqual(roles({ ...VIPER, role: 'strike' }), ['', 'cap', 'cap sead']);
  assert.deepEqual(roles({ ...VIPER, role: 'support' }), ['', 'cap', 'cap sead']);
  assert.deepEqual(roles(VIPER), ['', 'cap', 'cap sead'], 'without a role, it has the attack');
  assert.deepEqual(roles({ ...VIPER, role: 'cap' }), ['', 'strike', 'strike sead']);
  assert.deepEqual(roles({ ...VIPER, role: 'sead' }), ['', 'strike cap', 'strike cap escort']);
  assert.deepEqual(roles({ ...VIPER, role: 'escort' }), ['', 'strike', 'strike cap sead']);
  assert.deepEqual(roles({ type: 'F-15C', count: 2 }), ['', 'strike', 'strike sead'], 'it can do nothing else than cover');
  for (const type of ['UH-1H', 'AH-64D_BLK_II', 'C-130J-30'])
    assert.deepEqual(roles({ type, count: 2 }), ['', 'strike cap', 'strike cap sead'], type);
});

test('each set only has aircraft that existed that year, that a player can fly, and that can do what they are asked', () => {
  for (const side of ['blue', 'red'])
    for (let year = 1944; year <= 2024; year += 1)
      for (const [role, first] of [['strike', 1944], ['cap', 1944], ['escort', 1944], ['sead', side === 'blue' ? 1965 : 1990]]) {
        const cast = castFor(role, { side, year }, tables);
        assert.equal(cast.length > 0, year >= first, `${side}, ${role} in ${year}`);
        for (const type of cast) {
          assert.equal(tooRecent(type, year, tables), null, `${type} in ${year}`);
          assert.equal(flightRole({ type, role }, year, tables), role, `${type}, ${role} in ${year}`);
          assert.ok(type in tables.threatWeights.aircraft && tables.aircraft.types[type].task, type);
        }
      }
});

test('the aircraft change with the number of the draw, and the same number casts the same ones', () => {
  for (const { side, year } of missions)
    for (const role of ['strike', 'cap']) {
      const seeds = Array.from({ length: 60 }, (_, i) => `N-${i}`), all = castFor(role, { side, year }, tables);
      const typeOf = (seed) => compose('full', { side, year, seed }).flights.find((flight) => flight.role === role).type;
      assert.ok(all.length > 1 && new Set(seeds.map(typeOf)).size > 1, `${side} ${role} in ${year}: ${all}`);
      assert.deepEqual(seeds.map(typeOf), seeds.map(typeOf));
    }
  const [east] = missions.filter(({ side, year }) => side === 'red' && year === 1986);
  assert.deepEqual(compose('full', east).missing, [{ role: 'sead', from: 1990 }], 'the Su-25T is the first of the East that one can fly');
});

/** The cards after a change of the setting, or of the first flight. */
const after = (order, before, setting, own) => flightsFor({ ...order, setting: before },
  { flights: own ? order.flights.with(0, own) : order.flights, setting }, tables);

test('what was composed follows the side, the year, the number and the main flight; what somebody made stays', () => {
  const [before, , , later] = missions, { flights: list } = compose('full', before);
  assert.deepEqual(after({ flights: list }, before, later), compose('full', later).flights);
  assert.deepEqual(after({ flights: list }, before, { ...before, seed: 'B' }), compose('full', { ...before, seed: 'B' }).flights);
  const cover = { type: 'F-15C', count: 2, role: 'cap' };
  assert.deepEqual(after({ flights: list, preset: 'full' }, before, before, cover), compose('full', before, cover).flights);
  const mine = list.with(1, { ...list[1], count: 3 });
  assert.equal(after({ flights: mine, preset: 'full' }, before, later), mine);
  assert.equal(presetOf({ flights: mine, preset: 'full' }, before, tables), null);
  assert.equal(presetOf({ flights: list.with(1, { ...list[1], crew: undefined }) }, before, tables), null, 'pilots fly one of them');
});

test('an aircraft chosen by hand is still of the set: it stays with another number, and goes with its side', () => {
  const [west, , east] = missions, { flights: list } = compose('full', west);
  const { cast, ...first } = list[1], mine = list.with(1, { ...first, type: 'A-10A' }), other = { ...west, seed: 'OTHER' };
  assert.equal(presetOf({ flights: mine, preset: 'full' }, west, tables), 'full');
  assert.equal(after({ flights: mine }, west, other)[1].type, 'A-10A');
  assert.deepEqual(after({ flights: mine }, west, other)[2], compose('full', other).flights[2]);
  assert.deepEqual(after({ flights: mine, preset: 'full' }, west, east), compose('full', east).flights);
});

test('another number leaves the flights that were drawn already', () => {
  const setting = settingOf(null, started()), { flights: list } = compose('full', setting);
  const form = { ...started(), flights: list, preset: 'full' };
  const placed = { ...form, flights: list.map((card, i) => ({ ...card, placed: i + 1 })) };
  const seeds = Array.from({ length: 20 }, (_, i) => `N-${i}`);
  const typesAt = (order, seed) => ({ ...order, ...withCast(null, order, { seed }) }).flights.map(({ type }) => type).join();
  assert.ok(new Set(seeds.map((seed) => typesAt(form, seed))).size > 1);
  assert.deepEqual([...new Set(seeds.map((seed) => typesAt(placed, seed)))], [list.map(({ type }) => type).join()]);
});

test('a set that lacks an aircraft one year has it back another year', () => {
  const [, , east, later] = missions, { flights: list } = compose('full', east);
  assert.equal(presetOf({ flights: list, preset: 'full' }, east, tables), 'full', 'and not the other set, which is the same that year');
  assert.deepEqual(after({ flights: list, preset: 'full' }, east, later).map(({ role }) => role), [undefined, 'strike', 'cap', 'sead']);
});

test('the sets of an order of the versions before are known again, with the aircraft that they had', () => {
  const old = { flights: [{ ...HIND, airfieldId: null }, ...[['F-4E-45MC', 'strike'], ['Mirage-F1CE', 'cap'], ['F-4E-45MC', 'sead']]
    .map(([type, role]) => ({ type, count: 2, airfieldId: null, role, crew: 'ai' }))], preset: 'full' };
  assert.equal(presetOf(old, missions[0], tables), 'full');
  assert.deepEqual(after(old, missions[0], { ...missions[0], seed: 'OTHER' }), old.flights);
  const aiFirst = [{ type: 'Mirage-F1CE', count: 2, role: 'cap', crew: 'ai' }, HIND];
  assert.equal(presetOf({ flights: aiFirst }, missions[0], tables), null);
  assert.equal(composed('supported', missions[0], aiFirst, tables).flights[0], HIND, 'the main flight is the one with players');
});

test('the generator takes each set, whatever one flies', () => {
  const years = { coldWar: 1986, modern: 2008 };
  const own = [HIND, { type: 'F-16C_50', count: 2, role: 'sead' }, { type: 'F-15C', count: 2 }, { type: 'Su-25', count: 2 },
    { type: 'A-10A', count: 2, role: 'strike' }, { type: 'MiG-21Bis', count: 2, role: 'cap' }];
  for (const [i, flight] of own.entries())
    for (const side of ['blue', 'red'])
      for (const [period, year] of Object.entries(years)) {
        const preset = PRESETS[i % 2 + 1], form = { ...started(), seed: `EACH-${i}`, side, period };
        form.flights = composed(preset, settingOf(null, form), [flight], tables).flights;
        const { summary, refused } = drawn(form);
        assert.ok(summary, `${preset} ${flight.type} ${side} ${year}: ${JSON.stringify(refused)}`);
        assert.equal(summary.package.flights.length, form.flights.length);
      }
  const form = { ...started(), period: 'modern', flights: compose('full', missions[1], VIPER).flights };
  assert.deepEqual(drawn(form).summary.package.flights.map(({ role }) => role).sort(), ['cap', 'sead', 'strike'],
    'the attack is left to it');
});

// ---- an aircraft that is left to the draw

const isRotor = ({ type }) => tables.aircraft.types[type].helicopter;
const castIn = (order) => engineOrder(order, blank()).form.flights;

test('without a choice, the draw takes what suits the genre, the side and the year, and the same number takes the same', () => {
  const seeds = Array.from({ length: 12 }, (_, i) => `ANY-${i}`), models = new Set(), rotors = {};
  for (const genre of Object.keys(GENRES))
    for (const side of ['blue', 'red'])
      for (const period of ['coldWar', 'modern']) {
        const order = { ...withUsual(freshOrder()), genre, side, period }, mains = seeds.map((seed) => castIn({ ...order, seed })[0]);
        const { kinds } = castForGenre(settingOf(null, order), tables);
        for (const main of mains) {
          assert.ok(kinds.flat().includes(main.type) && main.cast, `${main.type} for ${genre}`);
          assert.equal(flightRole(main, settingOf(null, order).year, tables), main.role);
          models.add(main.type);
          rotors[genre] = rotors[genre] || isRotor(main);
        }
        assert.deepEqual(seeds.map((seed) => castIn({ ...order, seed })[0]), mains);
      }
  assert.ok(models.size > 8);
  assert.deepEqual(rotors, { strike: false, support: true, interdiction: true, airDefence: false });
});

test('« Compose for me » follows the genre when the aircraft is left to the draw, and what was drawn stays of its set', () => {
  const wanted = { strike: 'cap sead', support: 'cap sead', interdiction: 'cap sead', airDefence: 'strike cap escort' };
  for (const [genre, roles] of Object.entries(wanted))
    for (const seed of ['A', 'B', 'C']) {
      const order = { ...withUsual(freshOrder()), genre, seed }, setting = settingOf(null, order);
      const { flights, missing } = composed('full', setting, order.flights, tables);
      assert.deepEqual([flights.slice(1).map(({ role }) => role).join(' '), missing], [roles, []], genre);
      const cast = castIn({ ...order, flights });
      assert.deepEqual(cast.slice(1), flights.slice(1));
      assert.equal(presetOf({ flights: cast, preset: 'full' }, setting, tables), 'full', `${genre} ${cast[0].type}`);
    }
});

test('the generator takes an order in which nothing was chosen, alone or composed', () => {
  for (const genre of Object.keys(GENRES))
    for (const side of ['blue', 'red'])
      for (const period of ['coldWar', 'modern'])
        for (const preset of PRESETS) {
          const form = { ...withUsual(freshOrder()), genre, side, period, seed: `FREE-${preset}` };
          form.flights = composed(preset, settingOf(null, form), form.flights, tables).flights;
          const { summary, refused } = drawn(form);
          assert.ok(summary, `${genre} ${side} ${period} ${preset}: ${JSON.stringify(refused)}`);
          assert.equal(summary.flights.length, form.flights.length, `${genre} ${side} ${period} ${preset}`);
        }
});

test('what was drawn stays with another number, and goes back to the draw with another side or a genre that it does not suit', () => {
  const state = play({ ...withUsual(freshOrder()), genre: 'support', seed: 'KEEP' }), form = lastForm(state), [main] = form.flights;
  assert.ok(main.cast && main.type && main.placed);
  const changed = (changes, order = form) => withCast(state, order, changes).flights[0];
  assert.deepEqual(changed({ seed: 'OTHER' }) ?? main, main);
  assert.equal(lastForm(again(state, 'OTHER')).flights[0].type, main.type);
  assert.deepEqual(changed({ side: 'red' }), { count: 2, airfieldId: null, type: null, placed: main.placed });
  const hind = { ...form, side: 'red', flights: [{ ...HIND, airfieldId: null, role: 'support', cast: true }] };
  assert.deepEqual([changed({ genre: 'interdiction' }, hind).type, changed({ genre: 'interdiction' }, hind).role], ['Mi-24P', 'strike']);
  assert.equal(changed({ genre: 'strike' }, hind).type, null);
  assert.equal(changed({ genre: 'strike' }, { ...hind, flights: [HIND] }).type, 'Mi-24P', 'one that was chosen stays');
});

test('a flight that keeps the sky calls the fighters before its aircraft is known', () => {
  const order = { ...withUsual(freshOrder()), flights: [HIND, { type: null, count: 2, role: 'cap', crew: 'ai' }] };
  assert.deepEqual(coversIn(null, order), ['cap']);
  assert.equal(castIn(order)[1].role, 'cap');
});

test('an aircraft that attacks nothing is said, until somebody attacks', () => {
  const [setting] = missions, lacks = (...flights) => lacksAttack(flights, setting.year, tables);
  const [carrier, eagle] = [{ type: 'C-130J-30', count: 2 }, { type: 'F-15C', count: 2 }];
  const alone = [carrier, { type: 'CH-47Fbl1', count: 2 }, eagle, HIND, { type: null, count: 2 }];
  assert.deepEqual(alone.map((flight) => lacks(flight)), [true, true, true, false, false]);
  const attack = attackFlight(setting, tables);
  assert.equal(flightRole(attack, setting.year, tables), 'strike');
  const others = [eagle, { type: 'F-4E-45MC', role: 'cap' }, attack, HIND];
  assert.deepEqual(others.map((flight) => lacks(carrier, flight)), [true, true, false, false]);
  const { summary } = drawn({ ...started(), flights: [{ ...carrier, airfieldId: null }, attack] });
  assert.equal(summary.flights.length, 2);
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
