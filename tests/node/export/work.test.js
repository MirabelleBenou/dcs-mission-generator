import assert from 'node:assert/strict';
import { test } from 'node:test';
import { metarOf } from '../../../src/export/briefing_weather.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { exportLayers } from '../../../src/export/layers.js';
import { exportPackage, exportPackages } from '../../../src/export/packages.js';
import { mgrsOf } from '../../../src/export/projection.js';
import { exportWork } from '../../../src/export/work.js';
import { createStore } from '../../../src/core/store.js';
import { withMeta } from '../../../src/core/state.js';
import { clock, weather } from '../../../src/core/views.js';
import { GOAL, HOME, Mission, PLACES, ROUTE, addSecrets, fogOf, randomMission, strike, tables } from './missions.js';

const keysOf = ({ file }) => Object.fromEntries(Object.entries(file.keys).map(([key, text]) => [key, JSON.parse(text)]));
const codesOf = ({ warnings }) => warnings.map((w) => w.code);
/** A route of so many points, all far from anything. */
const longRoute = (n) => [HOME, ...Array.from({ length: n - 2 }, (_, i) => ({ x: 150000 + 900 * i, y: 50000 })), HOME];

test('the same mission and the same options give the same files; the seed only changes the ids', () => {
  const options = { seed: 'one', createdAt: '2026-01-02T03:04:05.000Z' };
  for (const write of [exportWork, exportPackages, exportLayers, writeBriefing]) {
    const said = JSON.stringify(write(strike().state, options));
    assert.equal(JSON.stringify(write(strike().state, options)), said);
  }
  const [one, two] = ['one', 'two'].map((seed) => keysOf(exportWork(strike().state, { seed })));
  assert.notEqual(one.route_set_v1.routes[0].rid, two.route_set_v1.routes[0].rid);
  assert.deepEqual(one.briefing_state_v2.sitac, two.briefing_state_v2.sitac);
});

test('no file has a date that nobody gave', () => {
  const { state } = strike();
  assert.ok(!('createdAt' in exportWork(state).file) && !('createdAt' in exportPackages(state).files[0].file));
  assert.equal(exportWork(state, { createdAt: '2026-01-02T03:04:05.000Z' }).file.createdAt, '2026-01-02T03:04:05.000Z');
});

test('a flight, its route and its points are tied by ids of the form that Mission Plan wants', () => {
  for (const { state } of [strike(), ...Array.from({ length: 60 }, (_, n) => randomMission(n))]) {
    const { flight_set_v1: set, route_set_v1: { routes } = { routes: [] } } = keysOf(exportWork(state, { seed: 's' })),
      ids = routes.flatMap((r) => [r.rid, ...r.points.map((p) => p.pid)]);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.every((id) => /^[a-z0-9]{12}$/.test(id)));
    for (const { name, route, routeLink } of set?.flights ?? []) {
      const linked = routes.find((r) => r.rid === routeLink?.rid);
      if (Object.keys(route.points).length < 2) assert.equal(linked, undefined);
      else assert.deepEqual([linked.name, linked.points.length], [name, Object.keys(route.points).length]);
    }
  }
});

test('only the players fly in the files', () => {
  const m = addSecrets(strike());
  m.flight('blue', 'Escort', 'F-5E-3', 2, ROUTE, { player: false, base: 38, land: 38 });
  const work = keysOf(exportWork(m.state, { intel: 'exact' }));
  assert.deepEqual(work.flight_set_v1.flights.map((f) => f.name), ['HIND 1', 'HIND 2']);
  assert.deepEqual(exportPackages(m.state, { intel: 'exact' }).files.map((f) => f.flight), ['HIND 1', 'HIND 2']);
  assert.ok(work.flight_set_v1.flights[0].units.every((u) => u.type === 'Mi-24P'));
});

test('in a flight that the players share with the AI, the seats of the AI stay in the mission', () => {
  const m = new Mission(),
    id = m.flight('blue', 'MIXED', 'Mi-24P', 3, [HOME, GOAL], { base: 38, stands: [0, 1, 2] });
  m.skill(id, 1, 'High');
  const result = exportPackages(m.state);
  assert.deepEqual(result.files[0].file.flights[0].units.map((u) => u.name), ['MIXED-1', 'MIXED-3']);
  assert.deepEqual(result.warnings[0], { code: 'AI_IN_FLIGHT', params: { flight: 'MIXED', left: 1 }, refs: [{ kind: 'group', id }] });
});

test('a mission without a player flight gives a work file with the objective, the threats and the briefing, and no route', () => {
  const m = new Mission();
  m.target({ kind: 'bridge', ...GOAL });
  m.vehicles('red', { x: GOAL.x + 2000, y: GOAL.y }, ['Osa 9A33 ln']);
  const result = exportWork(m.state, { side: 'blue' }),
    keys = keysOf(result);
  assert.deepEqual(Object.keys(keys).sort(), ['briefing_state_v2', 'mp_theatre_v1', 'route_layers_v1']);
  assert.deepEqual(keys.route_layers_v1.layers[0].items.map((i) => [i.type, i.name]), [
    ['circle', 'OBJECTIF'],
    ['point', 'OBJECTIF'],
    ['symbol', 'SA-8'],
  ]);
  assert.deepEqual(keys.briefing_state_v2.phases, []);
  assert.equal(keys.briefing_state_v2.mission.objectives[0].replaceAll('\u00a0', ' '), 'Couper le pont, en 37S CV 45 57.');
  assert.deepEqual(exportPackages(m.state).files, []);
  assert.deepEqual(result.warnings, []);
});

test('what Mission Plan would drop in silence is said', () => {
  const m = new Mission();
  m.flight('blue', 'LONG', 'Mi-24P', 1, longRoute(35), { base: 38 });
  m.flight('blue', 'FIVE', 'Mi-24P', 5, longRoute(3), { base: 38, stands: [0, 1, 2, 3, 4] });
  for (let i = 0; i < 12; i++) m.flight('blue', `F${i}`, 'Mi-24P', 1, longRoute(4), { base: 38 });
  const result = exportWork(m.state),
    { route_set_v1: set, flight_set_v1: flights } = keysOf(result);
  assert.equal(set.routes.length, 12);
  assert.equal(set.routes[0].points.length, 30);
  assert.equal(set.routes[0].points[29].name, 'Taftanaz', 'the flight still goes home');
  assert.equal(flights.flights.length, 14, 'a flight without a route in the Route Planner keeps its own copy');
  assert.equal(Object.keys(flights.flights[13].route.points).length, 4);
  assert.deepEqual(
    result.warnings.map(({ code, params }) => [code, params]),
    [
      ['TOO_MANY_UNITS', { flight: 'FIVE', kept: 4, left: 1 }],
      ['TOO_MANY_POINTS', { flight: 'LONG', kept: 30, left: 5 }],
      ['TOO_MANY_ROUTES', { kept: 12, flights: ['F10', 'F11'] }],
    ],
  );
  assert.equal(Object.keys(exportPackages(m.state).files[0].file.flights[0].route.points).length, 35, 'a package has no such limit');
});

test('a flight whose type Mission Plan does not know is not lost: its type is to be chosen there', () => {
  const m = new Mission();
  m.flight('blue', 'MOD', 'Mi-24V', 2, [HOME, GOAL], { base: 38 });
  const result = exportWork(m.state),
    [flight] = keysOf(result).flight_set_v1.flights;
  assert.deepEqual(flight.units.map((u) => u.type), ['', '']);
  assert.deepEqual(codesOf(result), ['TYPE_NOT_IN_MISSION_PLAN']);
  assert.equal(exportPackages(m.state).files[0].file.flights[0].units[0].type, 'Mi-24V');
});

test('a flight on its stands leaves from them, in the work file and in the package', () => {
  const { state } = strike(),
    [first] = keysOf(exportWork(state)).flight_set_v1.flights,
    [{ file }] = exportPackages(state).files,
    [packed] = file.flights;
  assert.deepEqual([first.base, first.baseTh, first.start, first.units.map((u) => u.stand)], [38, 'Syria', 'parking', [0, 1]]);
  assert.deepEqual([packed.departure.start, packed.departure.airdromeId, packed.departure.airdrome], ['parking', 38, 'Taftanaz']);
  assert.deepEqual(packed.units.map((u) => u.stand.parking_id), ['17', '18']);
  assert.deepEqual(packed.departure.stands, packed.units.map((u) => u.stand));
  const points = Object.values(packed.route.points),
    onBase = [points[0], points.at(-1)].map((p) => [p.type, p.airdromeId]);
  assert.deepEqual(onBase, [
    ['TakeOffParking', 38],
    ['Land', 38],
  ]);
  assert.equal(Math.round(points[1].speed * 3.6), 220);
});

test('the other ways to start have a word in the package, or a warning', () => {
  const starts = { 'From Runway': 'parkingHot', 'From Ground Area': 'ground', 'From Ground Area Hot': 'ground', 'Turning Point': 'air' };
  for (const [start, said] of Object.entries(starts)) {
    const m = new Mission(),
      base = start === 'From Runway' ? 38 : undefined;
    m.flight('blue', 'HIND 1', 'Mi-24P', 1, [HOME, GOAL], { start, base });
    const result = exportPackages(m.state);
    assert.equal(result.files[0].file.flights[0].departure.start, said);
    assert.deepEqual(codesOf(result), base ? ['RUNWAY_START'] : []);
  }
});

test('the radios and the load of an aircraft go with it', () => {
  const m = new Mission(),
    radios = { 1: { channels: { 1: 127.5, 2: 135 } }, 2: { channels: { 1: 21.5, 4: 28 } } };
  m.flight('blue', 'HIND 1', 'Mi-24P', 1, [HOME, GOAL], { base: 38, radios });
  const [unit] = keysOf(exportWork(m.state)).flight_set_v1.flights[0].units,
    [packed] = exportPackages(m.state).files[0].file.flights[0].units;
  assert.deepEqual(unit.radios, { 1: { 1: '127.500', 2: '135.000' }, 2: { 1: '21.500', 4: '28.000' } });
  assert.deepEqual(packed.radios, [
    { radioIndex: 1, channels: { 1: 127.5, 2: 135 } },
    { radioIndex: 2, channels: { 1: 21.5, 4: 28 } },
  ]);
  assert.equal(unit.payloadIn.fuel, 1701);
  assert.deepEqual([packed.payload.flare, packed.onboardNum], [192, '41']);
});

test('a channel in FM or with a name is told to whoever makes the mission: no file has a key for it', () => {
  const m = new Mission(),
    radios = {
      1: { channels: { 1: 127.5, 2: 135 }, modulations: { 1: 0 }, channelsNames: { 2: 'JTAC' } },
      2: { channels: { 1: 21.5, 3: 28, 4: 29 }, modulations: { 3: 1, 4: 1 } },
    };
  const id = m.flight('blue', 'FLT-01', 'Mi-24P', 2, [HOME, GOAL], { base: 38, radios }),
    refs = [{ kind: 'group', id }];
  for (const write of [exportWork, exportPackages, exportPackage])
    assert.deepEqual(write(m.state).warnings.filter(({ code }) => code.startsWith('CHANNEL_')), [
      // the cockpit of a Mi-24P calls the first channel of each radio 0
      { code: 'CHANNEL_NAME_LEFT', params: { flight: 'FLT-01', radio: 'R-863 (VHF/UHF)', channels: [1] }, refs },
      { code: 'CHANNEL_FM_LEFT', params: { flight: 'FLT-01', radio: 'R-828 (VHF FM)', channels: [2, 3] }, refs },
    ]);
});

test('the frequency of a flight in FM leaves without its modulation, and that is told too', () => {
  const m = new Mission(),
    [first] = ['FLT-01', 'FLT-02'].map((name) => m.flight('blue', name, 'Mi-24P', 1, [HOME, GOAL], { base: 38 })),
    store = createStore(m.state, { terrain: null, tables });
  assert.ok(store.run('set_group', { groupId: first, frequencyMhz: 31.5, modulation: 'FM' }).ok);
  for (const write of [exportWork, exportPackages, exportPackage])
    assert.deepEqual(
      write(store.state).warnings.filter(({ code }) => code === 'FREQUENCY_FM_LEFT'),
      [{ code: 'FREQUENCY_FM_LEFT', params: { flight: 'FLT-01', mhz: 31.5 }, refs: [{ kind: 'group', id: first }] }],
    );
});

test('the hour over the objective is the fixed one', () => {
  const [route] = keysOf(exportWork(strike().state)).route_set_v1.routes;
  assert.deepEqual(route.points.map((p) => [p.t, p.tLock, p.tl]).filter(([t]) => t), [['05:47:00', true, 'TGT']]);
  assert.equal(route.missionDate, '1986-05-14');
});

test('a corrected line is in the work file, whatever its section', () => {
  const m = strike(),
    { sections } = writeBriefing(m.state);
  m.corrected(Object.fromEntries(sections.map((s) => [s.lines[0].key, { text: `Corrected ${s.id}.`, from: s.lines[0].written }])));
  const text = JSON.stringify(keysOf(exportWork(m.state)).briefing_state_v2);
  for (const { id } of sections) assert.ok(text.includes(`Corrected ${id}.`), id);
});

test('the layers say the same as the briefing, and take the drawings of the map as they are', () => {
  const drawing = { id: 'mine', name: 'Lines', visible: true, source: { kind: 'drawn', file: '' }, items: [] },
    state = withMeta(strike().state, { drawings: [{ ...drawing, to: 'blue' }] }),
    { file } = exportLayers(state);
  assert.deepEqual(file.layers[1], drawing);
  assert.equal(file.layers[0].source.kind, 'combatflite');
  assert.deepEqual(keysOf(exportWork(state)).route_layers_v1.layers[1], drawing);
  const threats = file.layers[0].items.filter((item) => item.threat).map((item) => [item.name, item.sidc, item.threat]);
  assert.deepEqual(threats, [
    ['SA-8', 'SHGPEWMS-------', 'sa-8'],
    ['ZU-23', 'SHGPEWAH-------', 'zu-23'],
    ['P-19', 'SHGPESR--------', 'p-19'],
  ]);
});

test('the files are for the side of the players, or the one that is asked for', () => {
  const m = strike();
  m.flight('red', 'BANDIT', 'Mi-24P', 1, [HOME, GOAL], { base: 1 });
  const blue = exportPackages(m.state),
    red = exportPackages(m.state, { side: 'red' });
  assert.deepEqual([blue.files.length, red.files.map((f) => f.flight)], [2, ['BANDIT']]);
  assert.ok(codesOf(blue).includes('OTHER_SIDE_FLIGHTS'));
  assert.ok(!JSON.stringify(blue.files).includes('BANDIT'));
});

test('without a player flight, the side comes from what was placed; when nothing tells, the maker is warned', () => {
  const sideOf = (m, options) => {
    const result = exportLayers(m.state, options);
    return [result.file.layers[0].items.map((i) => i.sidc?.[1]).filter(Boolean), codesOf(result)];
  };
  const drawn = new Mission();
  drawn.target({ kind: 'bridge', ...GOAL });
  drawn.vehicles('blue', { x: GOAL.x + 2000, y: GOAL.y }, ['Vulcan'], { meta: { role: 'airDefence' } });
  assert.deepEqual(sideOf(drawn), [['H'], []]);
  const bare = new Mission();
  bare.target({ kind: 'bridge', ...GOAL });
  bare.vehicles('blue', { x: GOAL.x + 2000, y: GOAL.y }, ['Vulcan']);
  assert.deepEqual(sideOf(bare), [['F'], ['SIDE_ASSUMED']]);
  assert.deepEqual(sideOf(bare, { side: 'red' }), [['H'], []]);
});

test('a friendly objective is told where it is, and is to be protected', () => {
  const m = new Mission();
  m.objective({ group: m.vehicles('blue', GOAL, ['M-60']) });
  m.flight('blue', 'HIND 1', 'Mi-24P', 1, [HOME, { ...GOAL, name: 'OBJ' }], { base: 38, land: null });
  const { mission, phases } = keysOf(exportWork(m.state)).briefing_state_v2;
  assert.equal(mission.objectives[0].replaceAll('\u00a0', ' '), `Protéger les chars, en ${mgrsOf('Syria', GOAL)}.`);
  assert.equal(phases[0].title, 'Protection : les chars');
});

test('a map without a projection has a briefing, and no file with a latitude', () => {
  const m = new Mission({ theatre: 'Nowhere' });
  m.objective({ group: m.building('red', GOAL, 'Workshop A') });
  m.vehicles('red', { x: GOAL.x + 4000, y: GOAL.y }, ['Osa 9A33 ln']);
  for (const write of [exportWork, exportPackages, exportLayers])
    assert.throws(() => write(m.state), { name: 'Refusal', code: 'NO_PROJECTION' });
  for (const intel of ['known', 'exact', 'none']) assert.ok(writeBriefing(m.state, { intel }).sections.every(({ lines }) => lines.length));
});

test('the METAR says what the mission sets, and nothing of a dynamic weather', () => {
  const metar = (changes) => {
    const { state } = new Mission({ startS: 5.5 * 3600 }).weather(changes);
    return metarOf({ ...clock(state), weather: weather(state) });
  };
  const wind = { atGround: { speed: 4.12, dir: 62 }, at2000: { speed: 0, dir: 0 }, at8000: { speed: 0, dir: 0 } };
  assert.equal(metar({}), '140530Z 00000KT 9999 NSC 20/XX Q1013');
  assert.equal(metar({ wind, season: { temperature: -4 } }), '140530Z 24008KT 9999 NSC M04/XX Q1013');
  const clouds = { base: 1500, thickness: 200, density: 9, iprecptns: 1 };
  const fog = { enable_fog: true, fog: { visibility: 800, thickness: 100 } };
  assert.equal(metar({ clouds, ...fog }), '140530Z 00000KT 0800 RA FG OVC049 20/XX Q1013');
  assert.equal(metar({ clouds: { base: 1680, density: 0, preset: 'Preset13' } }), '140530Z 00000KT 9999 BKN055 20/XX Q1013');
  assert.equal(metar({ atmosphere_type: 1 }), '');
  // what comes later is after the weather of the start, where Mission Plan stops reading
  const night = fogOf([[0, 0, 0], [1800, 100, 300], [5400, 3000, 150], [7200, 0, 0]]);
  assert.equal(metar(night), '140530Z 00000KT 9999 NSC 20/XX Q1013 BECMG AT0600 0100 FG BECMG AT0700 3000 BR BECMG AT0730 9999 NSW');
  assert.equal(metar({ fog2: { mode: 2 } }), '140530Z 00000KT 9999 NSC 20/XX Q1013 RMK FG POSSIBLE');
});

test('the wind that is told is the one that blows on the base of the players, not the setting of DCS', () => {
  const setting = { speed: 5, dir: 90 },
    { state } = strike().weather({ wind: { atGround: setting, at2000: setting, at8000: setting } });
  const metar = (altitudeM) => keysOf(exportWork(state, { terrain: { ...PLACES, altitudeM } })).briefing_state_v2.sitac.metar;
  assert.match(metar(() => 0), / 27010KT /);
  assert.match(metar(() => 500), / 27016KT /);
});
