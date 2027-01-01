/** Ensembles: ours, in every year and at every level; and one of the user, kept from a mission and put on each map, on its own ground. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countsOf, ensembleOf, goesIn, middleOfBox, problemOfEnsemble, within } from '../../../src/core/ensembles.js';
import { check } from '../../../src/core/checks.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { isServiceTruck } from '../../../src/core/pad-trucks.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { createStore } from '../../../src/core/store.js';
import { countryHas, typeInfo } from '../../../src/core/tables.js';
import { groups, zones } from '../../../src/core/views.js';
import { closestRoom, everyEnsemble, findEnsemble, layOut, makeEnsemble, onRoad } from '../../../src/engine/ensembles.js';
import { LEVELS } from '../../../src/engine/templates.js';
import { THEATRE, blank, tables } from './mission_kit.js';
import { clearNear, far, terrain } from './theatre.js';

const ours = everyEnsemble(tables), SIDE = { east: 'red', nato: 'blue' }, YEARS = [1961, 1968, 1975, 1985, 1991, 2005, 2024];
const JOINT = { red: 'CJTF Red', blue: 'CJTF Blue', neutrals: 'Switzerland' };
const countryOf = (wanted) => (side, category, types) => (side === 'red' && category !== 'static' && !types.every((type) => (
  countryHas(tables, wanted, category, type))) ? JOINT[side] : side === 'red' ? wanted : JOINT[side]);
const given = { side: 'red', country: 'USSR', countryOf: countryOf('USSR') };
const unitsOf = (ensemble) => ensemble.groups.flatMap(({ category, site, units }) => units.map((unit) => ({ ...unit, category, site })));
const put = (state, laid, ground = terrain) => runOperation({ state, terrain: ground, tables }, 'place_ensemble', laid.input);

function* everyState() {
  for (const one of ours) {
    for (const year of YEARS.filter((y) => y >= one.years[0])) {
      const side = SIDE[one.family], country = side === 'red' ? 'USSR' : 'USA';
      yield { one, year, levels: LEVELS.map((level) => makeEnsemble(one, { level, year, side, country }, tables)) };
    }
  }
}

test('ours are in both languages, say why each thing is where it is, and can be kept in a file', () => {
  for (const { id, name, real, pieces } of ours) {
    for (const text of [name, real, ...pieces.flatMap((piece) => piece.name ?? [])]) assert.ok(text.fr && text.en, id);
    for (const piece of pieces) {
      assert.ok(piece.why?.length > 20, id);
      assert.equal(['template', 'units', 'pad'].filter((kind) => kind in piece).length, 1, id);
    }
  }
  for (const { one, year, levels } of everyState()) {
    for (const made of levels) assert.equal(problemOfEnsemble({ ...made, id: 'own-1' }), null, `${one.id} ${year}`);
  }
});

test('ours have fewer than 60 units, all of known types that are in service, and a harder level is never smaller', () => {
  for (const { one, year, levels } of everyState()) {
    const counts = levels.map((made) => unitsOf(made).length);
    assert.ok(counts[2] < 60 && counts[0] >= 6 && counts[0] <= counts[1] && counts[1] <= counts[2], `${one.id} ${year}: ${counts}`);
    for (const { type, category } of unitsOf(levels[2])) {
      assert.ok(typeInfo(tables, category, type) ?? typeInfo(tables, 'helicopter', type), `${one.id}: ${type}`);
      // the trucks of a pad are those of add_farp, which takes one whose first year nobody has read
      const isOurChoice = category === 'vehicle' && !isServiceTruck(type);
      if (isOurChoice) assert.ok(tables.serviceYears.vehicles[type][0] <= year, `${one.id}: ${type} in ${year}`);
    }
  }
});

/** The corners of what a unit covers, by the box that DCS gives it. */
function cornersOf({ type, category, ahead, right, headingDeg }) {
  const [length, width] = typeInfo(tables, category, type)?.sizeM ?? [6, 3];
  const a = headingDeg * Math.PI / 180, usual = [length / 2, length / 2, width / 2, width / 2];
  const [front, back, r, l] = tables.unitSizes.boxesM[type] ?? usual;
  return [[front, r], [front, -l], [-back, -l], [-back, r]]
    .map(([x, y]) => [ahead + x * Math.cos(a) - y * Math.sin(a), right + x * Math.sin(a) + y * Math.cos(a)]);
}
/** Is there a line between two boxes, along the sides of one of them? */
function isApart(a, b) {
  const sides = [a, b].flatMap((box) => [[box[0], box[1]], [box[1], box[2]]]);
  return sides.some(([p, q]) => {
    const [x, y] = [q[0] - p[0], q[1] - p[1]], [s, t] = [a, b].map((box) => box.map((corner) => corner[0] * x + corner[1] * y));
    return Math.max(...s) < Math.min(...t) || Math.max(...t) < Math.min(...s);
  });
}

test('in ours nothing stands in another, but for what is on its pad', () => {
  for (const { one, year, levels } of everyState()) {
    const units = unitsOf(levels[2]).filter(({ type }) => type !== 'Invisible FARP'), boxes = units.map(cornersOf);
    units.forEach((unit, i) => units.slice(0, i).forEach((other, k) => {
      assert.ok(isApart(boxes[i], boxes[k]), `${one.id} ${year}: ${unit.type} in ${other.type}`);
      assert.ok(Math.hypot(unit.ahead - other.ahead, unit.right - other.right) >= 7.9, `${one.id} ${year}: ${unit.type} on ${other.type}`);
    }));
  }
});

test('the year and the country change ours by the tables of the templates', () => {
  const made = (id, options) => makeEnsemble(findEnsemble(id, tables), { side: 'red', level: 'hard', ...options }, tables);
  const typesOf = (id, options) => new Set(unitsOf(made(id, options)).map(({ type }) => type));
  assert.ok(typesOf('east-base-camp', { year: 1970, country: 'USSR' }).has('BTR-70') === false);
  assert.ok(typesOf('east-base-camp', { year: 1991, country: 'USSR' }).has('BTR-80'));
  assert.ok(typesOf('nato-base-camp', { year: 1965, side: 'blue', country: 'USA' }).has('bofors40'));
  assert.ok(typesOf('nato-base-camp', { year: 1985, side: 'blue', country: 'USA' }).has('Vulcan'));
});

// ---- one of the user, from a mission

/** A base with a bit of everything: a battery, a pad and its trucks, a patrol on the roads, a depot, two zones, a layer and two flights. */
async function aBase(at) {
  const store = createStore(blank(), { terrain: null, tables }), run = (op, input) => {
    const result = store.run(op, input, op);
    assert.ok(result.ok, `${op}: ${JSON.stringify(result.error)}`);
    return result;
  };
  const made = makeEnsemble(findEnsemble('east-base-supply', tables), { year: 1985, side: 'red', country: 'USSR' }, tables);
  run('place_ensemble', layOut(made, { ...at, headingDeg: 33 }, given, { state: store.state, terrain: null, tables }).input);
  run('add_farp', { side: 'red', country: 'USSR', kind: 'farp', pos: { x: at.x + 420, y: at.y - 200 }, name: 'Nid', callsign: 'Paris',
    frequencyMhz: 131.25 });
  run('add_group', { side: 'red', country: 'USSR', pos: { x: at.x - 420, y: at.y }, units: [{ type: 'BTR-80', count: 3 }], name: 'Ronde',
    route: [{ pos: { x: at.x - 420, y: at.y + 700 }, speedKmh: 25 }, { pos: { x: at.x - 420, y: at.y }, speedKmh: 25 }],
    orders: { roe: 3, alarm: 2 } });
  run('set_group', { groupId: groups(store.state).find(({ name }) => name === 'Ronde').id, spawnChancePct: 40, hiddenOnMfd: true });
  run('add_group', { side: 'blue', country: 'USA', pos: { x: at.x + 700, y: at.y + 100 }, units: [{ type: 'M-113' }], name: 'En face' });
  run('add_static', { side: 'red', country: 'USSR', type: 'Warehouse', pos: { x: at.x + 300, y: at.y + 320 }, headingDeg: 77, dead: true });
  run('add_zone', { name: 'Ronde', shape: 'circle', pos: { x: at.x, y: at.y + 10 }, radiusM: 500, color: '#ff000040',
    properties: { role: 'garde' } });
  run('add_zone', { name: 'Carré', shape: 'quad', corners: [[0, 0], [200, 0], [200, 300], [0, 300]]
    .map(([x, y]) => ({ x: at.x + x, y: at.y + y })) });
  run('add_flight', { side: 'red', country: 'USSR', type: 'Mi-24P', count: 2, player: false, start: 'air', pos: { x: at.x, y: at.y },
    route: [{ pos: { x: at.x + 9000, y: at.y }, altM: 300, altRef: 'AGL', speedKmh: 200 }] });
  return store.state;
}

const clear = clearNear(far), base = await aBase(clear);
const held = within(base, tables, { ...clear, radiusM: 1500 }), entering = goesIn(base, tables, held.groupIds);
const kept = ensembleOf(base, tables, { id: 'own-1', name: 'Base', groups: entering.groups, zoneIds: held.zoneIds,
  middle: middleOfBox(entering.groups.flatMap(({ units }) => units)) });

test('what stands in a circle is kept whole, and what does not go in is counted', () => {
  assert.equal(entering.flights, 1);
  assert.deepEqual([entering.unknown, entering.linked, kept.zones.length, kept.side], [[], 0, 2, 'red']);
  assert.equal(kept.groups.length, groups(base).length - 1);
  const named = (name) => kept.groups.find((group) => group.name === name);
  assert.deepEqual(named('Nid').radio, { callsignId: 3, mhz: 131.25 });
  assert.equal(named('Nid').site, kept.groups.find(({ units }) => units.some(({ type }) => type === 'ATMZ-5' || type === 'ATZ-10')
    && units.length === 4)?.site, 'the trucks stay with their pad');
  assert.deepEqual([named('Ronde').route.length, named('Ronde').orders], [2, { roe: 3, alarm: 2 }]);
  assert.deepEqual(named('Ronde').settings, { hiddenOnMfd: true, spawnChancePct: 40 });
  assert.equal(named('En face').of, 'foe');
  assert.ok(kept.groups.some(({ units }) => units[0].dead));
  assert.deepEqual(kept.zones.map(({ name, color }) => [name, color]), [['Ronde', '#ff000040'], ['Carré', '#ffffff26']]);
  assert.equal(problemOfEnsemble(JSON.parse(JSON.stringify(kept))), null);
  assert.equal(countsOf(kept).units, entering.groups.reduce((sum, { units }) => sum + units.length, 0));
});

/** Turned back and moved back, each unit is where it was, to the metre. */
function assertSame(laid, state, groupIds, at) {
  const turn = -at.headingDeg * Math.PI / 180, placed = groups(state).filter(({ id }) => groupIds.includes(id));
  kept.groups.forEach((group, i) => {
    const now = placed.find(({ id }) => id === groupIds[i]), [one] = laid.units.filter((unit) => unit.group === i);
    assert.equal(now.units.length, group.units.length, group.name);
    group.units.forEach((unit, k) => {
      const { x, y } = now.units[k], [dx, dy] = [x - at.x, y - at.y];
      const ahead = dx * Math.cos(turn) - dy * Math.sin(turn), right = dx * Math.sin(turn) + dy * Math.cos(turn);
      const awayM = Math.hypot(ahead - unit.ahead, right - unit.right);
      assert.ok(Math.abs(awayM - one.fromM) < 1, `${group.name}: ${awayM} m away, ${one.fromM} said`);
      assert.equal(now.units[k].type, unit.type);
    });
  });
}

test(`on ${THEATRE}: put, turned, written and read again, each thing is where it was beside the others, to the metre`, async () => {
  const at = { ...clearNear({ x: far.x + 20000, y: far.y - 15000 }), headingDeg: 137 }, state = blank();
  const room = closestRoom(kept, at, given, { state, terrain, tables }) ?? assert.fail('no room');
  const done = put(state, room.laid), again = await openMiz(await saveMiz(done.state));
  assertSame(room.laid, again, done.groupIds, room.at);
  const [round, quad] = zones(again);
  assert.ok(Math.abs(Math.hypot(round.x - room.at.x, round.y - room.at.y) - Math.hypot(kept.zones[0].ahead, kept.zones[0].right)) < 1);
  assert.equal(quad.corners.length, 4);
  const pad = groups(again).find(({ name }) => name === 'Nid');
  assert.ok(pad && again.docs.warehouses, 'the pad is there');
  const ofTheGround = check(done.state, { terrain, tables }).filter(({ code }) => ['BAD_GROUND', 'WATER_ON_ROUTE'].includes(code));
  for (const { code, ok } of ofTheGround) assert.ok(ok, code);
});

test('once more in the same mission: the names are others, and everything goes in one step', () => {
  const store = createStore(base, { terrain, tables }), before = groups(store.state).length;
  const at = { x: clear.x + 9000, y: clear.y + 6000, headingDeg: 10 };
  const laid = layOut(kept, at, given, { state: store.state, terrain, tables });
  const result = store.run('place_ensemble', laid.input, 'op');
  assert.ok(result.ok, JSON.stringify(result.error));
  const all = groups(store.state), names = [all.map(({ name }) => name), all.flatMap(({ units }) => units.map(({ name }) => name)),
    all.map(({ id }) => id), all.flatMap(({ units }) => units.map(({ id }) => id)), zones(store.state).map(({ name }) => name)];
  for (const list of names) assert.equal(new Set(list).size, list.length);
  assert.equal(all.length, before + kept.groups.length);
  store.undo();
  assert.equal(groups(store.state).length, before);
  assert.equal(zones(store.state).length, 2);
});

test('put where it came from, nothing is put on top of what is there: it goes aside, or it is said', () => {
  const middle = middleOfBox(entering.groups.flatMap(({ units }) => units));
  const laid = layOut(kept, { ...middle, headingDeg: 0 }, given, { state: base, terrain: null, tables });
  const said = new Set([...(laid.bad.get('taken') ?? []), ...laid.aside]);
  laid.input.groups.forEach((_, i) => assert.ok(said.has(i), kept.groups[i].name));
});

test('the other side stays the other side, and a road is found with its way', () => {
  const toBlue = { ...given, side: 'blue', country: 'USA' }, ctx = { state: blank(), terrain: null, tables };
  const laid = layOut(kept, { ...clear, headingDeg: 0 }, toBlue, ctx);
  const sideOf = (name) => laid.input.groups.find((group) => group.name === name).side;
  assert.deepEqual([sideOf('Nid'), sideOf('En face')], ['blue', 'red']);
  const [town] = terrain.towns, road = onRoad(terrain, town, 90, 3000), { headingDeg } = terrain.roads.nearest(road, 5);
  const isAlong = Math.abs(headingDeg - road.headingDeg) % 180 < 1, isAsked = Math.abs(road.headingDeg - 90) <= 90.5;
  assert.ok(isAlong && isAsked, 'on the road, the way that was asked');
});

test('an enemy so close to a pad that he would take it is said, whether he is there already or comes with it', () => {
  const made = (id, side) => makeEnsemble(findEnsemble(id, tables), { year: 1985, side, country: 'USSR' }, tables);
  const at = { x: clear.x + 9000, y: clear.y, headingDeg: 0 }, on = (state) => ({ state, terrain: null, tables });
  const camp = made('east-base-camp', 'red'), pads = made('east-base-helicopters', 'red');
  assert.equal(layOut(pads, at, given, on(blank())).foeM, null);
  assert.equal(layOut(camp, { ...clear, headingDeg: 0 }, given, on(base)).foeM, null, 'no pad, nothing to take');
  const state = put(blank(), layOut(camp, { ...at, x: at.x + 1500 }, { ...given, side: 'blue', country: 'USA' }, on(blank())), null).state;
  const { foeM } = layOut(pads, at, given, on(state));
  assert.ok(foeM > 1000 && foeM < 2000, `${foeM}`);
  assert.ok(layOut(kept, at, given, on(blank())).foeM > 0, 'the one in front goes with it');
});

// ---- at random

/** The same numbers every time. */
function dice(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test(`200 places at random on ${THEATRE}: nothing stands in the water or in a building without being said`, () => {
  const roll = dice(20270101), towns = terrain.towns, state = blank(), ctx = { state, terrain, tables };
  const made = [kept, ...ours.map((one) => makeEnsemble(one, { year: 1985, side: 'red', country: 'USSR' }, tables))];
  const seen = { poses: 0, aside: 0, bad: 0, units: 0, said: 0 };
  while (seen.poses < 200) {
    // around the towns: there are the houses, the woods and the rivers
    const town = towns[Math.floor(roll() * towns.length)], spread = 8000 * roll(), way = 2 * Math.PI * roll();
    const at = { x: Math.round(town.x + spread * Math.cos(way)), y: Math.round(town.y + spread * Math.sin(way)),
      headingDeg: Math.floor(360 * roll()) };
    const laid = layOut(made[seen.poses % made.length], at, given, ctx);
    seen.poses += 1;
    if (laid.isOff) continue;
    const { state: next, groupIds } = put(state, laid), now = new Map(groups(next).map((group) => [group.id, group]));
    seen.aside += laid.aside.length;
    seen.bad += new Set([...laid.bad.values()].flatMap((set) => [...set])).size;
    laid.input.groups.forEach((asked, i) => now.get(groupIds[i]).units.forEach((unit, k) => {
      const { why, x, y } = laid.units.filter(({ group }) => group === i)[k];
      assert.ok(Math.hypot(unit.x - x, unit.y - y) < 0.01, 'what is shown is what is put');
      const ground = terrain.ground(unit), isWet = ground === 'water', isIn = terrain.buildings.near(unit, 0).length > 0;
      seen.units += 1;
      if (isWet || isIn) assert.ok(why, `${asked.name}: ${unit.type} in ${isWet ? 'the water' : 'a building'}, and nobody said so`);
      if (why) seen.said += 1;
    }));
  }
  assert.ok(seen.aside > 20 && seen.said > 0, JSON.stringify(seen));
  console.log(`# ${THEATRE}: ${JSON.stringify(seen)}`);
});

test('a pad whose stock was counted goes in, and it is said that it will be full', () => {
  const store = createStore(blank(), { terrain: null, tables });
  const { groupId, unitId } = store.run('add_farp', { side: 'red', country: 'USSR', kind: 'farp', pos: clear }, 'op');
  assert.equal(goesIn(store.state, tables, [groupId]).stocks, 0);
  assert.ok(store.run('set_airbase', { padId: unitId, amounts: { otherAircraft: 0, aircraft: { 'Mi-24P': 4 } } }, 'op').ok);
  assert.deepEqual([goesIn(store.state, tables, [groupId]).stocks, goesIn(store.state, tables, [groupId]).groups.length], [1, 1]);
});
