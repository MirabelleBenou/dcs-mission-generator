/**
 * The session is a limit, not a wish: whatever was asked, no way is longer than what it allows, unless the user asked for both ends of it.
 * MG_DRAWS sets how many draws each case gets; 300 of them take a few minutes.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { longestWayM, neededMin } from '../../../src/core/session.js';
import { standsFor } from '../../../src/core/stands.js';
import { airbaseSides, groups } from '../../../src/core/views.js';
import { createRandom, pick } from '../../../src/engine/random.js';
import { SPARE, flatland, numberOf } from './flatland.js';
import { THEATRE, apply, blank, orderWith, play, tables } from './mission_kit.js';
import { largeBases, terrain as syria } from './theatre.js';

const PER_CASE = Number(process.env.MG_DRAWS || 6);
const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const HINDS = { type: 'Mi-24P', count: 2 };
const FLIGHTS = {
  helicopters: [HINDS],
  planes: [{ type: 'F-16C_50', count: 2 }],
  both: [HINDS, { type: 'F-4E-45MC', count: 2 }],
};
/** The longest way of a flight, from the middle of its airfield, by the numbers of the user: 35 minutes at 180 km/h in an hour. */
const MOST_KM = {
  'Mi-24P': { 60: 105, 90: 195, 120: 220 }, 'F-16C_50': { 60: 421, 90: 700, 120: 700 }, 'F-4E-45MC': { 60: 397, 90: 700, 120: 700 },
};
const wayKm = ({ route }) => [route.at(-1), ...route.slice(1)].reduce((sum, p, i, all) => sum + (i ? metres(p, all[i - 1]) : 0), 0) / 1000;
const flightsOf = (state) => groups(state).filter((g) => g.players);
/** For a team, the draw says it of the last one home. */
const isSaid = ({ refused }) => refused.some(({ code }) => ['TOO_FAR_FOR_SESSION', 'TOO_SHORT_TOGETHER'].includes(code));
const isChecked = (state, terrain) => check(state, { terrain, tables }).find(({ code }) => code === 'TOO_FAR').state === 'toSee';

test('an hour leaves 105 km to a helicopter, an hour and a half 195, and no session more than 220', () => {
  const hind = { category: 'helicopter', cruiseKmh: 220 };
  assert.deepEqual([60, 90, 120, 360].map((minutes) => longestWayM(hind, minutes)), [105000, 195000, 220000, 220000]);
  assert.equal(longestWayM({ ...hind, cruiseKmh: 300 }, 60), 105000, 'whatever its cruise speed');
  // a plane loses a quarter of the five minutes of its climb
  assert.equal(longestWayM({ category: 'plane', cruiseKmh: 800 }, 60), Math.round((35 - 5 / 4) * 0.85 * 800 * 1000 / 60));
  assert.equal(longestWayM({ ...hind, type: 'Mi-24P', count: 4 }, 60), 96000, 'four take three minutes more to leave');
  assert.equal(longestWayM({ ...hind, type: 'Mi-8MT', count: 2 }, 60), 87000, 'and two Mi-8MT, six');
  assert.equal(longestWayM({ category: 'plane', cruiseKmh: 800 }, 240), 700000);
  assert.deepEqual([105000, 106000, 220000, 221000].map((lengthM) => neededMin(hind, lengthM)), [60, 65, 100, null]);
});

test('no way is longer than the session allows, unless both its ends were asked: the draw says so, and the check too', () => {
  const kept = { drawn: 0, said: 0, refused: 0 };
  const cases = [60, 90, 120].flatMap((sessionMin) => Object.keys(FLIGHTS).flatMap((kind) => ['nothing', 'place', 'base', 'both']
    .map((asks) => ({ sessionMin, kind, asks }))));
  for (const { sessionMin, kind, asks } of cases) {
    const flights = FLIGHTS[kind];
    const longest = [];
    for (let i = 0; i < PER_CASE; i++) {
      const random = createRandom('session', [sessionMin, kind, asks, i].join('.'));
      const place = ['place', 'both'].includes(asks) && pick(random, syria.towns);
      const side = pick(random, ['blue', 'red']);
      const [first, ...others] = flights;
      const based = ['base', 'both'].includes(asks) ? { ...first, airfieldId: pick(random, largeBases).id } : first;
      const order = orderWith({
        seed: `${i}`, sessionMin, side, players: { flights: [based, ...others] },
        objective: place ? { near: { x: place.x, y: place.y } } : {},
      });
      const { result, after } = play(order, syria);
      if (!result.summary) { kept.refused++; continue; }
      kept.drawn++;
      assert.equal(isChecked(after, syria), isSaid(result), `the check and the draw differ: ${JSON.stringify(order)}`);
      if (isSaid(result) && asks === 'both') continue;
      if (isSaid(result)) {
        // at the edge of the map, no airfield is near enough to the objective, but the one that is attacked; or nothing to the one asked
        const { objective } = result.summary;
        // where a front line parts the sides, the airfields beyond it are nobody's to leave from
        const sides = airbaseSides(after), isOpen = (a) => !tables.theatres.theatres[after.theatre].front || sides[a.id] === side;
        // an airfield that has not the stands for every flight is no base of theirs, however near
        const hasRoom = (a) => flights.every(({ type, count }) => standsFor({ state: blank(), terrain: syria, tables }, a.id,
          tables.aircraft.types[type].helicopter ? 'helicopter' : 'plane', type).length >= count);
        const nearestKm = Math.min(...syria.airfields.filter((a) => a.runways.length && isOpen(a) && hasRoom(a))
          .map((a) => metres(a, objective) / 1000).filter((km) => km > 5));
        const isAlone = place ? nearestKm > MOST_KM[flights[0].type][sessionMin] * 0.4 : asks === 'base';
        assert.ok(isAlone, `${Math.round(nearestKm)} km: ${JSON.stringify(order)}`);
        kept.said++;
        continue;
      }
      flightsOf(after).forEach((g) => {
        assert.ok(wayKm(g) <= MOST_KM[g.units[0].type][sessionMin] + 0.1, `${wayKm(g)} km: ${JSON.stringify(order)}`);
        longest.push(wayKm(g));
      });
    }
    if (!longest.length) continue;
    longest.sort((a, b) => a - b);
    const [median, most] = [longest[longest.length >> 1], longest.at(-1)].map(Math.round);
    console.log(`# ${sessionMin} min, ${kind}, asks for ${asks}: ${longest.length} ways, median ${median} km, longest ${most} km`);
  }
  console.log(`# ${JSON.stringify(kept)}`);
  // a base that was asked may be far behind the line
  const hasLine = Boolean(tables.theatres.theatres[THEATRE].front);
  assert.ok(kept.refused <= kept.drawn / 20 && kept.said <= kept.drawn / (hasLine ? 6 : 10), JSON.stringify(kept));
});

test('a base and a place that are too far apart: the mission is made, and what it would take is said first, as the check says it', () => {
  const hinds = { flights: [{ ...HINDS, airfieldId: numberOf('Oak') }] };
  const order = (near, changes = {}) => orderWith({ sessionMin: 60, players: hinds, objective: { kind: 'depot', near }, ...changes });
  const [oak, far] = [{ x: 55000, y: 65000 }, { x: -20000, y: 45000 }];
  const { result, after } = play(order(far), flatland);
  const [{ code, role, params }] = result.refused;
  assert.deepEqual([role, code, params.sessionMin], ['flight', 'TOO_FAR_FOR_SESSION', 60]);
  const [hind] = flightsOf(after);
  assert.ok(Math.abs(wayKm(hind) - params.lengthM / 1000) < 0.1 && params.lengthM > 2 * (metres(oak, far) - 2000));
  assert.equal(params.neededMin, Math.ceil((25 + params.lengthM / 3000) / 5) * 5);
  const nearest = flatland.airfields.filter(({ x, y }) => metres({ x, y }, result.summary.objective) > 15000)
    .reduce((a, b) => (metres(b, result.summary.objective) < metres(a, result.summary.objective) ? b : a));
  assert.equal(params.base, nearest.name);
  assert.ok(isChecked(after, flatland), 'the check agrees');
  // with the time that it asks for, it is no longer said; and beyond 220 km, no time is enough
  const longer = play(order(far, { sessionMin: params.neededMin }), flatland);
  assert.ok(!isSaid(longer.result) && !isChecked(longer.after, flatland));
  const across = play(order({ x: -140000, y: 40000 }, { sessionMin: 240 }), flatland).result.refused[0];
  assert.deepEqual([across.code, across.params.neededMin], ['TOO_FAR_FOR_SESSION', null]);
});

test('a place alone: the nearest base that will do, a helicopter field or a pad of the players included, but never for a plane', () => {
  const near = { x: 27000, y: 34000 };
  const field = { id: SPARE, name: 'H90', x: 12000, y: 22000, runways: [],
    stands: [1, 2].map((id) => ({ id, name: `${id}`, x: 12000 + 40 * id, y: 22000, helicopter: true, plane: false })) };
  const terrain = { ...flatland, airfields: [...flatland.airfields, field] };
  const from = (flights, state = blank()) => play(orderWith({ objective: { kind: 'depot', near }, players: { flights } }), terrain, state);
  assert.equal(from([HINDS]).result.summary.base.name, 'H90');
  assert.notEqual(from([{ ...HINDS, count: 4 }]).result.summary.base.name, 'H90', 'two stands');
  assert.notEqual(from([{ type: 'F-4E-45MC', count: 2 }]).result.summary.base.name, 'H90', 'no runway');
  const pad = { op: 'add_static', input: {
    side: 'blue', country: 'CJTF Blue', type: 'Invisible FARP', name: 'PAD', pos: { x: 13000, y: 28000 } } };
  const { after, result } = from([HINDS, HINDS], apply(blank(), [pad], terrain));
  assert.equal(result.summary.base.name, 'PAD');
  const starts = flightsOf(after).flatMap((g) => g.units);
  assert.equal(starts.length, 4);
  starts.forEach((u, i) => {
    assert.ok(metres(u, pad.input.pos) > 60 && metres(u, pad.input.pos) < 600);
    starts.slice(i + 1).forEach((v) => assert.ok(metres(u, v) > 20, 'each has its place'));
  });
  assert.equal(flightsOf(after)[0].route[0].type, 'groundCold');
});
