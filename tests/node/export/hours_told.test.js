/** One flight has one hour over the objective: who does what, the timings, the route of Mission Plan and the packages say the same. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { withMeta } from '../../../src/core/state.js';
import { teamOf } from '../../../src/core/team.js';
import { clock, groups } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { exportPackages } from '../../../src/export/packages.js';
import { exportWork } from '../../../src/export/work.js';
import { draw } from '../../../src/engine/draw.js';
import { apply, inSlot, orderWith, play, tables } from '../engine/mission_kit.js';
import { terrain as syria } from '../engine/theatre.js';

const DRAWS = Number(process.env.MG_DRAWS || 1);
const GENRES = ['strike', 'support', 'interdiction', 'airDefence'];
const byAi = (type, role) => ({ type, count: 2, crew: 'ai', role });
const HINDS = { type: 'Mi-24P', count: 4 };
const FOUR = [HINDS, byAi('Mirage-F1CE', 'cap'), byAi('F-4E-45MC', 'strike'), byAi('F-16C_50', 'sead')];
const with4 = ({ flights = FOUR, ...changes }) => orderWith({ period: 'modern', sessionMin: 90, ...changes, players: { flights } });

/** The flight in the first slot after a gesture of the user and another draw, or null when the screen refuses the gesture. */
function drawnAgain(order, gesture, isDrawn = true) {
  const { after } = play(order, syria),
    first = isDrawn ? after : withMeta(after, { generator: undefined }),
    [{ id }] = inSlot(first, 'flight1'),
    store = createStore(first, { terrain: syria, tables }),
    objective = first.meta.objective.group;
  if (!store.run('apply_batch', { label: 'user', operations: gesture(groups(first).find((g) => g.id === id)) }, 'user').ok) return null;
  const flights = [{ groupId: id }, ...order.players.flights.slice(1)];
  const next = { ...order, seed: `${order.seed}b`, players: { flights }, ...(objective && { objective: { groupId: objective } }) };
  const { operations } = draw(next, { terrain: syria, state: store.state, tables, tries: {} }); // the engine has its own judges
  return { state: apply(store.state, operations, syria), id };
}

const hourOf = (text, words) => {
  const [, hours, minutes = '0'] = new RegExp(`${words} (\\d+)\\s?h(?:\\s?(\\d+))?`).exec(text.replace(/[\u00a0\u202f]/g, ' ')) ?? [];
  return hours === undefined ? null : Number(hours) * 60 + Number(minutes);
};
const minutesOf = (clockTime) => clockTime.split(':').reduce((sum, n, i) => sum + Number(n) * [60, 1, 1 / 60][i], 0);
const routesOf = (work) => Object.values(work.file.keys).flatMap((text) => found(JSON.parse(text)));
const found = (value) => (value === null || typeof value !== 'object' ? []
  : [...(Array.isArray(value.points) && value.points.some((p) => p?.tLock) ? [value] : []), ...Object.values(value).flatMap(found)]);

/** Every hour over the objective that goes out for this flight, in minutes of the day. */
function hoursOver(state, id) {
  const options = { lang: 'fr', side: 'blue', terrain: syria, createdAt: '2026-01-01T00:00:00Z' },
    { name } = groups(state).find((g) => g.id === id),
    { sections } = writeBriefing(state, options);
  const lineOf = (section) => sections.find((s) => s.id === section).lines.find(({ key }) => key.endsWith(`.${id}`))?.text ?? '';
  const target = routesOf(exportWork(state, options)).find((route) => route.name === name).points.find((p) => p.tl === 'TGT');
  const [{ file: { team: table } }] = exportPackages(state, options).files;
  return {
    team: hourOf(lineOf('team'), 'sur l’objectif à'),
    timings: hourOf(lineOf('timings'), 'objectif à'),
    work: target && minutesOf(target.t),
    table: minutesOf(table.flights.find((flight) => flight.groupName === name).overObjective),
  };
}

test('a point set down close to the objective takes nothing from the hour of the flight over it', () => {
  let told = 0;
  for (let i = 0; i < 8; i++) {
    const { after } = play(with4({ seed: `N${i}`, genre: GENRES[i % 4] }), syria), [{ id }] = inSlot(after, 'flight1');
    const member = () => teamOf(store.state, groups(store.state)).members.find(({ group }) => group.id === id);
    const store = createStore(after, { terrain: syria, tables }), { key, group: { route } } = member();
    const [from, over] = [route[key - 1], route[key]];
    const share = 700 / Math.hypot(over.x - from.x, over.y - from.y);
    const pos = { x: over.x + (from.x - over.x) * share, y: over.y + (from.y - over.y) * share };
    // it waits for its hour at the point before: some minutes lie between the two
    const operations = [{ op: 'add_waypoint', input: { groupId: id, afterIndex: key - 1, point: { pos } } },
      { op: 'set_waypoint', input: { groupId: id, index: key, etaS: Math.round(over.etaS - 200) } },
      { op: 'set_waypoint', input: { groupId: id, index: key + 1, etaS: Math.round(over.etaS) } }];
    if (!operations.every(({ op, input }) => store.run(op, input, 'user').ok) || member().isOld) continue;
    const said = hoursOver(store.state, id), hour = (clock(store.state).startS + member().atS) / 60;
    for (const [who, minutes] of Object.entries(said)) assert.ok(Math.abs(minutes - hour) <= 0.51, `N${i}, ${who}: ${minutes} for ${hour}`);
    told++;
  }
  assert.ok(told >= 5, `${told}`);
});

test('the point that has the hour is the objective wherever it is moved, and not the one that is the closest', () => {
  let told = 0;
  for (let i = 0; i < 8; i++) {
    const { after } = play(with4({ seed: `F${i}`, genre: GENRES[i % 4] }), syria), [{ id }] = inSlot(after, 'flight1');
    const member = () => teamOf(store.state, groups(store.state)).members.find(({ group }) => group.id === id);
    const store = createStore(after, { terrain: syria, tables }), { key, group: { route: { [key]: over } } } = member();
    const beside = [600, -600].map((dx) => ({ op: 'add_waypoint', input: { groupId: id, afterIndex: key - 1,
      point: { pos: { x: over.x + dx, y: over.y + 300 } } } }));
    const away = { op: 'move_waypoint', input: { groupId: id, index: key + 2, to: { x: over.x, y: over.y + 14000 } } };
    if (![...beside, away].every(({ op, input }) => store.run(op, input, 'user').ok) || member().isOld) continue;
    assert.equal(member().key, key + 2);
    const said = hoursOver(store.state, id), hour = (clock(store.state).startS + member().atS) / 60;
    for (const [who, minutes] of Object.entries(said)) assert.ok(Math.abs(minutes - hour) <= 0.51, `F${i}, ${who}: ${minutes} for ${hour}`);
    told++;
  }
  assert.ok(told >= 5, `${told}`);
});

const WITH_LATE = 'a route that somebody made his own before any draw';
const GESTURES = {
  [WITH_LATE]: () => [90, ({ id }) => [{ op: 'delete_waypoint', input: { groupId: id, index: 1 } }], false],
  'a route that somebody made his own': () => [90, ({ id }) => [{ op: 'delete_waypoint', input: { groupId: id, index: 1 } }]],
  'an hour of his own': (i) => [60, ({ id, route: [{ type }] }) => (
    [{ op: 'set_start', input: { groupId: id, start: type, startS: [600, 900, 1200, 1500][i % 4] } }])],
};

for (const [name, gestureOf] of Object.entries(GESTURES)) {
  test(`${name}: its flight has one hour over the objective, whoever tells it`, () => {
    let told = 0,
      late = 0; // those whose route leaves out what they wait on the ground
    for (let i = 0; i < 12 * DRAWS; i++) {
      const [sessionMin, gesture, isDrawn] = gestureOf(i),
        again = drawnAgain(with4({ seed: `O${i}`, genre: GENRES[(i + Math.floor(i / 4)) % 4], sessionMin }), gesture, isDrawn);
      const member = again && teamOf(again.state, groups(again.state))?.members.find(({ group }) => group.id === again.id);
      const noted = again?.state.meta.generator.summary.package.flights.find(({ slot }) => slot === 'flight1');
      if (!noted || !member || member.atS === null) continue;
      assert.equal(member.isOld, false, `draw ${i}: nobody touched it since`);
      const over = (clock(again.state).startS + member.atS) / 60,
        said = hoursOver(again.state, again.id);
      if (said.timings === null) continue; // its route goes by, near enough for the draw and not for the briefing
      told += 1;
      if (noted.lateS) late += 1;
      for (const [where, hour] of Object.entries(said)) assert.ok(Math.abs(hour - over) <= 1, `draw ${i}, ${where}: ${hour}, not ${over}`);
      assert.equal(said.team, said.timings);
    }
    assert.ok(told > 2 && (late > 2 || name !== WITH_LATE), `${told} told, ${late} late`);
  });
}

test('a point that is moved, without another draw: whoever tells the hour of its flight tells the same, late or not', () => {
  const { after } = play(with4({ seed: 'O1' }), syria), noted = teamOf(after, groups(after)).members;
  // three kilometres would lie across the way of this mission, that would be as long as before
  for (const km of [6, 40]) {
    const store = createStore(after, { terrain: syria, tables }), [{ id, route }] = inSlot(after, 'flight1'), { x, y } = route[1];
    const input = { groupId: id, index: 1, to: { x: x + km * 1000, y: y + km * 500 } };
    assert.ok(store.run('move_waypoint', input, 'user').ok);
    const member = teamOf(store.state, groups(store.state)).members.find(({ group }) => group.id === id),
      was = noted.find(({ group }) => group.id === id);
    assert.equal(member.gapS > 60, km === 40);
    assert.ok(member.takeOffS !== was.takeOffS);
    const over = (clock(store.state).startS + member.atS) / 60;
    for (const [where, hour] of Object.entries(hoursOver(store.state, id)))
      assert.ok(Math.abs(hour - over) <= 1, `${km} km, ${where}: ${hour}, not ${over}`);
  }
});

test('a flight that waits on the ground reaches its first point in Mission Plan when the mission says', () => {
  const { after } = play(with4({ seed: 'O1', flights: [HINDS, { type: 'Mirage-F1CE', count: 2, role: 'cap' }] }), syria),
    [{ name, route }] = inSlot(after, 'flight2'),
    { points } = routesOf(exportWork(after, { terrain: syria, createdAt: '' })).find((r) => r.name === name);
  const [timed] = points.filter((p) => p.tLock),
    index = points.indexOf(timed);
  assert.ok(index > 0 && route[index].etaS > 600, `${index}`);
  assert.ok(Math.abs(minutesOf(timed.t) * 60 - clock(after).startS - route[index].etaS) <= 1);
});

test('hours that hold the engines are not said to leave them out, for a flight alone too', () => {
  const timings = (state) => writeBriefing(state, { lang: 'fr', side: 'blue', terrain: syria }).sections
    .find(({ id }) => id === 'timings').lines.find(({ key }) => key.endsWith('.engines'))?.text;
  const { after } = play(with4({ seed: 'O2', flights: [{ type: 'Mirage-F1CE', count: 2, role: 'cap' }] }), syria);
  assert.match(timings(after), /^Ces heures laissent au moins \d+\smin pour la mise en route\.$/);
  const [{ id, route }] = inSlot(after, 'flight1'),
    points = route.slice(1).map(({ x, y, altM, altRef, name }) => ({ pos: { x, y }, altM, altRef, name, speedKmh: 700 }));
  const input = { groupId: id, points };
  assert.match(timings(apply(after, [{ op: 'set_route', input }], syria)), /au moins \d+\smin/, 'it keeps its departure');
  const own = apply(after, [{ op: 'set_route', input: { ...input, touch: false } }], syria); // in another editor
  assert.equal(timings(own), 'Ces heures ne comptent pas la mise en route.');
});
