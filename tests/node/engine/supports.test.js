/** Several flights of players, none before the others, each with what the AI does for it: from the cards of the order to the mission. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lettersOf } from '../../../src/core/letters.js';
import { standsFor } from '../../../src/core/stands.js';
import { inRanks, teamOf } from '../../../src/core/team.js';
import { clock, groups } from '../../../src/core/views.js';
import { trainingFrom } from '../../../src/engine/training.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { exportPackage } from '../../../src/export/packages.js';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { createRandom, pick } from '../../../src/engine/random.js';
import { LEVELS } from '../../../src/engine/templates.js';
import { engineOrder, freshOrder, lastForm, settingOf, withPlaces } from '../../../src/ui/panels/asked.js';
import { SUPPORTS } from '../../../src/ui/panels/cards.js';
import { castFor, roleFor, supportsFor, withAi } from '../../../src/ui/panels/cast.js';
import { withFoes } from '../../../src/ui/panels/cover.js';
import { withUsual } from '../../../src/ui/panels/usual.js';
import { reasonsNow } from '../../../src/ui/why.js';
import { judgeSupport } from './judge_support.js';
import { apply, blank, judged, play, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

/** MG_DRAWS: how many times this many orders. The brief of the lot asked for four hundred on each map: 10. */
const ORDERS = 40 * Number(process.env.MG_DRAWS || 1);
const card = (type, changes = {}) => ({ type, count: 2, airfieldId: null, ...changes });
const started = (changes = {}) => ({ ...withUsual(freshOrder()), sessionMin: 90, seed: 'SUPPORT', ...changes });
/** The order with these flights of players, each with the support that is asked for it, as the page does when its boxes are ticked. */
function orderOf(changes, wanted, state = blank()) {
  const order = started(changes), setting = settingOf(state, order);
  let flights = wanted.map(([flight]) => flight);
  wanted.forEach(([, ...roles], index) => roles.forEach((role) => { flights = withAi(flights, role, { setting, tables, index }); }));
  return { ...order, ...withFoes(state, { ...order, flights: [] }, { flights }) };
}
const yearIs = (year) => apply(blank(), [{ op: 'set_date_time', input: { date: `${year}-06-01` } }], terrain);
const drawn = (form, state = blank()) => play(engineOrder(form, state), terrain, state);
const teamIn = (state) => teamOf(state, groups(state))?.members ?? [];

test('one to four flights of players, each with up to three supports: everyone is there for its own, near it and at its hour', () => {
  const types = [null, 'Mi-24P', 'UH-1H', 'AH-64D_BLK_II', 'F-100D', 'F-4E-45MC', 'F-16C_50', 'A-10A', 'MiG-21Bis', 'Su-25',
    'FA-18C_hornet', 'F-15C', 'AJS37'];
  const count = { missions: 0, supports: 0, players: 0 }, said = {}, without = {};
  for (let i = 0; i < ORDERS; i++) {
    const random = createRandom('support', i), genre = pick(random, Object.keys(GENRES)), side = pick(random, ['blue', 'red']);
    const period = pick(random, ['coldWar', 'modern']), setting = settingOf(blank(), { genre, side, period, seed: `P${i}` });
    const wanted = Array.from({ length: 1 + Math.floor(random() * 4) }, (_, nth) => {
      // in a mission of transport, somebody has room for the men
      const isCarrier = genre === 'transport' && nth === 0;
      const flight = card(pick(random, isCarrier ? [null, 'Mi-24P', 'UH-1H'] : types), { count: 1 + Math.floor(random() * 4) });
      const role = !isCarrier && random() < 0.3 ? pick(random, ['strike', 'cap', 'sead']) : undefined;
      const one = role && roleFor({ ...flight, role }, setting, tables) === role ? { ...flight, role } : flight;
      const offered = supportsFor(one, setting, tables).filter((what) => castFor(what, setting, tables).length);
      return [one, ...offered.filter(() => random() < 0.5)];
    });
    const form = orderOf({ genre, side, period, seed: `P${i}`, difficulty: pick(random, LEVELS), sessionMin: pick(random, [60, 90, 120]) },
      wanted);
    const { result, after } = drawn(form);
    if (!result.summary) { without[result.refused[0].code] = (without[result.refused[0].code] ?? 0) + 1; continue; }
    result.refused.forEach(({ code }) => { said[code] = (said[code] ?? 0) + 1; });
    count.missions += 1;
    count.players += wanted.length;
    count.supports += teamIn(after).filter(({ served }) => served).length;
  }
  console.log(`# ${JSON.stringify(count)} not drawn: ${JSON.stringify(without)}; said: ${JSON.stringify(said)}`);
  assert.ok(count.missions >= ORDERS * 0.95 && count.supports > count.missions, JSON.stringify(count));
});

test('two F-100D that attack, with a cover: in 1965 as in 1970, somebody who flew then holds the sky over them', () => {
  for (const year of [1965, 1970]) {
    const state = yearIs(year), form = orderOf({ side: 'blue', period: 'coldWar' }, [[card('F-100D'), 'cap']], state);
    const { flights } = engineOrder(form, state).players;
    assert.deepEqual(flights[0], { type: 'F-100D', count: 2, role: 'strike' });
    assert.deepEqual([flights[1].role, flights[1].crew, flights[1].for], ['cap', 'ai', 0]);
    assert.ok(castFor('cap', settingOf(state, form), tables).includes(flights[1].type), flights[1].type);
    const { after, result } = drawn(form, state), team = teamIn(after), cover = team.find(({ served }) => served);
    assert.equal(team.length, 2, JSON.stringify(result.refused));
    assert.equal(cover.served.units[0].type, 'F-100D');
    assert.ok(cover.served.players > 0 && !cover.group.players);
  }
});

// ---- two flights, each with its own

const TWO = [[card('F-100D'), 'cap', 'escort'], [card('A-10A', { count: 4 }), 'cap', 'sead']];
const twoFlights = () => drawn(orderOf({ side: 'blue' }, TWO));
const holdsAt = ({ group: { route }, key }) => ({ x: (route[key].x + route[key + 1].x) / 2, y: (route[key].y + route[key + 1].y) / 2,
  altM: route[key].altM });

test('two flights that are served at the same place each have their cover, on another racetrack or at another height', () => {
  const { after } = twoFlights(), covers = teamIn(after).filter(({ role }) => role === 'cap');
  assert.deepEqual(covers.map(({ served }) => served.units[0].type).sort(), ['A-10A', 'F-100D']);
  const [a, b] = covers.map(holdsAt);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 6000 || Math.abs(a.altM - b.altM) >= 200, JSON.stringify([a, b]));
  const [escort] = teamIn(after).filter(({ role }) => role === 'escort');
  assert.equal(escort.served.units[0].type, 'F-100D');
});

test('a support is told under the flight that it serves: in the timeline, in the briefing and in the package of the flights', () => {
  const { after } = twoFlights(), ranks = inRanks(teamIn(after)), nameOf = ({ group }) => group.name;
  assert.equal(ranks.length, 6);
  const owners = ranks.map(({ served, group }) => (served ?? group).name);
  assert.equal(new Set(owners).size, 2);
  assert.equal(owners.filter((name, i) => name !== owners[i - 1]).length, 2, owners.join());
  const { sections } = writeBriefing(after, { lang: 'fr' }), { lines } = sections.find(({ id }) => id === 'team');
  const [cover] = ranks.filter(({ role }) => role === 'cap'), line = lines.find(({ text }) => text.startsWith(nameOf(cover))).text;
  assert.ok(line.includes(`couverture de ${cover.served.name}`), line);
  const over = lines.find(({ key }) => key.endsWith('team.hour')).text;
  assert.ok(ranks.filter(({ isMain }) => isMain).every((one) => over.includes(nameOf(one))), over);
  assert.ok(!lines.some(({ text }) => /principal/.test(text)));
  const { file } = exportPackage(after, { lang: 'fr' });
  assert.equal(file.team.flights.find(({ groupName }) => groupName === nameOf(cover)).serves, cover.served.name);
});

test('the support of a flight that finds no place goes with it, and it is said', () => {
  const order = engineOrder(orderOf({ side: 'blue', period: 'modern' }, TWO), blank()), { flights } = order.players;
  const lost = { ...order, players: { ...order.players, flights: flights.with(1, { ...flights[1], type: 'B-52H' }) } };
  const { result, after } = play(lost, terrain);
  assert.deepEqual(result.refused.filter(({ code }) => code === 'SUPPORT_GONE').map(({ params }) => params.served), ['B-52H', 'B-52H']);
  assert.deepEqual(teamIn(after).map(({ role }) => role).sort(), ['cap', 'escort', 'strike']);
});

test('a base that is chosen and too small: the flight leaves from another one, or not at all, and it is said', () => {
  const type = 'F-16C_50', roomAt = ({ id }) => standsFor({ state: blank(), terrain, tables }, id, 'plane', type).length;
  const small = terrain.airfields.filter((field) => field.runways.length).toSorted((a, b) => roomAt(a) - roomAt(b)).slice(0, 6);
  let full = 0;
  for (const field of small) for (const roles of [[], ['cap'], ['sead'], ['escort']]) {
    // as many flights of four as it takes to fill it; the first one has the support
    const { id, name } = field, wanted = Array.from({ length: Math.min(5, Math.floor(roomAt(field) / 4) + 1) }, (_, i) => (
      [card(type, { count: 4, airfieldId: id }), ...(i ? [] : roles)]));
    const form = orderOf({ side: 'blue', period: 'modern', seed: name }, wanted), order = engineOrder(form, blank());
    const result = draw(order, { terrain, state: blank(), tables, tries: {} }), said = result.refused;
    assert.ok(result.summary, `${name}: ${JSON.stringify(said)}`);
    const after = apply(blank(), result.operations, terrain), flights = groups(after).filter(({ players }) => players > 0);
    // with nobody to come for, the fighters of the enemy are there as in any mission
    assert.deepEqual(judged({ before: blank(), after }, order, result, terrain).filter((one) => /fighters/.test(one)), [], name);
    const codes = said.map(({ code }) => code), elsewhere = flights.filter(({ route }) => route[0].airbaseId !== id);
    const isSaid = (...some) => assert.ok(some.some((code) => codes.includes(code)), `${name}: ${codes}`);
    if (elsewhere.length) assert.ok(said.some(({ code, params }) => code === 'BASE_FULL' && params.wanted === name), `${name}: ${codes}`);
    if (flights.length < wanted.length) isSaid('NO_STAND', 'BASE_ACROSS_THE_LINE');
    if (!flights.length && roles.length) isSaid('SUPPORT_GONE', 'NOBODY_TO_COVER');
    full += Number(flights.length < wanted.length || elsewhere.length > 0);
  }
  assert.ok(full > 0, 'one of them had no room');
});

test('an order says whom a flight serves by its place: not itself, not one that serves another, nobody that is not there', () => {
  const order = engineOrder(orderOf({ side: 'blue' }, TWO), blank()), { flights } = order.players;
  const refusedWith = (place) => play({ ...order, players: { ...order.players, flights: flights.with(3, { ...flights[3], for: place }) } },
    terrain).result.refused[0].params;
  for (const place of [3, 2, 9, -1, 0.5, '0']) assert.deepEqual(refusedWith(place), { field: 'players.flights.for' }, String(place));
});

test('the next draw, and a training, keep to each flight its support', () => {
  const asked = engineOrder(orderOf({ side: 'blue' }, TWO), blank()), { result } = play(asked, terrain);
  const first = apply(blank(), withPlaces(result.operations, asked, blank()), terrain);
  const pairs = (state) => teamIn(state).filter(({ served }) => served)
    .map(({ role, served }) => `${role} ${served.units[0].type}`).sort();
  assert.deepEqual(pairs(first), ['cap A-10A', 'cap F-100D', 'escort F-100D', 'sead A-10A']);
  const [cover] = teamIn(first).filter(({ role }) => role === 'cap');
  const named = apply(first, [{ op: 'set_group', input: { groupId: cover.group.id, name: 'Sky' } }], terrain);
  assert.deepEqual(pairs(drawn({ ...lastForm(named), seed: 'NEXT' }, named).after), pairs(first));
  const made = trainingFrom(first, { terrain, tables, random: createRandom('training'), around: 'twin' });
  assert.deepEqual(pairs(made.state), pairs(first), JSON.stringify(made.problem));
});

// ---- somebody holds the flight that is served, or its support, and the next draw goes elsewhere

const BOMBERS = ['F-100D', 'F-4E-45MC', 'Mi-24P', 'A-10A'], FAR = Array.from({ length: 8 }, (_, i) => i);
const middleOf = ({ x: a, y: b }, { x, y }) => ({ x: (a + x) / 2, y: (b + y) / 2 });
const apartM = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** A flight with its cover and its hunter; `hold` does something to it, or to them; then another draw, that everybody judges: with
 *  `isThere`, it is asked for the place of the first one. */
function drawnAgain(i, hold, isThere = false) {
  const first = drawn(orderOf({ side: 'blue', seed: `V${i}` }, [[card(BOMBERS[i % 4]), 'cap', 'sead']])).after, team = teamIn(first);
  const cover = team.find(({ role }) => role === 'cap'), held = apply(first, hold(cover), terrain);
  const { x, y } = first.meta.generator.summary.objective, near = isThere ? { x: Math.round(x), y: Math.round(y) } : null;
  const { after, result } = drawn({ ...lastForm(held), seed: `V${i}b`, near }, held), again = teamIn(after);
  return { after, result, first: cover, cover: again.find(({ role }) => role === 'cap'), flown: again.find(({ group }) => group.players) };
}
const locked = ({ id }) => [{ op: 'lock_groups', input: { groupIds: [id], locked: true } }];
const moved = ({ id, route }) => [{ op: 'move_waypoint', input: { groupId: id, index: 1, to: { x: route[1].x + 3000, y: route[1].y } } }];

test('the support of a flight that somebody holds goes where that one goes, and not to the new objective', () => {
  let wentElsewhere = 0;
  for (const i of FAR) for (const hold of [locked, moved]) {
    const { after, result, cover, flown } = drawnAgain(i, ({ served }) => hold(served));
    const goal = flown.group.route.find(({ name }) => ['OBJ', 'TGT'].includes(name));
    const middle = middleOf(cover.group.route[cover.key], cover.group.route[cover.key + 1]);
    assert.equal(cover.served.id, flown.group.id);
    assert.ok(apartM(middle, goal) < 75000, `${i}: ${Math.round(apartM(middle, goal))} m from what its flight goes for`);
    if (!result.refused.some(({ code }) => code === 'KEPT_ELSEWHERE')) continue;
    wentElsewhere += 1;
    assert.ok(cover.group.meta.why.some(({ code }) => code === 'KEEPS_THE_SKY_OF'));
    assert.ok(cover.onStationS < flown.onStationS && cover.untilS > flown.onStationS, `${i}: at its hour`);
    assert.ok(apartM(after.meta.generator.summary.objective, goal) > 3000);
  }
  assert.ok(wentElsewhere >= FAR.length, `${wentElsewhere}`);
});

test('a cover that somebody holds no longer covers a flight that goes elsewhere: that is said, and nothing says the contrary', () => {
  let left = 0;
  for (const i of FAR) {
    const { after, result, first, flown } = drawnAgain(i, ({ group }) => locked(group));
    const said = result.refused.find(({ code }) => code === 'SUPPORT_KEPT');
    const cover = teamIn(after).find(({ group }) => group.id === first.group.id);
    assert.equal(cover.served === null, Boolean(said), String(i));
    const { lines } = writeBriefing(after, { lang: 'fr' }).sections.find(({ id }) => id === 'team');
    assert.equal(lines.some(({ text }) => text.startsWith(cover.group.name) && text.includes('couverture de')), !said);
    if (!said) continue;
    left += 1;
    assert.deepEqual(said.params, { name: cover.group.name, flight: flown.group.name, what: 'cap' });
  }
  assert.ok(left >= FAR.length / 2, `${left}`);
});

test('a cover that is there after its flight is told so, and a station far from H is told by the clock', () => {
  const form = orderOf({ side: 'blue', seed: 'hr5' }, [[card('F-100D'), 'cap'], [card('A-10A'), 'cap']]), { after } = drawn(form);
  const { served } = teamIn(after).find(({ role }) => role === 'cap');
  const later = (id, startS) => [{ op: 'set_start', input: { groupId: id, start: 'parkingCold', startS } }];
  const held = apply(after, later(served.id, 3600), terrain), again = drawn({ ...lastForm(held), seed: 'hr5b' }, held).after;
  const there = teamIn(again).find((one) => one.served?.id === served.id), { startS } = clock(again);
  const why = there.group.meta.why.find(({ code }) => code.startsWith('ON_STATION'));
  assert.deepEqual(why, { code: 'ON_STATION_AT', params: { fromS: startS + there.onStationS, untilS: startS + there.untilS } });
  const moved = apply(again, [{ op: 'set_date_time', input: { startS: startS + 3600 } }], terrain);
  const now = reasonsNow({ state: moved, terrain }, there.group, there.group.meta.why).find(({ code }) => code === 'ON_STATION_AT');
  assert.deepEqual(now.params, { fromS: startS + 3600 + there.onStationS, untilS: startS + 3600 + there.untilS }, 'by the clock of today');
  assert.ok(teamIn(again).every((one) => one.group.meta.why.every(({ params }) => !(params?.before < 0 || params?.after < 0))));
  // these start an hour after everybody, and stay where they are: too late, or for nobody any more when the objective is no longer there.
  // One in two is asked for the same place: on a map as wide as the Persian Gulf, no two draws are near each other by chance
  const said = FAR.map((i) => {
    const { result, first } = drawnAgain(i, ({ group }) => [...later(group.id, 3600), ...locked(group)], i % 2 === 0);
    return result.refused.find(({ code, params }) => ['SUPPORT_LATE', 'SUPPORT_KEPT'].includes(code) && params.name === first.group.name);
  });
  assert.ok(said.every(Boolean) && said.some(({ code, params }) => code === 'SUPPORT_LATE' && params.minutes > 30), JSON.stringify(said));
});

test('nobody finds the objective from the racetracks: they lean, and two of them do not cross on it', () => {
  const { flights } = engineOrder(orderOf({ side: 'blue' }, [[card('F-4E-45MC'), 'cap', 'sead'], [card('A-10A'), 'cap']]), blank()).players;
  const off = Array.from({ length: 24 }, (_, i) => {
    const order = engineOrder(orderOf({ side: 'blue', seed: `T${i}` }, [[card('F-4E-45MC')]]), blank());
    const { after } = play({ ...order, players: { flights } }, terrain), { objective } = after.meta.generator.summary;
    const tracks = teamIn(after).filter(({ role }) => role === 'cap').map(({ group, key }) => {
      const [a, b] = [group.route[key], group.route[key + 1]], metres = apartM(a, b), middle = middleOf(a, b);
      return { ...middle, ahead: ((objective.x - middle.x) * (b.x - a.x) + (objective.y - middle.y) * (b.y - a.y)) / metres,
        metres: apartM(objective, middle) };
    });
    // the angle between the way to the objective and the straight across of each racetrack
    return tracks.map(({ ahead, metres }) => Math.asin(Math.abs(ahead) / metres) * 180 / Math.PI);
  }).flat();
  assert.ok(off.length >= 40 && off.every((deg) => deg < 62), off.map(Math.round).join());
  assert.ok(off.filter((deg) => deg > 10).length > off.length / 2, off.map(Math.round).join());
});

// ---- the judge must see what is wrong too

test('the judge of the supports sees who serves somebody else, who comes too late and who is too far', () => {
  const form = orderOf({ side: 'blue' }, TWO), order = engineOrder(form, blank()), { before, after, result } = drawn(form);
  const team = after.meta.generator.summary.package, slotOf = (role) => team.flights.find((flight) => flight.role === role).slot;
  const says = (role, change, rule) => {
    const flights = team.flights.map((flight) => (flight.slot === slotOf(role) ? { ...flight, ...change(flight) } : flight));
    const { generator } = after.meta, summary = { ...generator.summary, package: { ...team, flights } };
    const state = { ...after, meta: { ...after.meta, generator: { ...generator, summary } } };
    const verdict = judgeSupport({ before, after: state }, order, result, { terrain, tables });
    assert.ok(verdict.some((line) => line.startsWith(rule)), `${rule}: ${verdict}`);
  };
  assert.deepEqual(judgeSupport({ before, after }, order, result, { terrain, tables }), []);
  says('cap', () => ({ forId: undefined }), 'S1');
  says('cap', ({ onStationS }) => ({ onStationS: onStationS + 900 }), 'S2');
  says('sead', ({ onStationS }) => ({ untilS: onStationS + 60 }), 'S2');
  says('sead', () => ({ targetId: undefined }), 'S4');
  says('strike', () => ({ slot: 'flight9' }), 'S1');
});

test('« Vol 1 » is FLT-01 and A, « Vol 2 » is FLT-02 and B, whoever goes first over the objective', () => {
  const wanted = [[card('F-100D'), 'cap'], [card('Mi-24P'), 'sead']], { after } = drawn(orderOf({ side: 'blue' }, wanted));
  const flown = groups(after).filter(({ players }) => players), letters = lettersOf(groups(after), 'blue');
  const saidOf = (type) => flown.filter(({ units }) => units[0].type === type).map(({ id, name }) => [name, letters.get(id).letter]).flat();
  assert.deepEqual([saidOf('F-100D'), saidOf('Mi-24P')], [['FLT-01', 'A'], ['FLT-02', 'B']]);
  const { file } = exportPackage(after, { lang: 'fr' });
  assert.deepEqual(file.flights.map(({ groupName }) => groupName), ['FLT-01', 'FLT-02']);
});
