/** Whose the life of a base is, what it looks like that year, what it stands clear of, and what becomes of it when the base changes. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boxAt, gapM } from '../../../src/core/gaps.js';
import { distance, offset } from '../../../src/core/geo.js';
import { isLife, lifeOf } from '../../../src/core/life.js';
import { liveriesOf } from '../../../src/core/liveries.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { countryHas, typeInfo } from '../../../src/core/tables.js';
import { groups } from '../../../src/core/views.js';
import { lifeFor, KINDS_READY } from '../../../src/engine/life/index.js';
import { aircraftOf, categoryOf, gearOf } from '../../../src/engine/life/things.js';
import { countryFor } from '../../../src/ui/countries.js';
import { lifeOfMission } from './judge_life.js';
import { apply, blank, tables } from './mission_kit.js';
import { largeBases, terrain } from './theatre.js';

const field = largeBases[0], { life } = tables;
const ASKED = { level: 'rich', kinds: KINDS_READY, where: 'players', seed: 'A' };
const give = (state, asked = {}) => apply(state, lifeFor({ ...ASKED, ...asked }, { state, terrain, tables }).operations, terrain);
const does = (state, op, input) => runOperation({ state, terrain, tables }, op, input);
const on = (date, ...operations) => apply(blank(), [{ op: 'set_date_time', input: { date } }, ...operations], terrain);
const flight = (more = {}) => ({ op: 'add_flight', input: { side: 'red', country: 'USSR', type: 'Mi-8MT', count: 2, player: false,
  start: 'parkingCold', airbaseId: field.id, ...more } });
const flies = ({ units: [{ kind }] }) => kind === 'Planes' || kind === 'Helicopters';
const openGround = (from) => Array.from({ length: 2500 }, (_, i) => ({ x: field.x + from + (i % 50) * 900,
  y: field.y + Math.floor(i / 50) * 900 })).find((p) => terrain.ground(p) === 'free' && terrain.freeShare(p, 400) > 0.9
    && terrain.slopeDeg(p) <= 4 && !terrain.buildings.near(p, 300).length && !terrain.roads.nearest(p, 200));

test('the whole side without any player: each base once, and nothing stands in something else', () => {
  const pad = { op: 'add_farp', input: { side: 'red', country: 'USSR', pos: openGround(9000), kind: 'farp' } };
  for (const state of [on('1985-07-01', flight()), on('1985-07-01', pad), on('1985-07-01', flight(), pad)]) {
    for (const where of ['side', 'players']) {
      const { bases } = lifeFor({ ...ASKED, where }, { state, terrain, tables }), names = bases.map(({ kind, id }) => `${kind} ${id}`);
      assert.ok(names.length > 0 && new Set(names).size === names.length, names.join());
      const parked = lifeOfMission(give(state, { where })).filter(flies);
      assert.ok(parked.length > 0 && parked.every((a) => parked.every((b) => a === b || distance(a, b) > 5)));
    }
  }
});

test('the table of the aircraft holds together: DCS gives each to its country, in the years of both', () => {
  const { aircraft, formerly, colours, families } = life, known = Object.keys(tables.countries.countries);
  const common = ['west', 'east'], listed = Object.keys(aircraft).filter((name) => !common.includes(name));
  // all but those who never had an air force of their own
  assert.deepEqual(known.filter((name) => !aircraft[name] && !formerly[name]), ['Insurgents']);
  for (const name of [...listed, ...Object.keys(formerly), ...Object.values(families).flat()]) assert.ok(known.includes(name), name);
  for (const [name, rows] of Object.entries(aircraft)) {
    assert.equal(new Set(rows.map(([type]) => type)).size, rows.length, `${name}: a type twice`);
    for (const [type, , from, until] of rows) {
      const said = `${name} ${type} ${from}-${until}`;
      assert.ok(tables.aircraft.types[type]?.sizeM && from >= 1940 && (until === null || until >= from), said);
      if (!common.includes(name)) assert.ok(countryHas(tables, name, categoryOf(tables, type), type), said);
    }
  }
  for (const [type, ours] of Object.entries(colours)) {
    for (const livery of Object.values(ours)) assert.ok(liveriesOf(tables, type).some(({ id }) => id === livery), `${type} ${livery}`);
  }
});

test('no Hornet and no Eagle but for those who had them, and no truck of 1939 in our days', () => {
  const had = (...types) => Object.keys(tables.countries.countries).filter((name) => [1975, 1985, 1995, 2010]
    .some((year) => aircraftOf(tables, name, year).some(({ type }) => types.includes(type)))).sort();
  assert.deepEqual(had('F/A-18A', 'F/A-18C', 'FA-18C_hornet'),
    ['Australia', 'Canada', 'Finland', 'Kuwait', 'Malaysia', 'Spain', 'Switzerland']);
  assert.deepEqual(had('F-15C', 'F-15E'), ['CJTF Blue', 'Israel', 'Japan', 'Saudi Arabia', 'South Korea', 'USA', 'USAF Aggressors']);
  const flown = (name, year) => aircraftOf(tables, name, year).map(({ type }) => type);
  assert.ok(flown('India', 1985).includes('MiG-21Bis') && flown('Afghanistan', 1985).includes('MiG-21Bis'));
  for (const name of ['Belgium', 'Norway', 'Denmark']) assert.ok(flown(name, 1985).includes('F-16A MLU'), name);
  assert.ok(flown('Pakistan', 1985).includes('F-16A') && flown('Russia', 1985).includes('MiG-29A'));
  assert.ok(!flown('Argentina', 1982).includes('SA342L'));
  const trucks = (name, year) => ['truck', 'car'].flatMap((sort) => gearOf(tables, sort, name, year)).map(({ type }) => type);
  for (const name of ['USA', 'France', 'UK']) {
    const [then, now] = [1944, 2010].map((year) => trucks(name, year));
    assert.ok(then.includes('Bedford_MWD') && !now.includes('Bedford_MWD') && now.length > 1, name);
  }
});

test('an aircraft is not shown in the colours of the other side when DCS has some that are its own', () => {
  const liveryOf = (name, year, type) => aircraftOf(tables, name, year).find((one) => one.type === type)?.livery;
  assert.match(liveryOf('Iran', 1985, 'F-14A-95-GR'), /^IIAF/);
  assert.match(liveryOf('Afghanistan', 1985, 'MiG-21Bis'), /^Afghanistan/);
  for (const name of ['Argentina', 'Iraq']) assert.doesNotMatch(liveryOf(name, 2010, 'C-130'), /IRIAF/);
  for (const name of ['Argentina', 'Iran']) assert.doesNotMatch(liveryOf(name, 1985, 'UH-1H'), /RF Air Force/);
});

test('in a ready-made camp or yard, no two things are in one another, whatever the country and the year bring', () => {
  const sizeOf = (type) => {
    const box = tables.unitSizes.boxesM[type];
    return box ? [box[0] + box[1], box[2] + box[3]] : typeInfo(tables, 'static', type)?.sizeM ?? [0.6, 0.6];
  };
  const isOne = (sort) => ['tent', 'box'].includes(sort); // those of a layout are all of the first type
  for (const { id, pieces } of [...life.camps, ...life.yards, ...life.posts]) for (const family of ['west', 'east', 'axis']) {
    const typesOf = ([sort]) => life.gear[sort].filter(([, of]) => of === null || of === family).slice(0, isOne(sort) ? 1 : undefined);
    const boxes = pieces.map((piece) => typesOf(piece).map(([type, , from, , until = 9999]) => ({ type, from, until,
      box: boxAt({ x: piece[1], y: piece[2] }, piece[3], sizeOf(type)) })));
    boxes.forEach((some, i) => boxes.slice(i + 1).forEach((others) => some.forEach((a) => others.forEach((b) => {
      if (a.from > b.until || b.from > a.until) return;
      assert.ok(gapM(a.box, b.box) > 0, `${id}, ${family}: ${a.type} and ${b.type}`);
    }))));
  }
});

test('what the author of the mission put beside a stand, and the way of a column, are left clear', () => {
  const plain = on('1985-07-01', flight({ player: true })), before = lifeOfMission(give(plain)), target = before.filter(flies)[2];
  const beside = { x: target.x + 12, y: target.y };
  const tent = does(plain, 'add_static', { side: 'red', country: 'USSR', type: 'FARP Tent', pos: beside }).state;
  const [length, width] = typeInfo(tables, 'static', 'FARP Tent').sizeM;
  const shapeOf = ({ units: [unit] }) => {
    const sizeM = typeInfo(tables, 'plane', unit.type)?.sizeM ?? typeInfo(tables, 'helicopter', unit.type)?.sizeM ?? [0.6, 0.6];
    return boxAt(unit, unit.headingDeg, sizeM);
  };
  const his = groups(tent).find(({ units }) => units[0].type === 'FARP Tent').units[0], box = boxAt(his, his.headingDeg, [length, width]);
  assert.ok(before.some((piece) => gapM(shapeOf(piece), box) <= 0), 'the tent is where the life was');
  const after = lifeOfMission(give(tent));
  assert.ok(after.length > 0 && after.every((piece) => gapM(shapeOf(piece), box) > 0));
  // from one side of the airfield to the other, over that stand
  const ends = Array.from({ length: 12 }, (_, i) => offset(target, i * 15, 2800)).map((end) => [end,
    { x: 2 * target.x - end.x, y: 2 * target.y - end.y }]);
  const isGround = (p) => terrain.ground(p) === 'free' && terrain.slopeDeg(p) < 5 && !terrain.buildings.near(p, 60).length
    && terrain.airfields.every(({ stands }) => stands.every((stand) => distance(stand, p) > 400));
  const way = ends.find((both) => both.every(isGround));
  const column = does(plain, 'add_group', { side: 'red', country: 'USSR', pos: way[0], units: [{ type: 'Ural-375', count: 2 }],
    route: [{ pos: way[1] }] }).state;
  const road = { points: way, isFull: false, reachM: 0 };
  assert.ok(before.some((piece) => gapM(shapeOf(piece), road) < 4), 'the column goes over the life that was there');
  assert.ok(lifeOfMission(give(column)).every((piece) => gapM(shapeOf(piece), road) >= 4));
});

test('a base that changes hands loses its life, and a country that has nothing else may change sides', () => {
  const lived = give(on('1985-07-01'), { where: 'chosen', chosen: [{ airbaseId: field.id }], side: 'blue' });
  const [{ country }] = lifeOfMission(lived), count = lifeOfMission(lived).length;
  assert.ok(count > 0);
  const same = does(lived, 'set_airbase', { airbaseId: field.id, side: 'blue' });
  assert.equal(lifeOfMission(same.state).length, count);
  const handed = does(same.state, 'set_airbase', { airbaseId: field.id, side: 'red' });
  assert.equal(lifeOfMission(handed.state).length, 0);
  assert.deepEqual(handed.warnings.find(({ code }) => code === 'LIFE_CHANGED_SIDE')?.params, { n: count });
  const moved = does(lived, 'set_country_side', { country, side: 'red' });
  assert.equal(lifeOfMission(moved.state).length, 0);
  assert.deepEqual(moved.warnings.map(({ code, params }) => [code, params.n]), [['LIFE_CHANGED_SIDE', count]]);
  const own = does(lived, 'add_static', { side: 'blue', country, type: 'FARP Tent', pos: openGround(9000) }).state;
  assert.throws(() => does(own, 'set_country_side', { country, side: 'red' }), ({ code, params }) => code === 'COUNTRY_IN_USE'
    && params.count === 1);
  // and nothing that is put by hand takes the country of what is there for the eye
  const wanted = { side: 'blue', category: 'vehicle', types: ['M 818'] };
  assert.equal(countryFor(lived, tables, wanted), countryFor(on('1985-07-01'), tables, wanted));
});

test('only a static is known by its name alone, and the numbers of the mission leave the life out', () => {
  const named = does(blank(), 'add_flight', { side: 'red', country: 'USSR', type: 'Mi-8MT', count: 1, player: true, start: 'parkingCold',
    airbaseId: field.id, name: 'AMB-01-01' }).state;
  const [view] = groups(named);
  assert.ok(!isLife({ ...view, meta: {} }) && isLife({ ...view, category: 'static', meta: {} }));
  const plain = on('1985-07-01', flight({ player: true })), lived = give(plain);
  const told = (state) => does(state, 'describe_mission', {}).mission, { life: n, ...others } = told(lived);
  assert.deepEqual([others, n], [told(plain), lifeOf(lived).count.statics]);
});
