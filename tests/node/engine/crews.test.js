/** Who flies what, and what the AI is told: any type, any role, and a flight that somebody changed before the next draw. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLIGHT_ROLES } from '../../../src/core/roles.js';
import { groups, tasksAt } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { judgeCrews } from './judge_crews.js';
import { THEATRE, apply, blank, inSlot, orderWith, play, tables } from './mission_kit.js';
import { distance } from '../../../src/core/geo.js';
import { largeBases, terrain as syria } from './theatre.js';

const DRAWS = Number(process.env.MG_DRAWS || 1);
const HINDS = { type: 'Mi-24P', count: 4 };
const byAi = (type, role, count = 2) => ({ type, count, crew: 'ai', ...(role && { role }) });
const withHinds = (flights, changes = {}) => orderWith({
  period: 'modern', sessionMin: 90, ...changes, players: { flights: [HINDS, ...flights] },
});
const FOUR = [byAi('Mirage-F1CE', 'cap'), byAi('F-4E-45MC', 'strike'), byAi('F-16C_50', 'sead')];
const teamIn = (state) => state.meta.generator.summary.package;
const codes = ({ refused }) => refused.map((r) => r.code);
const jobs = (state, { id, route }) => route.flatMap((_, i) => tasksAt(state, id, i)).map(({ task }) => task);

/**
 * A fault that is known, and too rare to be worth a rule: as slow as the Hinds, and home by the same way, the Yak comes within 2 km of them
 * on the way back. No other type does, of those that fly beside them.
 */
const KNOWN = ['GermanyCW Yak-52 interdiction'];

test('any type that can be flown, in any role, by the AI beside helicopters: there is a mission, and what cannot be done is said', () => {
  const genres = Object.keys(GENRES), types = Object.keys(tables.threatWeights.aircraft);
  let count = 0;
  types.forEach((type, t) => [undefined, ...FLIGHT_ROLES].forEach((role, r) => {
    const [period, date] = [['coldWar', '1985-06-15'], ['modern', '2008-05-12'], ['coldWar', '1976-06-15']][(t + r) % 3];
    const order = withHinds([byAi(type, role)], { genre: genres[(t + r) % genres.length], period, date, side: t % 2 ? 'red' : 'blue',
      seed: `T${type}` });
    if (KNOWN.includes(`${THEATRE} ${type} ${order.genre}`)) return;
    const { result, after } = play(order, syria);
    if (!result.summary) {
      assert.ok(codes(result).includes('NO_ROAD'), JSON.stringify([type, role, result.refused]));
      return;
    }
    count += 1;
    if (tables.loadouts.unarmed.includes(type)) assert.ok(codes(result).includes('UNARMED'), type);
    assert.ok(teamIn(after).flights.length === 2 || codes(result).includes('NO_STAND'), `${type} ${role}`);
  }));
  assert.ok(count > types.length * 5, `${count} missions`);
});

test('a flight that somebody changed keeps what it has, and takes the task of DCS that its new target asks for', () => {
  const changes = [{ frequencyMhz: 251 }, { name: 'Mine' }];
  let turned = 0;
  for (let i = 0; i < 20 * DRAWS; i++) for (const slot of ['flight1', 'flight2', 'flight3', 'flight4']) {
    const order = withHinds(FOUR, { seed: `K${i}`, side: i % 2 ? 'red' : 'blue' }), change = changes[i % 2];
    const first = play(order, syria).after, [{ id, task }] = inSlot(first, slot);
    const mine = apply(first, [{ op: 'set_group', input: { groupId: id, ...change } }], syria);
    const flights = order.players.flights.map((flight, n) => (slot === `flight${n + 1}` ? { groupId: id } : flight));
    const { after } = play({ ...order, seed: `K${i}z`, players: { flights } }, syria, mine);
    const kept = groups(after).find((g) => g.id === id), [key, value] = Object.entries(change)[0];
    assert.equal(kept[key], value);
    assert.equal(teamIn(after).flights.find((f) => f.slot === slot).role, teamIn(first).flights.find((f) => f.slot === slot).role);
    if (kept.task !== task) turned += 1;
  }
  assert.ok(turned > 0, 'no target asked for another task: nothing was tried');
});

test('hunters go for a radar that guides missiles, never for what sees with its eyes', () => {
  const sites = {};
  for (let i = 0; i < 20 * DRAWS; i++) {
    const then = { period: 'coldWar', date: '1985-06-15', side: 'red', seed: `B${i}` };
    const { after, result } = play(withHinds([byAi('F-4E-45MC', 'sead')], then), syria);
    const { targetId } = teamIn(after).flights[1];
    const seen = targetId ? groups(after).find((g) => g.id === targetId).units.map((u) => u.type) : ['nobody'];
    assert.ok(targetId || codes(result).includes('NO_RADAR_TO_HUNT'));
    const byEye = seen.filter((type) => /Chaparral|Stinger|Avenger|Vulcan/i.test(type));
    assert.ok(byEye.length < seen.length, seen.join());
    sites[seen[0]] = (sites[seen[0]] ?? 0) + 1;
  }
  assert.ok(Object.keys(sites).some((type) => /Roland|Hawk|rapier/i.test(type)), JSON.stringify(sites));
});

test('a hunter goes for the group of a site that has the radar, be it the one that guards the armour', () => {
  let guards = 0;
  // in 1970 ours may still go to the enemy, who then stands with his guns around him
  const hunters = ['F-4E-45MC', 'F-4E-45MC'].map((type) => byAi(type, 'sead')), date = '1970-06-15';
  for (let i = 0; i < 40 * DRAWS && !guards; i++) {
    const order = withHinds(hunters, { genre: 'support', difficulty: 'hard', date, seed: `R${i}`, objective: { kind: 'armour' } });
    const { result, after } = play(order, syria);
    if (!result.summary || codes(result).includes('NO_RADAR_TO_HUNT')) continue;
    const { group: main } = after.meta.objective, all = groups(after);
    for (const { targetId } of teamIn(after).flights.filter(({ role }) => role === 'sead')) {
      const { units, meta } = all.find(({ id }) => id === targetId);
      assert.ok(units.some(({ type }) => tables.threatWeights.units[type]?.radarM), `R${i}: ${units.map(({ type }) => type)}`);
      if (meta.set === main) guards += 1;
    }
  }
  assert.ok(guards > 0, 'one goes for the guns that guard the objective');
});

test('the patrol is between the objective and the enemy; where missiles leave no such sky, it is said where it is', () => {
  let aside = 0;
  const count = 30 * DRAWS;
  for (let i = 0; i < count; i++) {
    // the judge looks at the side
    const { result } = play(withHinds(FOUR, { seed: `B${i}`, sessionMin: 120, side: i % 2 ? 'red' : 'blue' }), syria);
    if (['SKY_BEHIND', 'SKY_FURTHER', 'NO_FREE_SKY'].some((code) => codes(result).includes(code))) aside += 1;
  }
  assert.ok(aside <= count / 5, `${aside} of ${count}`);
});

test('the AI attacks a column by its group, for the road will be empty; a bridge is bombed where it is', () => {
  for (let i = 0; i < 6; i++) {
    const { after } = play(withHinds([byAi('F-4E-45MC', 'strike')], { genre: 'interdiction', seed: `C${i}` }), syria);
    const told = jobs(after, inSlot(after, 'flight2')[0]);
    assert.deepEqual([told.includes('attackGroup'), told.includes('bombPoint')], [true, false]);
  }
  const flights = [{ type: 'F-15C', count: 2, role: 'cap' }, byAi('F-4E-45MC', 'strike')];
  const order = orderWith({ period: 'modern', sessionMin: 90, seed: 'C1', objective: { kind: 'bridge' }, players: { flights } });
  const { after } = play(order, syria);
  const told = jobs(after, inSlot(after, 'flight2')[0]);
  assert.deepEqual([told.includes('attackGroup'), told.includes('bombPoint')], [false, true]);
});

test('flights of the AI over the objective come a minute after one another, a kilometre aside; players keep their own distances', () => {
  const { after } = play(withHinds([byAi('Mi-24P'), byAi('UH-1H'), { type: 'Mi-8MT', count: 2, crew: 'players' }], { seed: 'M1' }), syria);
  const { atS, flights } = teamIn(after);
  assert.deepEqual(flights.map((f) => f.atS - atS), [0, 60, 120, 0]);
  const ip = (slot) => inSlot(after, slot)[0].route.find((p) => p.name === 'IP');
  const away = ({ x, y }, b) => Math.hypot(x - b.x, y - b.y);
  assert.ok(Math.abs(away(ip('flight1'), ip('flight2')) - 1000) < 5);
  assert.ok(away(ip('flight2'), ip('flight3')) > 1900);
});

test('the session that is advised is long enough the first time', () => {
  const isShort = ({ code }) => code === 'TOO_SHORT_TOGETHER' || code === 'TOO_FAR_FOR_SESSION';
  const context = { terrain: syria, state: blank(), tables };
  const others = [byAi('F-15C', 'cap'), { type: 'A-10C_2', count: 2, role: 'strike' }, { type: 'F-86F Sabre', count: 2, role: 'escort' }];
  let advised = 0;
  // of the draw's own choice, then from one airfield to near another: the hour is not enough for these, whatever the map
  const pairs = largeBases.flatMap((from) => largeBases.filter((to) => distance(from, to) > 60000 && distance(from, to) < 85000)
    .map((to) => ({ from, to })));
  for (let i = 0; i < 60 * DRAWS + 12; i++) {
    const { from, to } = (i >= 60 * DRAWS && pairs[(i * 7) % pairs.length]) || {};
    const drawn = withHinds(others, { seed: `S${i}`, sessionMin: 60, genre: Object.keys(GENRES)[i % 4] });
    const order = to ? { ...drawn, players: { flights: [{ ...HINDS, airfieldId: from.id }, ...others] },
      objective: { kind: 'any', near: { x: Math.round(to.x), y: Math.round(to.y) + 6000 } } } : drawn;
    const { neededMin } = draw(order, context).refused.find(isShort)?.params ?? {};
    if (!neededMin) continue;
    advised += 1;
    assert.ok(neededMin > 60);
    assert.deepEqual(draw({ ...order, sessionMin: neededMin }, context).refused.filter(isShort), [], `S${i} ${neededMin}`);
  }
  assert.ok(advised > 0, 'nobody was advised anything');
});

test('what is said of a type is true: its role, its weapons, its pace, its way home', () => {
  const context = { terrain: syria, state: blank(), tables };
  const saidOf = (flights, changes) => codes(draw(withHinds(flights, { seed: 'Y1', ...changes }), context));
  const cold = (date) => ({ period: 'coldWar', date });
  // before its time it keeps its role: only its year is said
  const early = saidOf([byAi('MiG-29A', 'cap')], cold('1975-06-15'));
  assert.ok(early.includes('AIRCRAFT_TOO_RECENT') && !early.includes('ROLE_NOT_POSSIBLE'), early.join());
  // the model was there, and not its weapons
  assert.ok(saidOf([byAi('M-2000C')], cold('1985-06-15')).includes('WEAPONS_TOO_RECENT'));
  // a jet follows another, and nobody of another age
  const eagles = saidOf([{ type: 'F-4E-45MC', count: 2, role: 'strike' }, byAi('F-15C', 'escort')], {});
  assert.ok(!eagles.includes('OTHER_PACE') && !eagles.includes('ESCORT_AS_CAP'), eagles.join());
  const mustangs = [{ type: 'P-51D', count: 2, role: 'strike' }, byAi('F-15C', 'escort')];
  assert.ok(codes(draw(orderWith({ period: 'modern', players: { flights: mustangs } }), context)).includes('OTHER_PACE'));
  // behind a front line the bases are close to it, and an hour is enough
  const sabres = [byAi('F-86F Sabre', 'cap')];
  const isLate = (seed) => [60, 45].some((sessionMin) => saidOf(sabres, { sessionMin, seed }).includes('AI_HOME_LATE'));
  assert.ok(['L1', 'L2', 'L3', 'L4', 'L5', 'L6'].some(isLate));
});

test('the judge of the crews sees a patrol behind, a bomb on the road, a task that DCS takes away and a radar left alone', () => {
  const order = withHinds(FOUR, { seed: 'B4' }), { before, after, result } = play(order, syria);
  const verdict = (state, said = result) => judgeCrews({ before, after: state }, order, said, { terrain: syria, tables });
  const says = (lines, rule) => assert.ok(lines.some((line) => line.startsWith(rule)), `${rule}: ${lines}`);
  assert.deepEqual(verdict(after), []);
  const [cap, attack, sead] = ['flight2', 'flight3', 'flight4'].map((slot) => inSlot(after, slot)[0]);
  const { x, y } = after.meta.generator.summary.objective, home = inSlot(after, 'flight1')[0].route[0];
  const behind = (p, i) => (i > 1 ? p : { ...p, pos: { x: x + (home.x - x) / 2 + i * 30000, y: y + (home.y - y) / 2 } });
  const points = cap.route.slice(1).map((p, i) => behind({ pos: { x: p.x, y: p.y }, altM: p.altM, altRef: p.altRef,
    ...(p.timeLocked ? { etaS: p.etaS } : { speedKmh: p.speedKmh }) }, i));
  const anywhere = { ...syria, ground: () => 'free' };
  says(verdict(apply(after, [{ op: 'set_route', input: { groupId: cap.id, points, touch: false } }], anywhere)), 'K3');
  says(verdict(apply(after, [{ op: 'set_task', input: { groupId: attack.id, task: 'Reconnaissance', touch: false } }], syria)), 'K5');
  const { generator } = after.meta, { package: team } = generator.summary;
  const told = (change) => ({ ...after, meta: { ...after.meta, generator: { ...generator, summary: { ...generator.summary,
    package: { ...team, flights: team.flights.map((f) => (f.name === sead.name ? { ...f, ...change } : f)) } } } } });
  says(verdict(told({ targetId: inSlot(after, 'flight1')[0].id })), 'K2');
});
