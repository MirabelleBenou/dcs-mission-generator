/**
 * What stands around a parked aircraft is beside it, never under it: DCS puts a static on the highest surface that there is above its
 * place, and a tool box that was meant under a wing stood on it.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sceneAround } from '../../../src/engine/life/scenes.js';
import { categoryOf } from '../../../src/engine/life/things.js';
import { tables } from './mission_kit.js';

const { types } = tables.aircraft;
const ofCountries = Object.values(tables.life.aircraft).flat().map(([type, sort]) => ({ type, sort }));
/** What the players fly is parked there too, whatever it is: a helicopter, or one that fights. */
const flown = Object.keys(types).filter((type) => types[type].sizeM && !ofCountries.some((one) => one.type === type))
  .map((type) => ({ type, sort: types[type].helicopter ? 'helicopter' : 'fighter' }));
const TYPES = [...new Map([...ofCountries, ...flown].map((one) => [`${one.type} ${one.sort}`, one])).values()]
  .map((one) => ({ ...one, category: categoryOf(tables, one.type), sizeM: types[one.type].sizeM }));
/** The stands of our maps, from the smallest; then one that the aircraft fills, and one where there is room for everything. */
const STANDS = [[15, 10], [16, 17], [21, 15], [21, 18], [26, 24], [30, 23], [41, 41], [61, 61], [79, 67]];
const standsFor = ([length, width]) => [...STANDS.filter((stand) => stand[0] > length && stand[1] > width), [length + 0.5, width + 0.5],
  [length * 1.4 + 20, width + 24]].map(([lengthM, widthM]) => ({ x: 0, y: 0, lengthM, widthM }));
const COUNTRIES = [['USA', 1950], ['USA', 1985], ['USSR', 1985], ['France', 2010]];

/**
 * Strips, `[front, back, aside]`, in metres from the place of the aircraft, of which nothing here comes from the code that is judged. They
 * are of public figures, rotors turning, around the centre of gravity: that is its place in DCS, by the nose and the tail of an F-5E in two
 * pictures. `wings`: the wing, then the tailplane. `sizeM`: the true length and span, where aircraft.json is wrong by more than a tenth.
 */
const KNOWN = {
  'F-5E-3': { body: [8.5, -6.5, 1], wings: [[3, -2.6, 4.27], [-4.4, -6.5, 2.2]] },
  'F-15C': { body: [10.6, -8.8, 1.1], wings: [[4.2, -3.5, 6.5], [-5, -8.8, 4.3]] },
  'F-14A-95-GR': { sizeM: [19.1, 11.65], body: [10.9, -8.2, 1.2], wings: [[4, -6.5, 5.8], [-5, -8.2, 5]] },
  'MB-339A': { sizeM: [10.97, 10.86], body: [5.2, -5.8, 0.9], wings: [[0.9, -1.9, 5.4], [-4, -5.6, 2.1]] },
  'MiG-29A': { sizeM: [17.32, 11.36], body: [10, -7.3, 1.2], wings: [[3.5, -3.2, 5.7], [-4.4, -7.5, 3.9]] },
  'P-51D': { sizeM: [9.83, 11.28], body: [3.2, -6.7, 0.9], wings: [[0.6, -2.1, 5.64], [-4.9, -6.2, 2]] },
  'P-47D-30': { body: [3.4, -7.6, 1], wings: [[0.8, -2.3, 6.2], [-5.6, -7, 2.5]] },
  'F4U-1D': { body: [3.1, -7.1, 0.8], wings: [[0.5, -2.2, 6.25], [-5.5, -6.8, 2.5]] },
  'La-7': { body: [2.6, -6, 0.7], wings: [[0.5, -1.9, 4.9], [-4.4, -5.6, 1.7]] },
  SpitfireLFMkIX: { sizeM: [9.5, 11.25], body: [2.9, -6.6, 0.8], wings: [[0.7, -1.8, 5.6], [-4.7, -5.8, 1.6]] },
  'Bf-109K-4': { sizeM: [8.95, 9.97], body: [2.7, -6.3, 0.8], wings: [[0.5, -1.7, 5], [-4.6, -5.6, 1.5]] },
  'FW-190A8': { sizeM: [9, 10.51], body: [2.5, -6.5, 0.9], wings: [[0.5, -1.8, 5.25], [-4.5, -5.7, 1.8]] },
  'FW-190D9': { sizeM: [10.19, 10.51], body: [3.6, -6.6, 0.8], wings: [[0.6, -1.8, 5.25], [-4.6, -5.9, 1.8]] },
  MosquitoFBMkVI: { body: [4, -8.4, 0.9], wings: [[3, -2.2, 8.15], [-6.3, -8.2, 3.2]] },
  'C-47': { body: [6.8, -12.6, 1.2], wings: [[3.2, -2.6, 14.5], [-9.4, -12.2, 4.1]] },
  'C-130': { body: [12.8, -17, 2.2], wings: [[5, -2.8, 20.2], [-11.6, -17, 8.1]] },
  'C-17A': { body: [22.8, -30.2, 3.4], wings: [[6.6, -12.7, 25.8], [-22, -30.2, 9.9]] },
  'KC-135': { sizeM: [41.53, 39.88], body: [19.1, -22.4, 1.9], wings: [[8, -9, 19.9], [-16.5, -22.4, 7]] },
  'UH-1H': { body: [4.7, -10.3, 1.3], wings: [[-5, -6.2, 1.5]] },
  'UH-60A': { body: [5.2, -11.6, 1.2], wings: [[-7.6, -9.6, 2.2]] },
  OH58D: { sizeM: [12.85, 10.67], body: [3.9, -7.5, 1], wings: [[-3.6, -4.6, 1]] },
  'CH-47D': { body: [7.8, -7.8, 1.9], wings: [] },
  'Mi-24P': { body: [6.5, -12.7, 1.3], wings: [[0.6, -2.2, 3.3], [-9, -10.5, 1.7]] },
  'Mi-28N': { sizeM: [21.16, 17.2], body: [5.6, -12.6, 1.1], wings: [[0.5, -2, 2.45], [-9.5, -11, 2.5]] },
};
/** The others of a family that the tables have wrong too. */
const FAMILIES = { 'F-14A-95-GR': ['F-14A-135-GR', 'F-14A-135-GR-Early', 'F-14B', 'F-14BU'], 'MB-339A': ['MB-339APAN'],
  'MiG-29A': ['MiG-29G', 'MiG-29S', 'MiG-29 Fulcrum'], 'P-51D': ['P-51D-30-NA', 'TF-51D'], SpitfireLFMkIX: ['SpitfireLFMkIXCW'],
  'KC-135': ['KC135MPRS'], OH58D: ['OH-58D'] };
for (const [type, others] of Object.entries(FAMILIES)) for (const other of others) KNOWN[other] = KNOWN[type];
const isBroad = ({ type, category, sizeM }) => {
  const [length, span] = KNOWN[type]?.sizeM ?? sizeM;
  return category !== 'helicopter' && span > length * 1.1;
};
/** For all of them, by their length and their span. */
function usual(aircraft) {
  const { type, category, sizeM } = aircraft, [l, w] = (KNOWN[type]?.sizeM ?? sizeM).map((size) => size / 2);
  if (category === 'helicopter') {
    return { body: [l, -l * 1.15, Math.max(1.2, w / 5)], wings: [[l * 0.1, -l * 0.5, w], [-l * 0.5, -l, w * 0.25]] };
  }
  return { body: [l * 1.15, -l * 1.15, Math.max(1.2, w / 8)], wings: [[l * (isBroad(aircraft) ? 0.5 : 0.4), -l * 0.5, w],
    [-l * 0.5, -l * 1.15, Math.min(w, Math.max(5, w * 0.4))]] };
}

/** Every scene, on each side: the first draw says which one, the second the side, the others the types of the things. */
function* everyScene(aircraft, stand, [country, year]) {
  for (let scene = 0; scene < 1; scene += 1 / 35) for (const side of [0.2, 0.8]) for (const which of [0, 0.5, 0.99]) {
    const draws = [scene + 0.001, side];
    let drawn = 0;
    const random = () => draws[drawn++] ?? which;
    const things = sceneAround({ tables, year }, random, { stand, headingDeg: 0, aircraft, country, most: 4 });
    yield { things, wanted: drawn - draws.length, said: `${aircraft.type} on ${stand.lengthM} x ${stand.widthM}, ${country} ${year}` };
  }
}
const isUnder = ({ pos, radiusM }, [front, back, aside]) => pos.x < front + radiusM - 0.01 && pos.x > back - radiusM + 0.01
  && Math.abs(pos.y) < aside + radiusM - 0.01;
const isLadder = ({ type }) => type === 'Ladder';

/** Is a thing over or under one of the strips? A ladder may touch the body that it leads into, where its middle is not. */
function isWrong(aircraft, thing) {
  const isOver = ({ body, wings: [wing, ...others] }, isKnown) => {
    // where the tailplane begins is only known by type: a ladder behind a wing stands before it
    const tail = isBroad(aircraft) && isLadder(thing) && !isKnown ? [] : others;
    const strips = [wing, ...tail].filter(Boolean);
    return [...strips, ...(isLadder(thing) ? [] : [body])].some((strip) => isUnder(thing, strip))
      || (isLadder(thing) && isUnder({ ...thing, radiusM: 0 }, body));
  };
  return isOver(usual(aircraft), false) || (aircraft.type in KNOWN && isOver(KNOWN[aircraft.type], true));
}

test('nothing of a scene is under the aircraft, whichever it is and whatever the stand: neither body, nor wing, nor tail', () => {
  const wrong = new Set(), count = { things: 0, under: 0 };
  for (const aircraft of TYPES) for (const stand of standsFor(aircraft.sizeM)) for (const who of COUNTRIES) {
    for (const { things, said } of everyScene(aircraft, stand, who)) for (const thing of things) {
      count.things++;
      if (!isWrong(aircraft, thing)) continue;
      count.under++;
      wrong.add(`${said}: ${thing.type} at ${thing.pos.x}, ${thing.pos.y}`);
    }
  }
  assert.ok(count.things > 1000 && TYPES.length > 120);
  assert.equal(count.under, 0, `${count.under} of ${count.things}: ${[...wrong].slice(0, 12).join('; ')}`);
});

test('where there is room, a scene has all that it wants, one draw for each, its tools by the nose, its ladder where one boards', () => {
  for (const aircraft of TYPES) for (const who of COUNTRIES) {
    const [length] = aircraft.sizeM, stand = standsFor(aircraft.sizeM).at(-1);
    for (const { things, wanted, said } of everyScene(aircraft, stand, who)) {
      assert.equal(things.length, wanted, said);
      const near = ({ pos }) => Math.abs(pos.x) < length * 0.6 && Math.abs(pos.y) < 7;
      assert.ok(things.filter(({ type }) => type.startsWith('Toolbox')).every((thing) => thing.pos.x > 0 && near(thing)), said);
      // never before a propeller: behind the wing then
      assert.ok(things.filter(isLadder).every((thing) => thing.pos.x > 0 !== isBroad(aircraft) && near(thing)), said);
    }
  }
});
