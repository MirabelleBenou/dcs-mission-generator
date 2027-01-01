/**
 * The traffic and the far fights, over many missions of a map: MG_SKY says how many, 25 of each map usually, which makes a hundred and
 * fifty
 * over the six maps that have their ground; then maps where there is nothing yet but a flight of players.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { distance } from '../../../src/core/geo.js';
import { lifeOf } from '../../../src/core/life.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { startUpMinOf } from '../../../src/core/session.js';
import { airbaseSides, groups, triggers } from '../../../src/core/views.js';
import { rulesOf } from '../../../src/core/triggers/lists.js';
import { draw } from '../../../src/engine/draw.js';
import { KINDS_READY, KINDS_USUAL, lifeFor } from '../../../src/engine/life/index.js';
import { createRandom, pick } from '../../../src/engine/random.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { pictureOf } from '../../../src/export/picture.js';
import { exportPackage } from '../../../src/export/packages.js';
import { tooRecent } from './judge_life.js';
import { bareTerrain } from '../../../src/terrain/bare.js';
import { textsOf } from '../core/helpers.js';
import { beside, judgeSky, skyOfMission } from './judge_sky.js';
import { THEATRE, apply, blank, orderWith, tables } from './mission_kit.js';
import { clearNear, largeBases, terrain } from './theatre.js';

const MANY = Number(process.env.MG_SKY || 25), EMPTY = Number(process.env.MG_SKY_EMPTY || 4);
const LEVELS = ['light', 'normal', 'rich'], KINDS = ['traffic', 'battles'];
const TYPES = { coldWar: ['UH-1H', 'Mi-24P', 'F-4E-45MC', 'MiG-21Bis', 'A-10A', 'Mi-8MT'],
  modern: ['F-16C_50', 'FA-18C_hornet', 'Ka-50_3', 'AH-64D_BLK_II', 'Su-25T', 'Mi-24P'] };
const flies = ({ category }) => category === 'plane' || category === 'helicopter';

/** An order drawn from its number alone. */
function orderNumber(i) {
  const random = createRandom('sky', THEATRE, i), period = pick(random, Object.keys(TYPES)), typeOf = () => pick(random, TYPES[period]);
  return orderWith({ seed: `K${i}`, period, genre: pick(random, ['strike', 'support', 'interdiction', 'airDefence', 'transport']),
    side: pick(random, ['blue', 'red']), difficulty: pick(random, ['easy', 'normal', 'hard']), sessionMin: pick(random, [60, 90, 120, 180]),
    extras: { fighters: random() < 0.4, patrols: random() < 0.4, friendly: random() < 0.4, awacs: random() < 0.2 },
    players: { flights: Array.from({ length: 1 + Math.floor(random() * 2) },
      () => ({ type: typeOf(), count: 1 + Math.floor(random() * 4) })) } });
}

/** When the players leave their base, as their route is written, and when they are back: read here, not asked of who draws the traffic. */
function hoursOfPlayers(state) {
  return groups(state).filter((group) => group.players > 0 && group.route[0].type !== 'turningPoint').map(({ route, units, category }) => {
    const [start, next] = route, field = terrain.airfields.find(({ id }) => id === start.airbaseId);
    const readyS = start.etaS + 60 * startUpMinOf({ category, type: units[0].type, count: units.length }, field);
    const legS = next ? distance(start, next) * 3.6 / next.speedKmh : 0;
    return { airbaseId: start.airbaseId, leavesS: next?.timeLocked ? Math.max(readyS, next.etaS - legS) : readyS,
      backS: route.at(-1).airbaseId !== null && route.length > 1 ? route.at(-1).etaS : null };
  });
}

const codesOf = (state) => check(state, { terrain, tables }).map(({ status, code,
  params }) => `${status} ${code} ${JSON.stringify(params)}`);
const told = (state) => ['known', 'exact', 'none'].map((intel) => {
  const { picture: { life, ...picture } } = pictureOf(state, { terrain, intel });
  return [picture, writeBriefing(state, { terrain, intel }).sections.map(({ lines }) => lines.filter(({ key }) => !key.includes('.life'))
    .map(({ text }) => text))];
});
const planOf = (state) => JSON.stringify(exportPackage(state, { terrain }).file);

/** What must be the same with it and without. */
function sameMission(plain, lived, said) {
  assert.deepEqual(codesOf(lived), codesOf(plain), `${said}: the checks say something else`);
  assert.deepEqual(told(lived), told(plain), `${said}: the briefing says something else of the mission`);
  assert.equal(planOf(lived), planOf(plain), `${said}: another file for Mission Plan`);
  assert.deepEqual(rulesOf(lived).length, rulesOf(plain).length, said);
  assert.deepEqual(triggers(lived), triggers(plain), said);
  const bare = runOperation({ state: lived, terrain, tables }, 'set_life', { asked: null }).state;
  assert.deepEqual(textsOf(bare), textsOf(plain), `${said}: something is left of it`);
}

test(`${MANY} missions of ${THEATRE} have traffic and far fights, and are no other missions`, () => {
  const count = { missions: 0, flights: 0, without: 0, fights: 0, why: {} };
  for (let i = 0; i < MANY * 3 && count.missions < MANY; i++) {
    const order = orderNumber(i), level = LEVELS[i % 3], said = `${i} ${level} ${JSON.stringify(order)}`;
    const drawn = draw(order, { terrain, state: blank(), tables });
    if (!drawn.operations.length) continue;
    count.missions++;
    const life = { level, kinds: i % 2 ? KINDS : KINDS_READY }, lively = draw({ ...order, life }, { terrain, state: blank(), tables });
    const without = ({ operations }) => operations.filter(({ op }) => op !== 'set_generator');
    assert.deepEqual(without(lively).slice(0, without(drawn).length), without(drawn), `${said}: the draw is another one`);
    assert.deepEqual([lively.name, lively.refused, lively.summary], [drawn.name, drawn.refused, drawn.summary], said);
    const plain = apply(blank(), drawn.operations, terrain), lived = apply(blank(), lively.operations, terrain);
    const asked = lifeOf(lived).asked, players = hoursOfPlayers(plain);
    const endS = Math.max(order.sessionMin * 60, ...players.map(({ backS }) => backS ?? 0));
    assert.deepEqual(judgeSky({ plain, lived, terrain, asked, endS, players }), [], said);
    assert.deepEqual(tooRecent(lived, Number(order.date.slice(0, 4)), tables), [], said);
    sameMission(plain, lived, said);
    const sky = skyOfMission(lived), flights = sky.filter((one) => flies(one));
    assert.equal(flights.length, lifeOf(lived).count.flights, said);
    assert.deepEqual(lifeFor(asked, { state: plain, terrain, tables }), lifeFor(asked, { state: plain, terrain, tables }), said);
    const traffic = flights.filter(({ meta }) => meta.role === 'traffic').length;
    count.flights += traffic;
    count.without += traffic === 0;
    count.fights += sky.some(({ meta }) => meta.role === 'battles');
    for (const { code } of lifeOf(lived).told ?? []) count.why[code] = (count.why[code] ?? 0) + 1;
    if (!traffic) assert.ok(lifeOf(lived).told.some(({ code }) => code.startsWith('TRAFFIC_')), `${said}: nobody says why nothing flies`);
  }
  console.log(`${THEATRE}: ${JSON.stringify(count)}`);
  assert.ok(count.missions >= MANY * 0.9 && count.fights >= count.missions * 0.8);
});

/** A map with nothing but players on an airfield, and the airfields around it that are theirs. */
function emptyMap(at, { type = 'Mi-24P', country = 'USSR', side = 'red', count = 2, neighbours = 3, on = terrain,
  date = '1985-06-15' } = {}) {
  const near = on.airfields.filter((one) => one !== at && one.stands.length).sort((a, b) => distance(a, at) - distance(b, at)).slice(0,
    neighbours);
  return apply(blank(), [{ op: 'set_date_time', input: { date } },
    ...near.map(({ id }) => ({ op: 'set_airbase', input: { airbaseId: id, side } })),
    { op: 'add_flight', input: { side, country, type, count, start: 'parkingCold', airbaseId: at.id, player: true } }], on);
}
const ASKED = { level: 'normal', kinds: KINDS, where: 'players', seed: 'A', foe: 'USA' };
const give = (state, asked = {}) => apply(state, lifeFor({ ...ASKED, ...asked }, { state, terrain, tables }).operations, terrain);
const FIRST = largeBases[0];

test(`${EMPTY} empty maps of ${THEATRE} with players alone: it flies, and it fights far away once it is known against whom`, () => {
  for (let i = 0; i < EMPTY; i++) {
    const at = largeBases[(i * 3) % largeBases.length], plain = emptyMap(at), level = LEVELS[i % 3], said = `${at.name} ${level}`;
    const lived = give(plain, { level, seed: `E${i}` }), players = hoursOfPlayers(plain);
    assert.deepEqual(judgeSky({ plain, lived, terrain, asked: { level }, endS: 5400, players }), [], said);
    sameMission(plain, lived, said);
    assert.ok(lifeOf(lived).count.flights > 0, `${said}: nothing flies, ${JSON.stringify(lifeOf(lived).told)}`);
    assert.ok(skyOfMission(lived).some(({ meta }) => meta.role === 'battles'), said);
    const { told: saidOfIt, count } = lifeFor({ ...ASKED, kinds: ['battles'], foe: undefined, level }, { state: plain, terrain, tables });
    assert.deepEqual([saidOfIt.map(({ code }) => code), count.statics], [['NO_FOE'], 0], said);
  }
});

/** The first airfield whose traffic has what a test starts from. */
function firstBase(hasIt) {
  for (const at of largeBases) {
    const plain = emptyMap(at), lived = give(plain, { level: 'rich' });
    if (hasIt(lived)) return { at, plain, lived };
  }
  throw new Error('no airfield has what the test starts from');
}

test('the judge sees what must not be', () => {
  const ctx = { terrain, tables }, trafficOf = (state) => skyOfMission(state).filter(({ meta }) => meta.role === 'traffic');
  const { at, plain, lived } = firstBase((state) => trafficOf(state).some(({ category }) => category === 'plane')
    && trafficOf(state).filter(({ route }) => route[0].type === 'parkingHot').length > 1);
  const judged = (state) => judgeSky({ plain, lived: state, terrain, asked: { level: 'rich' }, endS: 5400,
    players: hoursOfPlayers(plain) }).join();
  const sky = skyOfMission(lived).filter(({ meta }) => meta.role === 'traffic'),
    run = (op, input) => runOperation({ ...ctx, state: lived }, op, input).state;
  assert.equal(judged(lived), '');
  const armed = sky.find(({ category }) => category === 'plane');
  assert.match(judged(run('set_ai_option', { groupId: armed.id, option: 'roe', value: 'free' })), /may fire/);
  const late = sky.find(({ route }) => route[0].type === 'parkingHot'), [hour] = hoursOfPlayers(plain);
  assert.match(judged(run('set_start', { groupId: late.id, start: 'parkingHot', airbaseId: at.id,
    startS: Math.round(hour.leavesS - 300) })),
    /just before the players/);
  const enemy = (state, flight, metres) => apply(state, [{ op: 'add_flight', input: { side: 'blue', country: 'USA', type: 'F-15C', count: 1,
    player: false, start: 'air', pos: beside(flight, metres), route: [{ pos: beside(flight, metres + 2000) }] } }], terrain);
  const near = enemy(plain, armed, 50000);
  assert.match(judgeSky({ plain: near, lived, terrain, asked: { level: 'rich' }, endS: 5400, players: [] }).join(), /comes at \d+ km/);
  const [leaves, other] = sky.filter(({ route }) => route[0].type === 'parkingHot'), { x, y } = other.units[0];
  assert.match(judged(run('add_static', { side: 'red', country: 'USSR', type: leaves.units[0].type,
    pos: { x, y }, meta: { source: 'life', role: 'stands' } })), /starts beside/);
});

test('what moves is not ticked at first, and the one who asks for nothing has what he had', () => {
  assert.deepEqual(KINDS_READY.filter((kind) => !KINDS_USUAL.includes(kind)), KINDS);
  const state = emptyMap(FIRST), asked = { level: 'rich', kinds: KINDS_USUAL, where: 'players', seed: 'A' };
  assert.equal(skyOfMission(apply(state, lifeFor(asked, { state, terrain, tables }).operations, terrain)).length, 0);
});

test('a trigger that looks at the whole side keeps the traffic out of its zone', () => {
  const state = emptyMap(FIRST), crosses = (one, zone) => one.route.slice(1).some((to, i) => {
    const from = one.route[i];
    return Array.from({ length: 200 }, (_, k) => ({ x: from.x + (to.x - from.x) * k / 200, y: from.y + (to.y - from.y) * k / 200 }))
      .some((p) => distance(p, zone) < zone.radiusM);
  });
  const trafficOf = (mission) => skyOfMission(mission).filter(({ meta }) => meta.role === 'traffic');
  const through = trafficOf(give(state)).find(({ route }) => distance(route[1], FIRST) > 14000), [, turn] = through.route;
  const zone = { x: Math.round(turn.x), y: Math.round(turn.y), radiusM: 6000 };
  assert.ok(crosses(through, zone));
  const watched = apply(state, [{ op: 'add_group', input: { side: 'red', country: 'USSR', pos: clearNear({ x: FIRST.x + 9000, y: FIRST.y }),
    name: 'RESERVE', lateActivation: true, units: [{ type: 'Ural-375' }] } },
  { op: 'add_zone', input: { name: 'GATE', shape: 'circle', pos: { x: zone.x, y: zone.y }, radiusM: 500 } },
  { op: 'add_trigger', input: { recipe: 'playerNear', values: { side: 'red', distanceM: zone.radiusM,
    around: { kind: 'zone', id: '$1.zoneId' },
    spawnId: '$0.groupId' } } }], terrain);
  const kept = trafficOf(give(watched));
  assert.ok(kept.length > 0 && kept.every((one) => !crosses(one, zone)));
});

test('a mission with it is written and read again', async () => {
  const lived = give(emptyMap(FIRST), { level: 'rich' }), again = await openMiz(await saveMiz(lived));
  const waysOf = (state) => skyOfMission(state).map(({ name, route, units, frequencyMhz }) => [name, units.length, frequencyMhz, route]);
  assert.ok(waysOf(lived).length > 5);
  assert.deepEqual(waysOf(again), waysOf(lived));
  assert.deepEqual(airbaseSides(again), airbaseSides(lived));
});

test('a flight that comes to the stand where one of these starts takes it, and that one goes', () => {
  const starts = ({ route }) => route[0].type === 'parkingHot', { lived } = firstBase((state) => skyOfMission(state).some(starts));
  const one = skyOfMission(lived).find(starts);
  const { state, warnings } = runOperation({ state: lived, terrain, tables }, 'add_flight', { side: 'red', country: one.country,
    type: one.units[0].type, count: 1, start: 'parkingCold', airbaseId: one.route[0].airbaseId, stands: [`#${one.units[0].standId}`],
    player: false });
  assert.ok(!groups(state).some(({ id }) => id === one.id));
  assert.ok(warnings.some(({ code }) => code === 'LIFE_MADE_WAY'));
});

test('once the DCS editor has thrown our notes away, all of it is still known, and goes; a flight of players with such a name stays',
  () => {
  const plain = emptyMap(FIRST), lived = give(plain, { level: 'rich' }), { life, ...meta } = lived.meta;
  const [flight] = groups(lived).filter(({ players }) => players > 0), ctx = { terrain, tables };
  assert.ok(life);
  const bare = { ...lived, meta: { ...meta, groups: {} } };
  const named = runOperation({ ...ctx, state: bare }, 'set_group', { groupId: flight.id, name: 'AMB-01-99', touch: false }).state;
  const left = groups(runOperation({ ...ctx, state: named }, 'set_life', { asked: null }).state);
  assert.deepEqual(left.map(({ name }) => name), ['AMB-01-99']);
});

test('on a map without its ground there is traffic between its airfields, and smoke alone', async () => {
  const bare = bareTerrain('Kola', tables), large = ({ stands }) => stands.length > 30, [at, other] = bare.airfields.filter(large);
  const ctx = { terrain: bare, tables }, run = (state, op, input) => runOperation({ ...ctx, state }, op, input).state;
  let plain = runOperation({ state: blank(), terrain: null, tables }, 'new_mission',
    { theatre: 'Kola', date: '1985-06-15', startS: 0 }).state;
  for (const { id } of [at, other]) plain = run(plain, 'set_airbase', { airbaseId: id, side: 'red' });
  plain = run(plain, 'add_flight', { side: 'red', country: 'USSR', type: 'MiG-21Bis', count: 2, start: 'parkingCold', airbaseId: at.id,
    player: true });
  const { operations, told: saidOfIt, count } = lifeFor({ ...ASKED, level: 'rich' }, { state: plain, ...ctx });
  const lived = run(plain, 'apply_batch', { label: 'life', operations }), sky = skyOfMission(lived);
  assert.ok(count.flights > 2 && count.statics > 0, JSON.stringify([count, saidOfIt]));
  assert.ok(sky.every(({ category }) => category !== 'vehicle') && saidOfIt.some(({ code }) => code === 'BATTLE_NO_GROUND'));
  assert.ok(sky.filter(flies).every(({ route }) => route.every(({ altM, altRef, type }) => type !== 'turningPoint' || altRef === 'AGL'
    || altM > 2000)));
  assert.deepEqual(textsOf(run(await openMiz(await saveMiz(lived)), 'set_life', { asked: null })), textsOf(plain));
});
