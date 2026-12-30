/** A flight that is told elsewhere than it is says nothing of where it is: not by its hours, nor by its speeds, nor by its length. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { teamOf } from '../../../src/core/team.js';
import { clock, groups } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { exportPackage } from '../../../src/export/packages.js';
import { pictureOf } from '../../../src/export/picture.js';
import { memberTold, withToldHours } from '../../../src/export/told_way.js';
import { createRandom } from '../../../src/engine/random.js';
import { orderWith, play } from '../engine/mission_kit.js';
import { terrain } from '../engine/theatre.js';
import { GOAL, HOME, Mission } from './missions.js';

const DRAWS = 40 * Number(process.env.MG_DRAWS || 1);
const GENRES = ['strike', 'support', 'interdiction', 'airDefence'];
const ai = (type, role) => ({ type, count: 2, crew: 'ai', role });
const CREWS = [[{ type: 'Mi-24P', count: 2 }], [{ type: 'F-16C_50', count: 2 }, ai('F-16C_50', 'escort')],
  [{ type: 'Mi-24P', count: 4 }, ai('Mirage-F1CE', 'cap'), ai('F-4E-45MC', 'strike')],
  [{ type: 'F-4E-45MC', count: 2 }, { type: 'Mi-24P', count: 2 }, ai('F-16C_50', 'sead')]];
const missions = Array.from({ length: DRAWS }, (_, i) => orderWith({ seed: `told${i}`, genre: GENRES[i % 4], period: 'modern',
  sessionMin: [60, 90, 120][i % 3], players: { flights: CREWS[Math.floor(i / 4) % 4] } }))
  .map((order) => ({ order, ...play(order, terrain) })).filter(({ result }) => result.summary);

const away = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lengthOf = (points) => points.slice(1).reduce((sum, p, i) => sum + away(points[i], p), 0);
const secondsOf = (time) => time.split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
const kmIn = (text) => Number(/([\d\s\u00a0\u202f]+)[\s\u00a0\u202f]km\.?$/.exec(text)[1].replace(/\D/g, ''));

/** What the files say of each flight that has an hour over its target, with the flight as the mission has it. */
function toldOf({ after, order }, intel) {
  const options = { intel, side: order.side, terrain, lang: 'fr' }, { file } = exportPackage(after, options),
    lines = writeBriefing(after, options).sections.flatMap((section) => section.lines), all = groups(after);
  return file.flights.flatMap(({ groupName, route: { points, times = {} } }) => {
    const group = all.find(({ name }) => name === groupName), at = Object.entries(times).find(([, { label }]) => label === 'TGT');
    const back = lines.find(({ key }) => key.endsWith(`execution.${group.id}.back`));
    return at ? [{ group, points: Object.values(points), times, key: at[0] - 1, atS: secondsOf(at[1].t),
      row: file.team?.flights.find((row) => row.groupName === groupName), km: back && kmIn(back.text) }] : [];
  });
}

test('nothing depends on where the point is, but for the minute of its hour', () => {
  const random = createRandom('told', 'way'), between = (a, b) => a + random() * (b - a);
  for (let i = 0; i < 300; i++) {
    const speedKmh = between(150, 700), startS = 60 * Math.floor(between(0, 1400)), minute = 60 * Math.floor(between(60, 100));
    const place = () => ({ x: between(-60000, 60000), y: between(-60000, 60000) });
    const [base, first, before, after, told] = Array.from({ length: 5 }, place);
    const saidWith = (site) => {
      const way = [base, first, before, site, after, base].map((p) => ({ ...p, speedKmh, isTimed: false, isPaced: true }));
      const flownS = (a, b) => Math.round(lengthOf(way.slice(a, b + 1)) / (speedKmh / 3.6)), overS = minute + between(-29, 29);
      const route = way.map((p, k) => ({ ...p, etaS: k === 0 ? 0 : k < 3 ? overS - flownS(k, 3) : overS + flownS(3, k) }));
      const where = route.map((p, k) => (k === 3 ? { ...p, x: told.x, y: told.y } : p));
      const said = withToldHours(route, where, { startS, at: 3 }), takeOffS = Math.round(overS - flownS(0, 3));
      const member = { startS: takeOffS - 600, takeOffS, onStationS: overS, atS: overS, untilS: route[4].etaS, key: 3 };
      return { said, member: memberTold(member, { route, told: said, startS }) };
    };
    const near = () => ({ x: told.x + between(-3000, 3000), y: told.y + between(-3000, 3000) });
    const one = saidWith(near());
    if (one.said[1].etaS > 0 && one.member.startS > 0) assert.deepEqual(saidWith(near()), one, `${i}`);
  }
});

test('the hours and the length are those of the route that is told, in every file', () => {
  let seen = 0;
  for (const intel of ['known', 'none']) for (const mission of missions) {
    for (const { group, points, times, key, atS, row, km } of toldOf(mission, intel)) {
      if (points.every((p) => group.route.some((q) => away(p, q) < 1))) continue;
      seen++;
      const said = `${mission.order.seed} ${intel} ${group.name}`;
      const flownS = (a, b) => points.slice(a + 1, b + 1).reduce((sum, p, i) => sum + away(points[a + i], p) / p.speed, 0);
      assert.equal(atS % 60, 0, said);
      assert.equal(km, Math.round(lengthOf(points) / 1000), said);
      for (const [n, { t }] of Object.entries(times).filter(([one]) => one - 1 < key))
        assert.ok(Math.abs(atS - secondsOf(t) - flownS(n - 1, key)) <= 2, `${said}: ${t}`);
      if (!row?.overObjective) continue;
      assert.equal(secondsOf(row.overObjective), atS, said);
      assert.ok(Math.abs(atS - secondsOf(row.takeOff) - flownS(0, key)) <= 2, `${said}: ${row.takeOff}`);
      assert.ok(Math.abs(secondsOf(row.until) - atS - flownS(key, key + 1)) <= 2, `${said}: until ${row.until}`);
    }
  }
  assert.ok(seen > DRAWS, `${seen}`);
});

test('whoever bets on one place with all that the files say is no closer than with the circle alone', () => {
  let [bets, close] = [0, 0];
  for (const mission of missions) {
    const rules = [];
    let centre = null, truth = null;
    for (const { group, points, times, key, atS, row, km } of toldOf(mission, 'none')) {
      const site = group.route.find(({ name }) => name === 'OBJ'), [from, target, next] = [points[key - 1], points[key], points[key + 1]];
      if (!site || !next) continue;
      [centre, truth] = [target, site];
      const hours = Object.entries(times).filter(([n]) => n - 1 < key).map(([n, { t }]) => [n - 1, t]);
      if (row?.takeOff) hours.push([0, row.takeOff]);
      for (const [i, t] of hours) {
        const before = points.slice(i + 1, key).reduce((sum, p, k) => sum + away(points[i + k], p) / p.speed, 0);
        const last = (atS - secondsOf(t) - before) * target.speed;
        rules.push((p) => ((away(from, p) - last) / 80) ** 2);
      }
      const rest = lengthOf(points) - away(from, target) - away(target, next);
      rules.push((p) => ((away(from, p) + away(p, next) + rest - km * 1000) / 400) ** 2);
    }
    if (!rules.length) continue;
    let best = null;
    for (let x = -4000; x <= 4000; x += 200) for (let y = -4000; y <= 4000; y += 200) {
      const place = { x: centre.x + x, y: centre.y + y }, cost = rules.reduce((sum, rule) => sum + rule(place), 0);
      if (!best || cost < best.cost) best = { cost, place };
    }
    bets++;
    if (away(best.place, truth) < 1000) close++;
  }
  // the circle alone gives about one in ten; with the true length or the true hours, it was more than eight
  assert.ok(bets > DRAWS / 2 && close <= bets / 5, `${close} of ${bets}`);
});

test('a flight whose points are all told where they are keeps its hours to the second', () => {
  let seen = 0;
  for (const { after, order } of missions) {
    const { startS } = clock(after), team = teamOf(after, groups(after));
    if (!team) continue;
    const { file: { team: { flights } } } = exportPackage(after, { intel: 'exact', side: order.side, terrain });
    const { picture } = pictureOf(after, { intel: 'none', side: order.side, terrain });
    for (const { group, role, startS: enginesS, takeOffS, onStationS, untilS } of team.members) {
      const row = flights.find(({ groupName }) => groupName === group.name);
      assert.deepEqual([row.startUp, row.takeOff, row.onStation, row.until].map(secondsOf), [enginesS, takeOffS, onStationS, untilS]
        .map((s) => (startS + s) % 86400));
      if (role !== 'cap') continue;
      const told = picture.team.members.find(({ id }) => id === group.id);
      assert.deepEqual([told.startS, told.takeOffS, told.onStationS, told.untilS], [enginesS, takeOffS, onStationS, untilS]);
      seen++;
    }
  }
  assert.ok(seen > 2, `${seen}`);
});

test('an escort goes by the route that is told of those that it goes with', () => {
  let seen = 0;
  for (const { after, order } of missions) {
    const { startS } = clock(after), member = teamOf(after, groups(after))?.members.find(({ role }) => role === 'escort');
    if (!member) continue;
    const { file, warnings } = exportPackage(after, { intel: 'none', side: order.side, terrain });
    const [{ route: { points, times } }] = file.flights;
    const row = file.team.flights.find(({ role }) => role === 'escort'), [, , ...way] = Object.values(points), first = points[2];
    const key = Object.values(times).length && Object.entries(times).find(([, { label }]) => label === 'TGT');
    const theirsS = secondsOf(key[1].t)
      - way.slice(0, key[0] - 2).reduce((sum, p, i) => sum + away(i ? way[i - 1] : first, p) / p.speed, 0);
    assert.ok(Math.abs(secondsOf(row.onStation) - theirsS) <= 45, `${order.seed}: ${row.onStation} for ${theirsS - startS}`);
    assert.ok(warnings.some(({ code, params }) => code === 'HOURS_CHANGED' && params.flights.includes(member.group.name)));
    seen++;
  }
  assert.ok(seen > 2, `${seen}`);
});

const alone = (route) => {
  const m = new Mission();
  m.objective({ group: m.building('red', GOAL, 'Tank') });
  m.flight('blue', 'HIND 1', 'Mi-24P', 1, route, { base: 38 });
  return m;
};
const timesOf = (m, intel) => exportPackage(m.state, { intel }).file.flights[0].route;

test('alone, a flight is over its target at the hour of the closest point, and not of the first that is near', () => {
  const beside = { x: GOAL.x - 900, y: GOAL.y, etaS: 1482 };
  const route = [{ ...HOME, etaS: 0 }, { x: GOAL.x - 20000, y: GOAL.y, etaS: 1100 }, beside,
    { ...GOAL, etaS: 1500 }, { ...HOME, etaS: 2600 }];
  for (const intel of ['known', 'none', 'exact']) {
    const { times } = timesOf(alone(route), intel), over = Object.values(times).filter(({ label }) => label === 'TGT');
    assert.deepEqual(over.map(({ t }) => t), ['05:55:00'], intel);
  }
});

test('a route that goes over no target keeps one hour, and counts the others from it', () => {
  const battery = { x: 60000.5, y: 100000.5 };
  const m = alone([{ ...HOME, etaS: 0 }, { ...battery, etaS: 1500, isHeld: true }, { ...HOME, etaS: 2407 }]);
  m.vehicles('red', battery, ['SA-18 Igla manpad'], { late: true });
  const { points, times } = timesOf(m, 'known'), { picture } = pictureOf(m.state, {}), [{ route }] = picture.flights;
  assert.ok(away(points[2], battery) > 250);
  assert.deepEqual(Object.values(times).map(({ t }) => t), ['05:55:00']);
  assert.ok(Math.abs((route[2].etaS - route[1].etaS - away(route[1], route[2]) / (route[2].speedKmh / 3.6)) % 60) < 1);
});
