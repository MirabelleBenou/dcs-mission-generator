/** What the form asks of the generator. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GENRES } from '../../../src/engine/genres.js';
import { draw } from '../../../src/engine/draw.js';
import { engineOrder, freshOrder, lastForm, orderFor, outOfOrder, settingOf, withOldCards,
  withPlaces } from '../../../src/ui/panels/asked.js';
import { FLIGHT_ROLES, flightRole, roleOptions, tooRecent } from '../../../src/core/roles.js';
import { coversIn, withCast, withFoes } from '../../../src/ui/panels/cover.js';
import { SUPPORTS, isPiloted, supportOf, withoutFlight } from '../../../src/ui/panels/cards.js';
import { castFor, chosenRole, castForGenre, firstYear, lacksAttack, recast, roleFor, supportsFor, withAi
  } from '../../../src/ui/panels/cast.js';
import { withUsual } from '../../../src/ui/panels/usual.js';
import { groups } from '../../../src/core/views.js';
import { apply, blank, orderWith, tables } from '../engine/mission_kit.js';
import { flatland } from '../engine/flatland.js';

const HIND = { type: 'Mi-24P', count: 4 };
/** An order whose flight was chosen. */
const started = () => ({ ...withUsual(freshOrder()), flights: [{ ...HIND, airfieldId: null }] });

const drawn = (form, state = blank()) => draw(engineOrder(form, state), { terrain: flatland, state, tables });

test('one flight is enough: each genre draws with what the form starts from', () => {
  Object.keys(GENRES).forEach((genre) => {
    const { summary, refused } = drawn({ ...started(), genre, seed: 'START' });
    assert.equal(summary?.genre, genre, JSON.stringify(refused));
  });
});

test('in close support the friendly forces are not asked for twice', () => {
  const asked = (genre) => engineOrder({ ...started(), genre, friendly: true }, blank()).extras.friendly;
  assert.deepEqual([asked('support'), asked('strike')], [false, true]);
});

test('the sizes of two forces are only asked of a close support, and only those that somebody chose', () => {
  const asked = (changes) => engineOrder({ ...started(), genre: 'support', ...changes }, blank()).forces;
  assert.deepEqual([asked({}), asked({ theirSize: undefined, ourSize: undefined })], [undefined, undefined]);
  assert.deepEqual(asked({ theirSize: 'large' }), { enemy: 'large' });
  assert.deepEqual(asked({ theirSize: 'large', ourSize: 'small' }), { enemy: 'large', friends: 'small' });
  assert.equal(asked({ genre: 'strike', theirSize: 'large' }), undefined);
});

test('the sizes that were chosen are those of the next draw', () => {
  const { operations } = drawn({ ...started(), genre: 'support', seed: 'SIZE', theirSize: 'large', ourSize: 'small' });
  const { theirSize, ourSize } = lastForm(apply(blank(), operations, flatland));
  assert.deepEqual([theirSize, ourSize], ['large', 'small']);
});

test('what a training was asked of its two forces is what « Generate… » starts from', () => {
  const order = orderWith({ genre: 'support', forces: { enemy: 'large' }, fight: { starts: 'before', minutes: 5 } });
  const state = apply(blank(), draw(order, { terrain: flatland, state: blank(), tables }).operations, flatland);
  assert.equal(lastForm(state), null, 'as a training, it keeps no form');
  const { theirSize, ourSize, fightStart, fightMinutes } = orderFor(state, started());
  assert.deepEqual([theirSize, ourSize, fightStart, fightMinutes], ['large', 'any', 'before', 5]);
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
  const said = list.with(2, { ...HIND, role: 'strike' });
  assert.deepEqual(askedOf(flights(...list)), said, 'and one of which nothing was said, what its card says');
});

test('a role whose weapons come later stands; one that DCS does not give the type is left to the generator', () => {
  const late = flights({ type: 'Ka-50', count: 2, role: 'strike' });
  assert.deepEqual(askedOf(late), [{ type: 'Ka-50', count: 2, role: 'strike' }]);
  assert.deepEqual(askedOf(flights({ type: 'Ka-50', count: 2, role: 'escort' })), [{ type: 'Ka-50', count: 2 }]);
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

// ---- what the AI does for a flight

const VIPER = { type: 'F-16C_50', count: 2, airfieldId: null };
const missions = ['blue', 'red'].flatMap((side) => [1986, 2008].map((year) => ({ genre: 'strike', side, year, seed: 'CAST-1' })));
/** The cards with all the support that is asked for the flight at a place, one box after the other. */
const helped = (list, setting, roles = SUPPORTS, index = 0) => roles
  .reduce((cards, role) => withAi(cards, role, { setting, tables, index }), list);
const rolesFor = (list, index = 0) => list.filter((card) => card.for === index).map(({ role }) => role);

test('a new order has one flight of players, up to the draw and without support; the date of an open mission says the period', () => {
  const first = withUsual(freshOrder()), modern = apply(blank(), [{ op: 'set_date_time', input: { date: '2010-06-01' } }], flatland);
  assert.deepEqual(first.flights, [{ type: null, count: 2, airfieldId: null }]);
  assert.deepEqual([blank(), modern].map((state) => withUsual(orderFor(state, freshOrder())).period), ['coldWar', 'modern']);
});

test('without a role, a flight does what the kind of mission asks, or what its aircraft can', () => {
  const roleIn = (genre, type, year = 2008) => roleFor({ type }, { genre, side: 'blue', year, seed: 'A' }, tables);
  assert.deepEqual(Object.keys(GENRES).map((genre) => roleIn(genre, 'F-16C_50')), ['strike', 'support', 'strike', 'sead', 'support']);
  assert.deepEqual(Object.keys(GENRES).map((genre) => roleIn(genre, null)), ['strike', 'support', 'strike', 'sead', 'transport']);
  assert.deepEqual(['UH-1H', 'Mi-24P', 'AH-64D_BLK_II'].map((type) => roleIn('transport', type)), ['transport', 'transport', 'support']);
  assert.equal(roleFor({ type: 'Mi-8MT', role: 'transport' }, { genre: 'strike', side: 'red', year: 1985, seed: 'A' }, tables), 'strike',
    'who takes men has nobody to take in another kind of mission');
  assert.deepEqual([['strike', 'F-15C'], ['airDefence', 'A-10A'], ['airDefence', 'Mi-24P'], ['strike', 'C-130J-30']]
    .map((one) => roleIn(...one)), ['cap', 'strike', 'strike', null]);
  assert.equal(roleIn('strike', 'F-16C_50', 1983), 'strike', 'before its time, it still does what it was made for');
});

test('only what makes sense for a flight is proposed: nobody goes over who holds the sky, nor beside helicopters', () => {
  const offered = (own, year = 2008) => supportsFor(own, { genre: 'strike', side: 'blue', year, seed: 'A' }, tables).join(' ');
  for (const role of ['strike', 'support', undefined]) assert.equal(offered({ ...VIPER, role }), 'cap sead escort', role);
  assert.deepEqual(['sead', 'cap', 'escort'].map((role) => offered({ ...VIPER, role })), ['cap', 'sead', '']);
  assert.equal(offered({ type: 'F-15C', count: 2 }), 'sead', 'it can do nothing else than cover');
  for (const type of ['UH-1H', 'AH-64D_BLK_II']) assert.equal(offered({ type, count: 2 }), 'cap sead', type);
  assert.equal(offered({ type: 'C-130J-30', count: 2 }), 'cap sead escort');
});

test('a flight that goes takes its support with it, and the others keep theirs', () => {
  const [setting] = missions, two = helped(helped([HIND, VIPER], setting, ['cap', 'sead'], 0), setting, ['escort'], 1);
  assert.deepEqual([rolesFor(two), rolesFor(two, 1)], [['cap', 'sead'], ['escort']]);
  const left = withoutFlight(two, 0);
  assert.deepEqual([left.length, left[0].type, rolesFor(left)], [2, 'F-16C_50', ['escort']]);
  assert.deepEqual(rolesFor(withoutFlight(two, supportOf(two, 0, 'cap'))), ['sead']);
  assert.deepEqual(withoutFlight([HIND], 0), [], 'and nobody at all is an order too');
});

test('the draw only takes aircraft that existed that year, that a player can fly, and that can do what they are asked', () => {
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
      const typeOf = (seed) => helped([HIND], { side, year, seed }, [role])[1].type;
      assert.ok(all.length > 1 && new Set(seeds.map(typeOf)).size > 1, `${side} ${role} in ${year}: ${all}`);
      assert.deepEqual(seeds.map(typeOf), seeds.map(typeOf));
    }
  const [east] = missions.filter(({ side, year }) => side === 'red' && year === 1986);
  assert.deepEqual(helped([HIND], east).map(({ role }) => role), [undefined, 'cap', 'escort']);
  assert.equal(firstYear('sead', east, tables), 1990, 'the Su-25T is the first of the East that one can fly');
});

/** The cards after a change of the setting, or of the first flight. */
const after = (list, before, setting, own) => recast({ flights: list, setting: before },
  { flights: own ? list.with(0, own) : list, setting }, tables);

test('what the AI flies follows the side, the year and the number; what somebody chose stays, as long as its side does', () => {
  const [west, , east, later] = missions, list = helped([VIPER], west), other = { ...west, seed: 'OTHER' };
  assert.deepEqual(after(list, west, later), helped([VIPER], later));
  assert.deepEqual(after(list, west, { ...west, seed: 'B' }), helped([VIPER], { ...west, seed: 'B' }));
  assert.deepEqual(after(list, west, { ...west, genre: 'interdiction' }), list);
  const { cast, ...first } = list[1], mine = list.with(1, { ...first, type: 'F-4E-45MC', count: 3 });
  assert.deepEqual(after(mine, west, other)[1], mine[1]);
  assert.equal(after(mine, west, { ...west, year: 1955 })[1].type, 'F-4E-45MC', 'nobody flew it yet: the author still may');
  const [, cover, escort] = after(mine, west, east);
  assert.deepEqual([cover.role, cover.count, cover.cast, escort.role], ['cap', 3, true, 'escort']);
  assert.ok(castFor('cap', east, tables).includes(cover.type));
});

test('what makes no sense any more goes: with the role of the flight, with its aircraft, or with the kind of mission', () => {
  const [west] = missions, list = helped([VIPER], { ...west, year: 2008 }), modern = { ...west, year: 2008 };
  const left = (own, setting = modern) => rolesFor(after(list, modern, setting, own));
  assert.deepEqual([left({ ...VIPER, role: 'cap' }), left({ ...VIPER, role: 'sead' }), left(HIND), left(VIPER)],
    [['sead'], ['cap'], ['cap', 'sead'], SUPPORTS]);
  assert.deepEqual(left(VIPER, { ...modern, genre: 'airDefence' }), ['cap']);
  const led = [HIND, { type: 'F-15C', count: 2, airfieldId: null, role: 'escort', crew: 'ai', for: 0 }];
  // one that an older order had is the business of the user
  assert.deepEqual(rolesFor(after(led, modern, { ...modern, genre: 'support' })), ['escort']);
});

test('another number leaves the flights that were drawn already', () => {
  const form = { ...started(), flights: helped(started().flights, settingOf(null, started())) };
  const placed = { ...form, flights: form.flights.map((card, i) => ({ ...card, placed: i + 1 })) };
  const seeds = Array.from({ length: 20 }, (_, i) => `N-${i}`);
  const typesAt = (order, seed) => ({ ...order, ...withCast(null, order, { seed }) }).flights.map(({ type }) => type).join();
  assert.ok(new Set(seeds.map((seed) => typesAt(form, seed))).size > 1);
  assert.deepEqual([...new Set(seeds.map((seed) => typesAt(placed, seed)))], [form.flights.map(({ type }) => type).join()]);
});

test('the generator takes a flight with all its support, whatever one flies', () => {
  const years = { coldWar: 1986, modern: 2008 };
  const own = [HIND, { type: 'F-16C_50', count: 2, role: 'sead' }, { type: 'F-15C', count: 2 }, { type: 'Su-25', count: 2 },
    { type: 'A-10A', count: 2, role: 'strike' }, { type: 'MiG-21Bis', count: 2, role: 'cap' }];
  for (const [i, flight] of own.entries())
    for (const side of ['blue', 'red'])
      for (const [period, year] of Object.entries(years)) {
        const form = { ...started(), seed: `EACH-${i}`, side, period }, setting = settingOf(null, form);
        form.flights = helped([flight], setting, supportsFor(flight, setting, tables));
        const { summary, refused } = drawn(form);
        assert.ok(summary, `${flight.type} ${side} ${year}: ${JSON.stringify(refused)}`);
        assert.equal(summary.package?.flights.length ?? 1, form.flights.length);
      }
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
        const setting = settingOf(null, order), { kinds, role } = castForGenre(setting, tables);
        for (const main of mains) {
          assert.ok(kinds.flat().includes(main.type) && main.cast, `${main.type} for ${genre}`);
          assert.equal(roleFor(main, setting, tables), role);
          assert.equal(chosenRole({ type: main.type, role }, setting, tables), role);
          assert.equal(main.role, undefined, 'nobody chose what it does');
          models.add(main.type);
          rotors[genre] = rotors[genre] || isRotor(main);
        }
        assert.deepEqual(seeds.map((seed) => castIn({ ...order, seed })[0]), mains);
      }
  assert.ok(models.size > 8);
  assert.deepEqual(rotors, { strike: false, support: true, interdiction: true, airDefence: false, transport: true });
});

test('nobody is drawn a helicopter that is to have an escort', () => {
  for (const seed of Array.from({ length: 12 }, (_, i) => `ESCORT-${i}`)) {
    const order = { ...withUsual(freshOrder()), genre: 'support', seed };
    const flights = helped(order.flights, settingOf(null, order), ['escort']);
    assert.equal(isRotor(castIn({ ...order, flights })[0]), false, seed);
  }
});

test('the generator takes an order in which nothing was chosen, alone or with all its support', () => {
  for (const genre of Object.keys(GENRES))
    for (const side of ['blue', 'red'])
      for (const period of ['coldWar', 'modern'])
        for (const most of [0, 1, 3]) {
          const form = { ...withUsual(freshOrder()), genre, side, period, seed: `FREE-${most}` }, setting = settingOf(null, form);
          form.flights = helped(form.flights, setting, supportsFor(form.flights[0], setting, tables).slice(0, most));
          const { summary, refused } = drawn(form);
          assert.ok(summary, `${genre} ${side} ${period} ${most}: ${JSON.stringify(refused)}`);
          assert.equal(summary.flights.length, form.flights.length, `${genre} ${side} ${period} ${most}`);
        }
});

test('what was drawn stays with another number, and goes back to the draw with another side or a genre that it does not suit', () => {
  const state = play({ ...withUsual(freshOrder()), genre: 'support', seed: 'KEEP' }), form = lastForm(state), [main] = form.flights;
  assert.ok(main.cast && main.type && main.placed);
  const changed = (changes, order = form) => ({ ...order, ...withCast(state, order, changes) }).flights[0];
  assert.deepEqual(changed({ seed: 'OTHER' }), main);
  assert.equal(lastForm(again(state, 'OTHER')).flights[0].type, main.type);
  assert.deepEqual(changed({ side: 'red' }), { count: 2, airfieldId: null, type: null, placed: main.placed });
  const hind = { ...form, side: 'red', flights: [{ ...HIND, airfieldId: null, cast: true }] };
  assert.equal(changed({ genre: 'interdiction' }, hind).type, 'Mi-24P');
  assert.equal(changed({ genre: 'strike' }, hind).type, null);
  assert.equal(changed({ genre: 'strike' }, { ...hind, flights: [HIND] }).type, 'Mi-24P', 'one that was chosen stays');
});

test('a flight that keeps the sky calls the fighters before its aircraft is known', () => {
  const order = { ...withUsual(freshOrder()), flights: [HIND, { type: null, count: 2, role: 'cap', crew: 'ai' }] };
  assert.deepEqual(coversIn(null, order), ['cap']);
  assert.equal(castIn(order)[1].role, 'cap');
});

test('an aircraft that attacks nothing is said, until somebody attacks', () => {
  const [setting] = missions, lacks = (...flights) => lacksAttack(flights, setting, tables);
  const [carrier, eagle] = [{ type: 'C-130J-30', count: 2 }, { type: 'F-15C', count: 2 }];
  const alone = [carrier, { type: 'CH-47Fbl1', count: 2 }, eagle, HIND, { type: null, count: 2 }];
  assert.deepEqual(alone.map((flight) => lacks(flight)), [true, true, true, false, false]);
  const [attack] = withAi([], 'strike', { setting, tables });
  assert.equal(flightRole(attack, setting.year, tables), 'strike');
  const others = [eagle, { type: 'F-4E-45MC', role: 'cap' }, attack, HIND, { type: 'F-4E-45MC', role: 'sead', crew: 'ai', for: 0 }];
  assert.deepEqual(others.map((flight) => lacks(carrier, flight)), [true, true, false, false, true]);
  assert.equal(lacks(), false, 'without anybody, there is nothing to say');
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
  assert.deepEqual(outOfOrder(first, after), { again: null, withIt: 0 });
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
  assert.deepEqual(outOfOrder(after, without(after, mirages)), { again: null, withIt: 0 });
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
    assert.deepEqual(outOfOrder(opened, after), { again: null, withIt: 0 });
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

test('a flight of players that is taken off the map goes out of the order with its support', () => {
  const setting = settingOf(null, started()), list = helped(helped([HIND, { type: 'A-10A', count: 2, airfieldId: null }], setting, ['cap']),
    setting, ['sead'], 1);
  const first = play(flights(...list)), after = without(first, ...flying(first, 'Mi-24P'));
  assert.deepEqual(outOfOrder(first, after), { again: null, withIt: 1 });
  const { flights: left } = lastForm(after);
  assert.deepEqual([left.length, left[0].type, left[1].role, left[1].for], [2, 'A-10A', 'sead', 0]);
  assert.equal(flightsIn(again(after, 'NEXT')).length, 2);
});

// ---- the orders of the versions before: one main flight, a set of others, and a box that said whether there were any

/** The mission as the version 0.5.0 left it. */
const asOld = (state, changes) => {
  const { generator } = state.meta, form = { ...generator.order.form, withFlights: true, preset: 'full', ...changes };
  return { ...state, meta: { ...state.meta, generator: { ...generator, order: { ...generator.order, form } } } };
};

test('the main flight of an older order is the first of the players, with those of the AI that can help it as its support', () => {
  const cards = [{ ...HIND, airfieldId: null }, byAi('F-4E-45MC', 'strike'), byAi('Mirage-F1CE', 'cap'), byAi('F-4E-45MC', 'sead'),
    { type: 'UH-1H', count: 2 }, byAi('F-15C', 'escort'), byAi('F-15C', 'cap')];
  const state = play(flights(...cards)), form = lastForm(asOld(state));
  assert.ok(!('withFlights' in form) && !('preset' in form));
  assert.deepEqual(form.flights.map((card) => card.for), [undefined, undefined, 0, 0, undefined, 0, undefined]);
  const saidOf = (list) => list.map(({ type, role, count }) => [type, role, count]);
  assert.deepEqual(saidOf(form.flights), saidOf(cards));
  assert.equal(form.flights.filter(isPiloted).length, 2);
  const next = play(form, asOld(state));
  assert.deepEqual(typesIn(next), typesIn(state), 'drawn again, nobody is lost');
  assert.deepEqual(typesIn(again(asOld(state), 'NEXT')), typesIn(state));
});

test('an older order whose main flight held the sky, or whose flights were all of the AI, or that had none, is read too', () => {
  const read = (list, changes) => lastForm(asOld(play(flights(...list)), changes)).flights;
  const eagle = { type: 'F-15C', count: 2, airfieldId: null, role: 'cap' };
  assert.deepEqual(read([eagle, byAi('F-4E-45MC', 'strike'), byAi('F-4E-45MC', 'sead'), byAi('F-14A-135-GR', 'cap')])
    .map((card) => card.for), [undefined, undefined, 0, undefined]);
  assert.deepEqual(read([byAi('F-4E-45MC', 'strike'), byAi('F-15C', 'cap')]).map((card) => card.for), [undefined, undefined]);
  assert.deepEqual(read([HIND], { withFlights: false }), []);
  const { players } = engineOrder({ ...started(), flights: [] }, blank());
  assert.deepEqual([players.flights, players.expected], [[], 6]);
  // what the kind of mission had asked of an aircraft of the draw was chosen by nobody
  assert.equal('role' in read([{ type: 'F-4E-45MC', count: 2, role: 'strike', cast: true }])[0], false);
});
