/**
 * The line that parts the two sides. On a map that has one, the draws are judged by `judge_front.js`; on one that has none, they are what
 * they were before there was any line: the prints of tests/fixtures/engine/draws_without_a_line.json were taken then. A change of the
 * generator that is meant to change the draws takes them again: MG_TAKE_PRINTS=1 node --test tests/node/engine/front.test.js
 * `changedByTracks` are those that the racetracks changed when they began to lean, with the print of before: a team keeps the sky in each.
 * `changedByRunways` are those that the length of the runways changed, with the print of before and the airfield that was too short.
 * `changedByRadars` are those whose warning radar was too far to the side of the objective, `changedByRails` those with a unit within 15 m
 * of a railway, both with the print of before. The Caucasus has its prints since the draws count the airfields of a whole team.
 * All were taken again when the draws learned what DCS had made of them, on 31 December 2026: the hours of the engines, of the columns and
 * of the climb, and two forces that see each other for certain. On Syria 126 of the 144 changed and on the Caucasus 123. The 15 orders of
 * a strike or of an air defence by one or two helicopters alone are what they were, on both maps: nothing that DCS showed is in them. The
 * others that did not change find no mission, 1 on Syria and 5 on the Caucasus, or strike in a session that has time to spare, 2 and 1.
 * And again the same day, with the roads of the game's own road file: all 144 of Syria, where a base may now be anywhere and no longer
 * around Homs alone, and 138 on the Caucasus. The roads did it: on the files of before, the same code changes one draw of Syria, that
 * looks for a building, and none of the Caucasus.
 * The Persian Gulf, Nevada and Normandy have their prints since they have their ground. One close support of Syria changed that day (7):
 * the road that was between the places of the two forces was not between their vehicles. None of the Caucasus did.
 * The Marianas took theirs again on 1 January 2027, when DCS showed 680 km2 of land in the sea that nobody had read: a draw there picks a
 * place among those of the islands, and that list is another one. All the 36 air defences changed on both maps, 28 and 27 strikes, and 8
 * interdictions of today. The others strike something that the map has, or find no mission.
 * The same day, all the 177 close supports of Syria, the Caucasus (33), the Persian Gulf, Nevada and Normandy took theirs again, and no
 * other genre: the reasons and the notes say otherwise that the two forces wait. Without these, 170 are the same to the metre and to the
 * type; the 7 others (1, 0, 2, 2 and 2) had a force that went to a place from where nobody would ever have fired.
 * Then 110 of them did once more (25, 18, 23, 23 and 21), those where tanks have the others in range as they wake: these wake as the
 * players arrive, by another distance. Every vehicle, every road and every flight is where it was.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { longestRunwayM } from '../../../src/core/runways.js';
import { headingTo } from '../../../src/core/geo.js';
import { LARGE_FIELD_M } from '../../../src/core/limits.js';
import { airbaseSides, groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { angleBetween } from '../../../src/engine/geometry.js';
import { lineOf } from '../../../src/engine/line.js';
import { createRandom, pick } from '../../../src/engine/random.js';
import { reachM, shortestOnTheMoveM } from '../../../src/engine/strength.js';
import { REFUSALS } from '../../../src/engine/why.js';
import { LEVELS } from '../../../src/engine/templates.js';
import { depthOf, judgeFront } from './judge_front.js';
import { DATES, EVERYTHING, THEATRE, apply, blank, inSlot, orderWith, play, tables } from './mission_kit.js';
import { largeBases, terrain } from './theatre.js';

const [fr, en] = ['fr', 'en'].map((lang) => JSON.parse(readFileSync(`src/i18n/${lang}.json`, 'utf8')));
const PRINTS = 'tests/fixtures/engine/draws_without_a_line.json';
const DRAWS_OF_A_GENRE = 36;
/** Men may be taken this far beyond the line. */
const JUST_AHEAD_M = 2000;
/** The genres whose prints were taken: a draw that carries men is judged by `judge_transport.js`. */
const OF_THEN = ['strike', 'support', 'interdiction', 'airDefence'];

/** From anywhere, from a base, near a place, by a team, with all the extras or none. */
function orderNumber(genre, i) {
  const random = createRandom('print', `${genre}.${i}`);
  const period = pick(random, Object.keys(DATES)), town = pick(random, terrain.towns);
  const base = i % 3 === 1 && { airfieldId: pick(random, largeBases).id };
  const plane = { type: period === 'modern' ? 'F-16C_50' : 'F-4E-45MC', count: 2 };
  const flights = [random() < 0.5 ? { type: 'Mi-24P', count: 1 + i % 4, ...base } : { ...plane, ...base },
    ...(i % 6 === 0 ? [{ ...plane, crew: 'ai', role: 'cap' }] : [])];
  const all = random() < 0.6;
  return orderWith({ genre, period, date: DATES[period], seed: `print${i}`, side: i % 2 ? 'red' : 'blue', difficulty: LEVELS[i % 3],
    sessionMin: pick(random, [60, 90, 120, 180]), players: { flights, ...(i % 9 === 2 && { farp: true }) },
    objective: { ...(i % 3 === 2 && { near: { x: Math.round(town.x) + 3000, y: Math.round(town.y) } }) },
    extras: { fighters: all, patrols: all, friendly: all } });
}

/** One draw in six is made again over the mission of the first. */
function printOf(genre, i) {
  const order = orderNumber(genre, i), first = draw(order, { terrain, state: blank(), tables });
  const again = i % 6 === 5 && first.summary
    && draw({ ...order, seed: 'again' }, { terrain, state: apply(blank(), first.operations, terrain), tables });
  return createHash('sha256').update(JSON.stringify([first, again])).digest('hex').slice(0, 12);
}

test('on a map without a front line, every draw is the one that it was before there were any',
  { skip: Boolean(tables.theatres.theatres[THEATRE].front) && `${THEATRE} has a front line` }, () => {
    const prints = Object.fromEntries(OF_THEN.map((genre) => [
      genre, Array.from({ length: DRAWS_OF_A_GENRE }, (_, i) => printOf(genre, i))]));
    const taken = JSON.parse(readFileSync(PRINTS, 'utf8'));
    if (process.env.MG_TAKE_PRINTS) writeFileSync(PRINTS, `${JSON.stringify({ ...taken, [THEATRE]: prints }, null, 1)}\n`);
    assert.deepEqual(prints, process.env.MG_TAKE_PRINTS ? prints : taken[THEATRE]);
  });

test(`the ${DRAWS_OF_A_GENRE} orders of each genre get an answer on any map: a mission, or a sentence that says why there is none`, () => {
  const isWritten = (words, code) => Object.keys(words).some((key) => key === `draw.${code}` || key.startsWith(`draw.${code}.`));
  const isSaid = ({ role, code }) => Boolean(role) && REFUSALS.includes(code) && [fr, en].every((words) => isWritten(words, code));
  let pads = 0;
  for (const genre of Object.keys(GENRES)) for (let i = 0; i < DRAWS_OF_A_GENRE; i++) {
    const { summary, refused } = draw(orderNumber(genre, i), { terrain, state: blank(), tables });
    assert.ok(summary || refused.length, `${genre} ${i} says nothing`);
    assert.deepEqual(refused.filter((one) => !isSaid(one)), [], `${genre} ${i}`);
    pads += refused.filter(({ role, code }) => role === 'farp' && code === 'NO_PLACE').length;
  }
  // Germany has three orders whose pad finds no place while the session is too short: nothing but this map showed them
  if (THEATRE === 'GermanyCW') assert.ok(pads > 0, 'no order asks for a pad that finds no place');
});

const ofSyria = { skip: THEATRE !== 'Syria' && 'the prints are those of Syria' };

test('the length of the runways only changed the draws that had one too short for a plane', ofSyria, () => {
  const { Syria, changedByRunways } = JSON.parse(readFileSync(PRINTS, 'utf8')), changed = Object.entries(changedByRunways);
  assert.equal(changed.length, 12);
  for (const [draws, { was, airfield }] of changed) {
    const [genre, i] = draws.split(' '), lengthM = longestRunwayM(terrain.airfields.find(({ name }) => name === airfield));
    assert.notEqual(Syria[genre][i], was, draws);
    assert.ok(lengthM > 0 && lengthM < tables.threatWeights.runwayM.usual, `${draws}: ${airfield}, ${lengthM} m`);
  }
});

test('radars that stay behind and units off the railways changed four draws', ofSyria, () => {
  const { Syria, changedByRadars, changedByRails } = JSON.parse(readFileSync(PRINTS, 'utf8'));
  const [radars, rails] = [changedByRadars, changedByRails].map(Object.entries);
  assert.deepEqual([radars.length, rails.length], [2, 2]);
  [...radars, ...rails].forEach(([draws, was]) => {
    const [genre, i] = draws.split(' ');
    assert.notEqual(Syria[genre][i], was, draws);
  });
});

/** The way in may still turn by 50 degrees once the radar is placed, 55 at most from the axis that it had then. */
const LEAST_BEHIND_DEG = 180 - 55 - 50;

test('the radar that gives the warning is behind the objective, as it is seen from the way in', ofSyria, () => {
  // the first two strikes that have one: the two draws that it had changed have none any more, on the roads of the game
  const drawn = Array.from({ length: DRAWS_OF_A_GENRE }, (_, i) => draw(orderNumber('strike', i), { terrain, state: blank(), tables }));
  const two = drawn.filter(({ summary }) => summary && 'earlyWarning' in summary.slots).slice(0, 2);
  assert.equal(two.length, 2);
  for (const { operations, summary: { objective, arrivalDeg } } of two) {
    const [radar] = inSlot(apply(blank(), operations, terrain), 'earlyWarning');
    const offDeg = angleBetween(headingTo(objective, radar), arrivalDeg);
    assert.ok(offDeg >= LEAST_BEHIND_DEG, `${radar.name}: ${Math.round(offDeg)} degrees from the way in`);
  }
});

test('the racetracks that lean only changed the draws where a flight keeps the sky', ofSyria, () => {
  const { Syria, changedByTracks } = JSON.parse(readFileSync(PRINTS, 'utf8')), changed = Object.entries(changedByTracks);
  assert.equal(changed.length, 24);
  for (const [draws, was] of changed) {
    const [genre, i] = draws.split(' '), { flights } = orderNumber(genre, Number(i)).players;
    assert.notEqual(Syria[genre][i], was, draws);
    assert.ok(flights.some(({ role }) => role === 'cap'), draws);
  }
});

const drawnAgain = (draws) => {
  const [genre, i] = draws.split(' ');
  return draw(orderNumber(genre, Number(i)), { terrain, state: blank(), tables });
};

test('every close support changed: its two forces wait for the players, and ours go no more to weapons that reach further', ofSyria, () => {
  const { Syria, changedByWaiting } = JSON.parse(readFileSync(PRINTS, 'utf8')), changed = Object.entries(changedByWaiting);
  assert.equal(changed.length, DRAWS_OF_A_GENRE);
  assert.ok(changed.some(([, { why }]) => why === 'outranged'));
  for (const [draws, { was, why }] of changed) {
    const [genre, i] = draws.split(' '), { operations, summary: { contact } } = drawnAgain(draws);
    assert.notEqual(Syria[genre][i], was, draws);
    // tanks that are in range of each other as they wake fire at once, and wake as the players arrive
    if (contact.waits.isInRange) assert.ok(contact.waits.drivesS < 60 && contact.waits.distanceM >= 2000, draws);
    else assert.ok(contact.waits.drivesS >= 150 && contact.waits.distanceM >= 4000, draws);
    if (why !== 'outranged') continue;
    const all = groups(apply(blank(), operations, terrain));
    const [foe, ours] = ['OBJ-01', 'FRD-01'].map((name) => all.find((g) => g.name === name));
    assert.ok(contact.stance === 'holds' && reachM(foe.units, tables) > shortestOnTheMoveM(ours.units, tables), draws);
  }
});

test('the other genres only changed by their hours: the engines of a strike, the roads of Syria, a large airfield', ofSyria, () => {
  const { Syria, changedByHours } = JSON.parse(readFileSync(PRINTS, 'utf8'));
  for (const [draws, { was, why }] of Object.entries(changedByHours)) {
    const [genre, i] = draws.split(' '), { summary } = drawnAgain(draws);
    assert.notEqual(Syria[genre][i], was, draws);
    const isOnLargeField = () => terrain.airfields.find(({ id }) => id === summary.base.airfieldId).runways
      .some(({ lengthM }) => lengthM >= LARGE_FIELD_M);
    const isTrue = { engines: () => genre === 'strike' && summary.startUpMin >= 10,
      road: () => genre === 'interdiction' && Boolean(summary.end), largeField: isOnLargeField }[why];
    assert.ok(isTrue(), `${draws}: ${why}`);
  }
  const defences = Object.keys(changedByHours).filter((draws) => draws.startsWith('airDefence'));
  assert.ok(defences.length < 10, 'most air defences are as they were');
});

const { front, bullseyes } = tables.theatres.theatres[THEATRE];
const without = { skip: !front && `${THEATRE} has no front line` };
const depth = front && depthOf({ front, bullseyes });
const codesOf = ({ refused }) => refused.map(({ code }) => code);
const OTHER = { blue: 'red', red: 'blue' };

test('the engine and the judge read the same line, and it parts what the names of the airfields say', without, () => {
  const line = lineOf({ front, bullseyes }, terrain);
  const random = createRandom('line'), { minX, maxX, minY, maxY } = terrain.bounds;
  for (let i = 0; i < 2000; i++) {
    const p = { x: minX + random() * (maxX - minX), y: minY + random() * (maxY - minY) };
    assert.ok(Math.abs(line.depthM(p, 'red') - depth(p, 'red')) < 0.01 && line.depthM(p, 'red') === -line.depthM(p, 'blue'));
  }
  // the map has two western helipads near Berlin
  const isOnTheOther = (a) => depth(a, /FRG/.test(a.name) ? 'blue' : 'red') < 0;
  const wrong = terrain.airfields.filter(({ name }) => /\b(FRG|GDR)\b/.test(name)).filter(isOnTheOther);
  assert.deepEqual(wrong.map(({ name }) => name), ['H FRG 14', 'H FRG 15']);
});

test('of any genre, for each side and in both periods, everybody is on his side of the line', without, () => {
  for (const genre of Object.keys(GENRES)) for (const side of ['blue', 'red']) for (const period of Object.keys(DATES)) {
    for (let i = 0; i < 4; i++) {
      const isLift = genre === 'transport', other = isLift ? 'Mi-8MT' : { coldWar: 'F-4E-45MC', modern: 'F-16C_50' }[period];
      const type = i % 2 ? 'Mi-24P' : other;
      const order = orderWith({ genre, side, period, date: DATES[period], seed: `line${i}`, sessionMin: 90, extras: EVERYTHING,
        players: { flights: [{ type, count: 2 }] } });
      const { result } = play(order, terrain); // `judge_front.js` has a look at each
      const said = codesOf(result);
      assert.ok(result.summary && !said.some((code) => /_ON_OUR_SIDE|ACROSS_THE_LINE|TOO_FAR/.test(code)), said.join());
      // men are taken to our side, or just in front
      const beyondM = depth(result.summary.objective, OTHER[side]);
      assert.ok((isLift ? beyondM < JUST_AHEAD_M : beyondM > 0) && depth(result.summary.base, side) > 0);
    }
  }
});

test('what the user wants goes before the line, and the page says so', without, () => {
  const side = 'blue', isDeep = (a) => depth(a, 'blue') > 60000;
  const home = largeBases.find(isDeep), away = largeBases.find((a) => depth(a, 'red') > 60000);
  for (const genre of Object.keys(GENRES)) {
    // an attack at home, or men who are taken to the other side
    const isLift = genre === 'transport', [whose, code] = isLift ? ['red', 'DROP_ACROSS_THE_LINE'] : ['blue', 'OBJECTIVE_ON_OUR_SIDE'];
    const [leastM, mostM] = isLift ? [15000, 30000] : [60000, Infinity];
    const near = terrain.towns.find((town) => depth(town, whose) > leastM && depth(town, whose) < mostM);
    const asked = play(orderWith({ genre, side, seed: 'near', objective: { near: { x: near.x, y: near.y } } }), terrain).result;
    assert.ok(codesOf(asked).includes(code) && depth(asked.summary.objective, whose) > 0, genre);
    const flights = [{ type: 'Mi-24P', count: 2, airfieldId: away.id }];
    const across = play(orderWith({ genre, side, seed: 'base', players: { flights } }), terrain).result;
    assert.ok(codesOf(across).includes('BASE_ACROSS_THE_LINE'), genre);
    assert.equal(across.summary.base.airfieldId, away.id);
  }
  const given = apply(blank(), [{ op: 'set_airbase', input: { airbaseId: home.id, side: 'red' } }], terrain);
  const { result, after } = play(orderWith({ side, seed: 'given' }), terrain, given);
  assert.equal(airbaseSides(after)[home.id], 'red');
  assert.deepEqual(result.refused.find(({ code }) => code === 'AIRFIELDS_ACROSS_THE_LINE').params, { names: home.name });
});

test('troops to help far behind the line are there because somebody asked for it, and the page says how far', without, () => {
  for (const side of ['blue', 'red']) {
    const isThere = (town) => depth(town, OTHER[side]) > 25000 && depth(town, OTHER[side]) < 45000;
    const { x, y } = terrain.towns.find(isThere), objective = { near: { x, y } };
    const order = orderWith({ genre: 'support', side, seed: 'deep', objective });
    const { result, after } = play(order, terrain), friends = inSlot(after, 'friends');
    const said = result.refused.find(({ code }) => code === 'FRIENDS_ACROSS_THE_LINE');
    const deepest = (g) => Math.max(...[g, ...g.route].map((p) => depth(p, OTHER[side])));
    assert.ok(friends.some((g) => Math.abs(deepest(g) - said.params.distanceM) < 1000), JSON.stringify(said));
    const silent = { ...result, refused: result.refused.filter((r) => r !== said) };
    const wrong = judgeFront({ before: blank(), after }, order, silent, { terrain, tables });
    assert.ok(wrong.length && wrong.every((line) => line.startsWith('F4')), wrong.join());
  }
});

test('in an hour, helicopters of a team reach the line from a base that the draw chooses, and not always from the same', without, () => {
  const jets = { type: 'F-4E-45MC', count: 2, crew: 'ai', role: 'sead' };
  for (const side of ['blue', 'red']) {
    const bases = new Set();
    for (const genre of Object.keys(GENRES)) for (let i = 0; i < 5; i++) {
      const flights = [{ type: 'Mi-24P', count: 4 }, ...(i % 2 ? [{ type: 'UH-1H', count: 2 }] : []), jets];
      const { result } = play(orderWith({ genre, side, seed: `hour${i}`, sessionMin: 60, players: { flights } }), terrain);
      assert.ok(result.summary && !codesOf(result).some((code) => /TOO_FAR|TOO_SHORT|NO_STAND/.test(code)), `${genre} ${side} ${i}`);
      bases.add(result.summary.base.name);
    }
    assert.ok(bases.size > 1, [...bases].join());
  }
});

test('the judge sees who is on the wrong side of the line', without, () => {
  const order = orderWith({ seed: 'judge' }), { result, after } = play(order, terrain);
  const far = largeBases.find((a) => depth(a, 'blue') > 100000 && a.id !== result.summary.base.airfieldId);
  const taken = apply(after, [{ op: 'set_airbase', input: { airbaseId: far.id, side: 'red' } }], terrain);
  const rulesOf = (state, said) => judgeFront({ before: blank(), after: state }, order, said, { terrain, tables })
    .map((line) => line.slice(0, 2));
  assert.deepEqual(rulesOf(taken, result), ['F5']);
  const { x, y } = far, moved = { ...result, summary: { ...result.summary, objective: { x, y } } };
  assert.deepEqual(rulesOf(after, moved), ['F1', 'F1']);
});
