/**
 * What stands around a parked aircraft is beside it, never under it: DCS puts a static on the highest surface that there is above its
 * place, and a tool box that was meant under a wing stood on it.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sceneAround } from '../../../src/engine/life/scenes.js';
import { categoryOf } from '../../../src/engine/life/things.js';
import { tables } from './mission_kit.js';

const TYPES = [...new Map(Object.values(tables.life.aircraft).flat().map(([type, sort]) => [`${type} ${sort}`, { type, sort }])).values()]
  .map((one) => ({ ...one, category: categoryOf(tables, one.type), sizeM: tables.aircraft.types[one.type].sizeM }));
/** The stands of our maps, from the smallest; then one that the aircraft fills, and one where there is room for everything. */
const STANDS = [[15, 10], [16, 17], [21, 15], [21, 18], [26, 24], [30, 23], [41, 41], [61, 61], [79, 67]];
const standsFor = ([length, width]) => [...STANDS.filter((stand) => stand[0] > length && stand[1] > width), [length + 0.5, width + 0.5],
  [length * 1.4 + 20, width + 24]].map(([lengthM, widthM]) => ({ x: 0, y: 0, lengthM, widthM }));
const COUNTRIES = [['USA', 1950], ['USA', 1985], ['USSR', 1985], ['France', 2010]];

/**
 * Strips, `[front, back, aside]`, in metres from the place of the aircraft, of which nothing here comes from the code that is judged.
 * These are of public figures, around the centre of gravity: that is its place in DCS, by the nose and the tail of an F-5E in two pictures.
 */
const KNOWN = {
  'F-5E-3': { body: [8.5, -6.5, 1], wings: [[3, -2.6, 4.27], [-4.4, -6.5, 2.2]] },
  'F-15C': { body: [10.6, -8.8, 1.1], wings: [[4.2, -3.5, 6.5], [-5, -8.8, 4.3]] },
  'P-47D-30': { body: [3.4, -7.5, 1], wings: [[0.8, -2, 6.2], [-5.5, -7, 2.5]] },
  MosquitoFBMkVI: { body: [4, -8.4, 0.9], wings: [[3, -2.2, 8.15], [-6.5, -8.2, 3.2]] },
  'C-47': { body: [6.8, -12.6, 1.2], wings: [[3.2, -2.6, 14.5], [-9.7, -12.2, 4.1]] },
  'C-130': { body: [12.8, -17, 2.2], wings: [[5, -2.8, 20.2], [-11.6, -17, 8.1]] },
  'C-17A': { body: [22.8, -30.2, 3.4], wings: [[6.6, -12.7, 25.8], [-22, -30.2, 9.9]] },
  'UH-60A': { body: [5.2, -10.4, 1.2], wings: [[-7.6, -9.6, 2.2]] },
  'CH-47D': { body: [7.8, -7.8, 1.9], wings: [] },
  'Mi-24P': { body: [6.5, -11, 1.3], wings: [[0.6, -2.2, 3.3], [-9, -10.5, 1.7]] },
};
/** For the others, by their length and their span. */
function usual({ type, category, sizeM }) {
  const [l, w] = sizeM.map((size) => size / 2), isRotor = category === 'helicopter', hasPropellers = w / l > 1.1;
  if (isRotor) return { body: [l, -l, Math.max(1.2, w / 5)], wings: [[l * 0.1, -l * 0.5, w], [-l * 0.5, -l, w * 0.25]] };
  return { body: [l * 1.15, -l * 1.15, Math.max(1.2, w / 8)], wings: [[l * (hasPropellers ? 0.5 : 0.4), -l * 0.5, w],
    [-l * 0.5, -l * 1.15, Math.min(w, type.startsWith('F-14') ? 5 : Math.max(5, w * 0.4))]] };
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

test('nothing of a scene is under the aircraft, whichever it is and whatever the stand: neither body, nor wing, nor tail', () => {
  const wrong = new Map(), count = { things: 0, under: 0 };
  for (const aircraft of TYPES) for (const stand of standsFor(aircraft.sizeM)) for (const who of COUNTRIES) {
    for (const { things, said } of everyScene(aircraft, stand, who)) for (const thing of things) {
      // a ladder leans on the body
      const strips = [usual(aircraft), KNOWN[aircraft.type]].filter(Boolean)
        .flatMap(({ body, wings }) => (isLadder(thing) ? wings : [body, ...wings]));
      count.things++;
      if (!strips.some((strip) => isUnder(thing, strip))) continue;
      count.under++;
      wrong.set(`${said}: ${thing.type} at ${thing.pos.x}, ${thing.pos.y}`, true);
    }
  }
  assert.ok(count.things > 1000 && TYPES.length > 80);
  assert.equal(count.under, 0, `${count.under} of ${count.things}: ${[...wrong.keys()].slice(0, 12).join('; ')}`);
});

test('where there is room, a scene has all that it wants, one draw for each thing, its ladder and its tools beside the nose', () => {
  for (const aircraft of TYPES) for (const who of COUNTRIES) {
    const [length] = aircraft.sizeM, stand = standsFor(aircraft.sizeM).at(-1);
    for (const { things, wanted, said } of everyScene(aircraft, stand, who)) {
      assert.equal(things.length, wanted, said);
      const near = things.filter((thing) => isLadder(thing) || thing.type.startsWith('Toolbox'));
      assert.ok(near.every(({ pos }) => pos.x > 0 && pos.x < length * 0.6 && Math.abs(pos.y) < 7), said);
    }
  }
});
