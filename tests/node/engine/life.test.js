/**
 * The life of the bases, over many missions of a map: MG_LIFE says how many, 34 of each map usually, which makes two hundred over the six
 * maps that have their ground.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { isLife, lifeOf } from '../../../src/core/life.js';
import { setIn } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groups } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { pictureOf } from '../../../src/export/picture.js';
import { draw } from '../../../src/engine/draw.js';
import { KINDS_READY, lifeFor } from '../../../src/engine/life/index.js';
import { trainingFrom } from '../../../src/engine/training.js';
import { underTheSky } from '../../../src/engine/life/roofs.js';
import { headingOn, reserveOf } from '../../../src/engine/life/stands.js';
import { createRandom, pick } from '../../../src/engine/random.js';
import { angleBetween } from '../../../src/engine/geometry.js';
import { headingTo } from '../../../src/core/geo.js';
import { bareTerrain } from '../../../src/terrain/bare.js';
import { textsOf } from '../core/helpers.js';
import { judgeLife, landingOn, lifeOfMission, mayTake, tooRecent } from './judge_life.js';
import { THEATRE, apply, blank, orderWith, tables } from './mission_kit.js';
import { largeBases, terrain } from './theatre.js';

const MANY = Number(process.env.MG_LIFE || 34);
const LEVELS = ['light', 'normal', 'rich'];
const flies = ({ units: [{ kind }] }) => kind === 'Planes' || kind === 'Helicopters';
const FLOWN = { 1975: ['UH-1H', 'F-4E-45MC', 'Mi-8MT', 'MiG-21Bis'], 1985: ['Mi-24P', 'A-10A', 'F-4E-45MC', 'MiG-21Bis', 'AH-64D_BLK_II'],
  2005: ['F-16C_50', 'FA-18C_hornet', 'Su-25T', 'Ka-50_3', 'AH-64D_BLK_II', 'C-130J-30'] };

/** How far a point is from the strip itself, whatever our code says of it. */
function alongRunwayM({ x, y, headingDeg, lengthM }, p) {
  const angle = headingDeg * Math.PI / 180, [north, east] = [p.x - x, p.y - y];
  const ahead = Math.abs(north * Math.cos(angle) + east * Math.sin(angle));
  const right = Math.abs(east * Math.cos(angle) - north * Math.sin(angle));
  return Math.hypot(Math.max(0, ahead - lengthM / 2), right);
}

/** An order drawn from its number alone: a year, a side, what is flown and from where, and how much life. */
function orderNumber(i) {
  const random = createRandom('life', THEATRE, i), year = pick(random, Object.keys(FLOWN)), typeOf = () => pick(random, FLOWN[year]);
  const flights = [{ type: typeOf(), count: 1 + Math.floor(random() * 4) },
    ...(random() < 0.4 ? [{ type: typeOf(), count: 2, crew: 'ai', role: 'cap' }] : [])];
  const isFighter = ({ type }) => ['F-16C_50', 'FA-18C_hornet', 'F-4E-45MC', 'MiG-21Bis'].includes(type);
  return { life: { level: LEVELS[i % 3] }, order: orderWith({ seed: `L${i}`,
    genre: pick(random, ['strike', 'support', 'interdiction', 'airDefence']), period: year < 1992 ? 'coldWar' : 'modern',
    date: `${year}-06-15`, side: pick(random, ['blue', 'red']), difficulty: pick(random, ['easy', 'normal']),
    extras: { fighters: random() < 0.3, patrols: random() < 0.5 },
    players: { farp: random() < 0.3, flights: flights.filter((one) => one.crew !== 'ai' || isFighter(one)) } }) };
}

const without = ({ operations }) => operations.filter(({ op }) => op !== 'set_generator');
const codesOf = (state) => check(state, { terrain, tables }).filter(({ status }) => status === 'wrong').map(({ code }) => code);

test(`${MANY} missions of ${THEATRE} are given life, and nothing of it is where it must not be`, () => {
  const count = { missions: 0, pieces: 0, aircraft: 0, types: new Set(), empty: 0, full: 0, landings: 0, met: 0 };
  for (let i = 0; i < MANY * 3 && count.missions < MANY; i++) {
    const { order, life } = orderNumber(i), drawn = draw(order, { terrain, state: blank(), tables });
    if (!drawn.operations.length) continue;
    const lively = draw({ ...order, life }, { terrain, state: blank(), tables }), said = `${i} ${JSON.stringify(order)}`;
    count.missions++;
    assert.deepEqual(without(lively).slice(0, without(drawn).length), without(drawn), `${said}: the draw is another one`);
    assert.deepEqual([lively.name, lively.refused, lively.summary], [drawn.name, drawn.refused, drawn.summary], said);
    const plain = apply(blank(), drawn.operations, terrain), lived = apply(blank(), lively.operations, terrain);
    const asked = lifeOf(lived).asked, pieces = lifeOfMission(lived);
    assert.deepEqual(judgeLife({ plain, lived, terrain, asked, tables }), [], said);
    const told = (state) => ['known', 'exact', 'none'].map((intel) => pictureOf(state, { terrain, intel }).picture);
    assert.deepEqual(told(lived), told(plain), `${said}: the briefing speaks of it`);
    assert.deepEqual(tooRecent(lived, Number(order.date.slice(0, 4)), tables), [], said);
    assert.deepEqual(codesOf(lived), codesOf(plain), `${said}: the checks say something else`);
    assert.equal(pieces.length, lifeOf(lived).count.statics, said);
    assert.deepEqual(lifeFor(asked, { state: plain, terrain, tables }), lifeFor(asked, { state: plain, terrain, tables }), said);
    const bare = runOperation({ state: lived, terrain, tables }, 'set_life', { asked: null }).state;
    assert.deepEqual(textsOf(bare), textsOf(plain), `${said}: something is left of it`);
    count.pieces += pieces.length;
    const parked = pieces.filter(flies);
    parked.forEach(({ units: [{ type }] }) => count.types.add(type));
    count.aircraft += parked.length;
    const homes = new Set(groups(plain).filter(({ players }) => players > 0).map(({ route }) => route[0].airbaseId));
    const fields = terrain.airfields.filter(({ id }) => homes.has(id)), landing = fields.flatMap(({ id }) => landingOn(plain, id));
    // nothing at all, for the rule leaves no stand there, or for another reason, which is to be rare
    const isFull = fields.length > 0 && fields.every((at) => mayTake(plain, at, asked.keepFree).most < 1);
    if (!pieces.length) count[isFull ? 'full' : 'empty']++;
    count.landings += landing.length > 0;
    count.met += landing.some(({ players }) => !players);
  }
  const { missions, pieces, aircraft, types, empty, full, landings, met } = count;
  console.log(`${THEATRE}: ${missions} missions, ${pieces} pieces, ${aircraft} aircraft of ${types.size} types, ${full} without any `
    + `as no stand is left and ${empty} for another reason; somebody lands at the base in ${landings}, the AI in ${met}`);
  assert.ok(landings > 0, 'nobody ever lands where the life is: the judge has nothing to see');
  assert.ok(count.missions >= MANY * 0.9 && count.empty <= count.missions * 0.2 && count.types.size > 5);
});

const field = largeBases[0];
/** A mission with four aircraft of players on an airfield, and what else is asked. */
function atBase({ state = blank(), at = field, type = 'Mi-24P', country = 'USSR', side = 'red', count = 4, more = {} } = {}) {
  return apply(state, [{ op: 'set_date_time', input: { date: '1985-06-15' } }, { op: 'add_flight', input: { side, country, type, count,
    start: 'parkingCold', airbaseId: at.id, player: true, ...more } }], terrain);
}
const ASKED = { level: 'normal', kinds: KINDS_READY, where: 'players', seed: 'A' };
const give = (state, asked = {}, on = terrain) => apply(state,
  lifeFor({ ...ASKED, ...asked }, { state, terrain: on, tables }).operations, on);

test('the judge sees what must not be', () => {
  const plain = atBase(), lived = give(plain), [flight] = groups(plain), [first] = lifeOfMission(lived), { x, y } = flight.units[0];
  const judged = (state) => judgeLife({ plain, lived: state, terrain, asked: ASKED, tables });
  assert.deepEqual(judged(lived), []);
  const moved = runOperation({ state: lived, terrain: null, tables }, 'move_objects', { refs: [{ kind: 'group', id: first.id }],
    to: { x: x + 3, y } }).state;
  const seen = judged(moved).join();
  for (const what of ['from an aircraft that leaves', 'is on no stand']) assert.ok(seen.includes(what), seen);
});

test('each level puts more than the one before, and another seed puts something else', () => {
  const state = atBase(), count = LEVELS.map((level) => lifeFor({ ...ASKED, level }, { state, terrain, tables }).count.statics);
  assert.ok(count[0] > 0 && count[0] < count[1] && count[1] < count[2], count.join());
  const piecesOf = (seed) => lifeFor({ ...ASKED, seed }, { state, terrain, tables }).operations[0].input.operations;
  assert.notDeepEqual(piecesOf('B'), piecesOf('A'));
});

test('no row of one type: an airfield has several, of one country, those that the players fly among them', () => {
  const seen = largeBases.slice(0, 5).map((at) => lifeOfMission(give(atBase({ at }), { level: 'rich' })).filter(flies));
  for (const parked of seen) {
    const count = Object.values(Object.groupBy(parked, ({ units }) => units[0].type)).map((some) => some.length);
    assert.ok(count.length > 1 && Math.max(...count) <= parked.length * 0.8, count.join());
    assert.ok(parked.every(({ country }) => country === 'USSR'));
  }
  assert.ok(seen.some((parked) => parked.some(({ units }) => units[0].type === 'Mi-24P')));
});

test('a flight that comes to a stand of the life takes it, and the scene that was there goes', () => {
  const lived = give(atBase(), { level: 'rich' }), before = lifeOfMission(lived);
  const standOf = ({ units: [unit] }) => field.stands.find((one) => Math.hypot(one.x - unit.x, one.y - unit.y) < 1);
  const parked = before.find((one) => flies(one) && before.some(({ meta }) => meta.set === one.id)), stand = standOf(parked);
  const { state, warnings } = runOperation({ state: lived, terrain, tables }, 'add_flight', { side: 'red', country: 'USSR',
    type: parked.units[0].type, count: 1, start: 'parkingCold', airbaseId: field.id, stands: [`#${stand.id}`], player: false });
  const left = new Set(lifeOfMission(state).map(({ id }) => id)), gone = before.filter(({ id }) => !left.has(id));
  const isHis = ({ id, meta }) => id === parked.id || meta.set === parked.id;
  const fromIt = (one) => Math.hypot(one.x - stand.x, one.y - stand.y);
  assert.ok(gone.some(({ id }) => id === parked.id) && before.filter(isHis).every((one) => gone.includes(one)));
  // and what its blast would carry away around the aircraft of the next stand, which stays itself
  const isBlown = (one) => one.meta.set !== undefined && fromIt(one) < 25;
  assert.ok(gone.every((one) => isHis(one) || isBlown(one)) && !before.some((one) => isBlown(one) && left.has(one.id)));
  assert.equal(warnings.find(({ code }) => code === 'LIFE_MADE_WAY')?.params.n, gone.length);
});

test('a pad in the field has helicopters and a camp around it, and none on it', () => {
  const isOpen = (p) => terrain.ground(p) === 'free' && terrain.freeShare(p, 400) > 0.9 && terrain.slopeDeg(p) <= 4
    && !terrain.buildings.near(p, 300).length && !terrain.roads.nearest(p, 200);
  const pos = Array.from({ length: 2500 }, (_, i) => ({ x: field.x + 9000 + (i % 50) * 900, y: field.y + Math.floor(i / 50) * 900 }))
    .find(isOpen);
  const state = apply(blank(), [{ op: 'set_date_time', input: { date: '1985-06-15' } },
    { op: 'add_farp', input: { side: 'red', country: 'USSR', pos, kind: 'farp' } }], terrain);
  const pieces = lifeOfMission(give(state));
  assert.equal(pieces.filter(flies).length, 4);
  const has = (test) => pieces.some(({ units: [unit] }) => test(unit));
  assert.ok(pieces.length > 12 && has(({ type }) => type === 'Windsock') && has(({ kind }) => kind === 'Infantry'));
  for (const piece of pieces) assert.ok(Math.hypot(piece.x - pos.x, piece.y - pos.y) >= 30 + 45, piece.name);
  // a helicopter that comes down in the open, as the file of another tool may have it, where the camp would be: the camp goes elsewhere
  const camp = pieces.find(({ units: [{ kind }] }) => kind === 'Infantry'), away = { x: pos.x + 20000, y: pos.y };
  const flown = apply(state, [{ op: 'add_flight', input: { side: 'red', country: 'USSR', type: 'Mi-24P', count: 1, start: 'air',
    player: false, pos: away, route: [{ pos: { x: camp.x, y: camp.y } }] } }], terrain);
  for (const [type, action] of [['Land', 'Landing'], ['LandingReFuAr', 'LandingReFuAr']]) {
    const { root } = flown.docs.mission, { path } = indexOf(root).all.find(({ category }) => category === 'helicopter');
    const landed = setIn(setIn(root, [...path, 'route', 'points', 2, 'type'], type), [...path, 'route', 'points', 2, 'action'], action);
    const met = lifeOfMission(give({ ...flown, docs: { ...flown.docs, mission: { ...flown.docs.mission, root: landed } } }));
    assert.ok(met.length > 12 && met.every((piece) => Math.hypot(piece.x - camp.x, piece.y - camp.y) >= 50), type);
  }
});

test('a base that nobody flies from is given life when it is shown, on the side that is said', () => {
  const state = blank(), nobody = lifeFor(ASKED, { state, terrain, tables });
  assert.deepEqual([nobody.count.statics, nobody.told[0].code], [0, 'NO_BASE_OF_PLAYERS']);
  const shown = { where: 'chosen', chosen: [{ airbaseId: field.id }] };
  assert.equal(lifeFor({ ...ASKED, ...shown }, { state, terrain, tables }).told[0].code, 'NO_SIDE');
  for (const side of ['blue', 'red']) {
    const pieces = lifeOfMission(give(state, { ...shown, side }));
    assert.ok(pieces.length > 10 && pieces.every((piece) => piece.side === side && !/^CJTF/.test(piece.country)), side);
  }
});

test('a base without room is left alone, and it is said', () => {
  const state = atBase(), { told, count } = lifeFor({ ...ASKED, keepFree: 99 }, { state, terrain, tables });
  if (field.stands.length <= 100) assert.equal(told[0].code, 'BASE_FULL');
  assert.ok(count.statics <= lifeFor(ASKED, { state, terrain, tables }).count.statics);
});

test('of the stands that are left, half at most, once those that land have theirs', () => {
  const stands = Array.from({ length: 20 }, (_, id) => ({ id, plane: true, helicopter: true, lengthM: 30, widthM: 30, heightM: 10 }));
  const taken = (landing, keepFree) => {
    const reserve = reserveOf(tables, stands, landing, keepFree);
    return stands.filter((stand) => reserve.canTake(stand) && (reserve.take(stand), true)).length;
  };
  const two = [{ type: 'Mi-24P', category: 'helicopter' }, { type: 'Mi-24P', category: 'helicopter' }];
  assert.deepEqual([taken([], 0), taken([], 4), taken(two, 4), taken(two, 30)], [10, 8, 7, 0]);
});

test('a flight that lands keeps its stands, whichever way it lands, and the AI has half as many aircraft before it', () => {
  const landing = (type, more = {}) => ({ op: 'add_flight', input: { side: 'red', country: 'USSR', type: 'Mi-24P', count: 4, start: 'air',
    player: false, pos: { x: field.x + 30000, y: field.y },
    route: [{ pos: { x: field.x, y: field.y }, type, airbaseId: field.id }], ...more } });
  const plain = atBase(), parkedIn = (state) => lifeOfMission(give(state, { level: 'rich' })).filter(flies);
  const everywhere = parkedIn(plain), toRunway = (p) => Math.min(...field.runways.map((runway) => alongRunwayM(runway, p)));
  for (const type of ['land', 'landRefuelRearm']) {
    const met = apply(plain, [landing(type)], terrain), parked = parkedIn(met);
    assert.equal(landingOn(met, field.id).length, 1, type);
    assert.ok(parked.length > 0 && parked.length <= 8 && parked.length < everywhere.length, `${type}: ${parked.length} aircraft`);
    const far = field.stands.map(toRunway).sort((a, b) => b - a)[Math.ceil(field.stands.length * 0.75)];
    assert.ok(parked.every(({ units: [unit] }) => toRunway(unit) >= far), `${type}: beside the runway`);
    assert.deepEqual(judgeLife({ plain: met, lived: give(met, { level: 'rich' }), terrain, asked: { level: 'rich' }, tables }), []);
  }
  // those of the players count as well, and nobody is halved for them
  const small = largeBases.at(-1), home = { pos: { x: small.x, y: small.y }, type: 'land', airbaseId: small.id };
  const back = atBase({ at: small, more: { route: [{ pos: { x: small.x + 9000, y: small.y } }, home] } });
  assert.equal(landingOn(back, small.id).length, 1);
  assert.deepEqual(judgeLife({ plain: back, lived: give(back, { level: 'rich' }), terrain, asked: { level: 'rich' }, tables }), []);
});

test('no aircraft in a hangar: neither on a building that the map knows, nor on a stand for planes alone where it knows none', () => {
  const stand = (id, helicopter, sheltered = false) => ({ id, x: id * 40, y: 0, plane: true, helicopter, sheltered });
  const stands = [stand(0, true), stand(1, false), stand(2, true, true)], idsOn = (near, some = stands) => underTheSky(
    { buildings: { near } }, { stands: some }).map(({ id }) => id);
  const beside = (_, metres) => (metres > 1 ? [{}] : []), on = ({ x }, metres) => (metres > 1 || x === 40 ? [{}] : []);
  assert.deepEqual([idsOn(() => []), idsOn(beside), idsOn(on), idsOn(() => [], [stands[1]])], [[0], [0, 1], [0], [1]]);
  // where the map knows its buildings, those for planes alone are left when they are the fewer
  assert.deepEqual(idsOn(beside, [...stands.slice(0, 2), stand(3, true)]), [0, 3]);
  // once the scenery of a map is read in DCS, its stands say it, and the tiles of the F10 map are believed no more
  const read = (covered) => stands.slice(0, 2).map((one) => ({ ...one, covered }));
  assert.deepEqual([idsOn(() => [{}], read(false)), idsOn(() => [], read(false)), idsOn(beside, read(true))], [[0, 1], [0, 1], []]);
  assert.deepEqual(underTheSky({ buildings: { near: () => [], isRead: true } }, { stands }).map(({ id }) => id), [0, 1]);
  // the airfields of this map that have a stand on a building, and what is given to them
  const isIn = (one) => !one.sheltered && terrain.buildings.near(one, 0).length > 0;
  const built = terrain.airfields.filter(({ stands: all }) => all.length > 20 && all.some(isIn)).slice(0, 4);
  for (const at of built) {
    const state = blank(), lived = give(state, { where: 'chosen', chosen: [{ airbaseId: at.id }], side: 'red', level: 'rich' });
    assert.deepEqual(judgeLife({ plain: state, lived, terrain, asked: { level: 'rich' }, tables }), [], at.name);
  }
});

test('an aircraft stands across the row of its stand, and the whole row the same way', () => {
  const row = (x) => Array.from({ length: 6 }, (_, i) => ({ id: x + i, x, y: i * 20, lengthM: 20, widthM: 15 }));
  const runway = { x: 400, y: 50, headingDeg: 90, lengthM: 2000, widthM: 60 };
  const alone = { stands: row(0), runways: [runway] }, two = { stands: [...row(0), ...row(50)], runways: [runway] };
  assert.deepEqual(row(0).map((stand) => headingOn(alone, stand)), Array(6).fill(0), 'towards the runway');
  assert.deepEqual(row(0).map((stand) => headingOn(two, stand)), Array(6).fill(180), 'away from the other row');
  for (const stand of field.stands) {
    const beside = field.stands.filter((one) => one !== stand).sort((a, b) => Math.hypot(a.x - stand.x, a.y - stand.y)
      - Math.hypot(b.x - stand.x, b.y - stand.y))[0];
    if (Math.hypot(beside.x - stand.x, beside.y - stand.y) > 70) continue;
    const turn = angleBetween(headingOn(field, stand), headingTo(stand, beside));
    assert.ok(Math.abs(turn - 90) < 0.2, `${stand.name} ${turn}`);
  }
});

test('on a map without its ground the stands are filled, and nothing is put where nobody knows', async () => {
  const bare = bareTerrain('Kola', tables), place = bare.airfields.find(({ stands }) => stands.length > 40);
  const { state: made } = runOperation({ state: blank(), terrain: null, tables }, 'new_mission',
    { theatre: 'Kola', date: '1985-06-15', startS: 0 });
  const state = give(made, { where: 'chosen', chosen: [{ airbaseId: place.id }], side: 'red' }, bare), pieces = lifeOfMission(state);
  assert.ok(pieces.length > 8);
  assert.deepEqual(judgeLife({ plain: made, lived: state, terrain: bare, asked: ASKED, tables }), []);
  const again = await openMiz(await saveMiz(state));
  assert.equal(groups(again).filter(isLife).length, pieces.length);
  assert.deepEqual(lifeOf(again), lifeOf(state));
  assert.deepEqual(textsOf(runOperation({ state: again, terrain: bare, tables }, 'set_life', { asked: null }).state), textsOf(made));
});

test('a training has the life of the mission that it is drawn from, around its own draw, and names none of it', () => {
  const orderOf = (i) => orderWith({ seed: `T${i}`, players: { flights: [{ type: 'Mi-24P', count: 2 }] }, life: { level: 'light' } });
  // one whose base had room for some
  const mission = Array.from({ length: 10 }, (_, i) => orderOf(i)).map((order) => apply(blank(),
    draw(order, { terrain, state: blank(), tables }).operations, terrain)).find((state) => lifeOfMission(state).length > 0);
  const made = trainingFrom(mission, { terrain, tables, random: createRandom('training'), around: 'twin' });
  assert.ok(made.state, JSON.stringify(made.problem));
  assert.ok(lifeOfMission(made.state).length > 0 && lifeOf(made.state).asked.level === 'light');
  assert.deepEqual(made.stays.groups.filter((name) => /AMB-/.test(name)), []);
});
