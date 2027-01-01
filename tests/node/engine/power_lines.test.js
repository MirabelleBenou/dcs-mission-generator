/** The draws keep off the power lines, where the map has them: nobody lands within 150 m of one, and a low way passes above. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carriages } from '../../../src/core/carriage.js';
import { check } from '../../../src/core/checks.js';
import { LINE_M, isNearLine, isUnderLine, linesOf } from '../../../src/core/power-lines.js';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { everyEnsemble, layOut, makeEnsemble } from '../../../src/engine/ensembles.js';
import { THEATRE, apply, blank, orderWith, play, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

const lines = linesOf(terrain);
const known = { skip: !lines && `nobody knows the lines of ${THEATRE}` };
const DRAWS = 24, MOST_TRIED = 300;
/** The same map as if nobody knew its lines. */
const blind = new Proxy(terrain, { get: (map, key) => (key === 'powerLines' ? null
  : typeof map[key] === 'function' ? map[key].bind(map) : map[key]) });
const seeds = (count) => Array.from({ length: count }, (_, i) => `W${i}`);
const sideOf = (i) => (i % 2 ? 'red' : 'blue');
const transport = (seed, i) => orderWith({ genre: 'transport', seed, side: sideOf(i),
  players: { flights: [{ type: i % 2 ? 'Mi-8MT' : 'UH-1H', count: 2, ...(i % 3 === 2 && { crew: 'ai' }) }] } });
/** Where a draw takes men, and where it puts them down; nothing when it finds no mission. */
const stopsIn = (order, map) => {
  const { summary, operations } = draw(order, { terrain: map, state: blank(), tables });
  return summary ? carriages(apply(blank(), operations, map), tables).flatMap(({ from, to }) => [from, to]).filter(Boolean) : [];
};

test('men are taken and put down 150 m and more from any line', known, () => {
  let stops = 0;
  seeds(DRAWS).forEach((seed, i) => {
    const places = stopsIn(transport(seed, i), terrain);
    stops += places.length;
    assert.deepEqual(places.filter((place) => isNearLine(terrain, place)), [], seed);
  });
  assert.ok(stops >= DRAWS, `${stops}`);
});

test('where a draw would land beside a line, it lands somewhere else', known, () => {
  const isBeside = (place) => isNearLine(terrain, place);
  const found = seeds(MOST_TRIED).map(transport).find((order) => stopsIn(order, blind).some(isBeside));
  assert.ok(found, `none of ${MOST_TRIED} draws would land beside a line`);
  const places = stopsIn(found, terrain);
  assert.ok(places.length > 0 && !places.some(isBeside));
});

test('a pad of ours is 150 m and more from any line', known, () => {
  let pads = 0;
  seeds(DRAWS).forEach((seed, i) => {
    const { summary, operations } = draw(orderWith({ genre: 'strike', seed, side: sideOf(i),
      players: { flights: [{ type: 'Mi-24P', count: 2 }], farp: true } }), { terrain, state: blank(), tables });
    if (!summary) return;
    const found = groups(apply(blank(), operations, terrain)).flatMap(({ units }) => units).filter(({ kind }) => kind === 'Heliports');
    pads += found.length;
    assert.deepEqual(found.filter((pad) => isNearLine(terrain, pad)), [], seed);
  });
  assert.ok(pads > 0);
});

test('under the radars a helicopter stays at 30 m, but where its way passes a line', known, () => {
  let [raised, low] = [0, 0];
  seeds(DRAWS).forEach((seed, i) => {
    const { after } = play(orderWith({ genre: 'airDefence', seed, side: sideOf(i),
      players: { flights: [{ type: 'Mi-24P', count: 2 }] } }), terrain);
    groups(after).filter(({ category }) => category === 'helicopter').forEach(({ route }) => route.forEach((point, k) => {
      if (point.type !== 'turningPoint' || point.altRef !== 'AGL' || point.altM > LINE_M.crossM) return;
      const isUnder = [[route[k - 1], point], [point, route[k + 1]]].some(([from, to]) => from && to && isUnderLine(terrain, from, to));
      if (isUnder) raised += 1;
      else low += 1;
      assert.equal(point.altM, isUnder ? LINE_M.crossM : 30, `${seed} ${point.name}`);
    }));
    const { params } = check(after, { terrain, tables }).find(({ code }) => code === 'POWER_LINES');
    assert.deepEqual(params.found.filter(({ why }) => why === 'low'), [], 'the check has nothing to say of a draw');
  });
  assert.ok(raised > 0 && low > 0, `${raised} raised, ${low} low`);
});

test('a pad of an ensemble does not stay under a line: it goes aside with its site, or is said to be there', known, () => {
  const ctx = { state: blank(), terrain, tables }, whose = { side: 'red', country: 'USSR', countryOf: () => 'USSR' };
  const withPad = everyEnsemble(tables).find(({ family, pieces }) => family === 'east' && pieces.some(({ pad }) => pad));
  const made = makeEnsemble(withPad, { level: 'normal', year: 1985, side: 'red', country: 'USSR' }, tables);
  const isOpen = (at) => terrain.ground(at) === 'free' && terrain.slopeDeg(at) < 6;
  const padsOf = ({ groups: all }) => all.filter(({ category }) => category === 'static').flatMap(({ units }) => units)
    .filter(({ type }) => tables.statics.types[type]?.category === 'Heliports');
  let [aside, said] = [0, 0];
  for (const at of lines.all.flat().filter(isOpen).slice(0, 60).map(({ x, y }) => ({ x, y, headingDeg: 0 }))) {
    const laid = layOut(made, at, whose, ctx), near = padsOf(laid.input).filter(({ pos }) => isNearLine(terrain, pos)).length;
    assert.ok(!near || laid.bad.size > 0, 'a pad is under a line and nothing says so');
    if (laid.bad.has('line')) said += 1;
    else if (!near) aside += 1;
  }
  assert.ok(aside + said > 30 && said > 0, `${aside} aside, ${said} said`);
});
