import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { weather } from '../../../src/core/views.js';
import { simpleSkyOf } from '../../../src/core/weather.js';
import { baseOfPlayers, weatherOnBase, windWarnings } from '../../../src/core/weather-base.js';
import { windAt } from '../../../src/core/wind.js';
import { inRealLua } from '../triggers/helpers.js';
import { changedLines, handMadeTerrain, smallStore, tables, textsOf } from './helpers.js';
import { LOW_NEAR } from './weather-cases.js';

const noLua = inRealLua([]) === null && 'there is no Lua 5.1 here (pip install lupa)';
const PLATEAU_M = 600;
const plateau = () => ({ ...handMadeTerrain(), altitudeM: () => PLATEAU_M });
const tableOf = ({ docs }) => get(docs.mission.root, 'weather');

test('each cloud preset has its layers, from the lowest, as closed as its name says; no table holds a picture', () => {
  const order = ['few', 'scattered', 'broken', 'overcast'];
  const presets = Object.entries(tables.weather.presets);
  assert.equal(presets.length, 34);
  for (const [name, { cover, layers }] of presets) {
    const bases = layers.map(([, baseM]) => baseM);
    assert.ok(layers.length && bases.every((baseM, i) => baseM > (bases[i - 1] ?? 0) && baseM < 13000), name);
    assert.ok(Math.max(...layers.map(([own]) => order.indexOf(own))) >= order.indexOf(cover), name);
  }
  // a JPEG, a PNG or a WebP in base64: the pictures of the game stay in the game
  assert.deepEqual(
    Object.keys(tables).filter((name) => /"(data:image|\/9j\/|iVBORw0KGgo|UklGR)/.test(JSON.stringify(tables[name]))),
    [],
  );
});

/** The weather as a real Lua reads it from the text of the mission. */
const readByLua = (state) => inRealLua([{ read: textsOf(state).mission, path: ['mission', 'weather'] }])[0];

/** The three forms that DCS writes: clouds from a preset, a fog that changes, a weather made from centres. */
const CLOUDS = { mode: 'preset', preset: 'RainyPreset1', cloudBaseM: 900 };
const AIR = { temperatureC: 16, qnhHpa: (757 * 1013.25) / 760, turbulence: 0 };
const WINDS = [
  { altM: 0, fromDeg: 270, speedKmh: 10.8 },
  { altM: 2000, fromDeg: 290, speedKmh: 23.76 },
  { altM: 8000, fromDeg: 300, speedKmh: 50.4 },
];
const STILL = {
  atmosphere_type: 0,
  type_weather: 0,
  cyclones: {},
  qnh: 757,
  groundTurbulence: 0,
  season: { temperature: 16 },
  enable_fog: false,
  fog: { visibility: 0, thickness: 0 },
  enable_dust: false,
  dust_density: 0,
};
const has = (read, expected) => {
  for (const [key, value] of Object.entries(expected)) assert.deepEqual(read[key], value, key);
};

test('each form of the weather is, for a real Lua, what DCS writes', { skip: noLua }, async () => {
  const { store, does } = await smallStore();
  does('set_weather', { ...CLOUDS, ...AIR, winds: WINDS });
  const wind = { atGround: { speed: 3, dir: 90 }, at2000: { speed: 6.6, dir: 110 }, at8000: { speed: 14, dir: 120 } };
  has(readByLua(store.state), { ...STILL, wind, clouds: { preset: 'RainyPreset1', base: 900, thickness: 200, density: 0, iprecptns: 0 } });

  const later = [{ atS: 3600, visibilityM: 6000, thicknessM: 60 }];
  does('set_weather', { fog: { visibilityM: 1500, thicknessM: 150, later } });
  const manual = { 1: { time: 0, visibility: 1500, thickness: 150 }, 2: { time: 3600, visibility: 6000, thickness: 60 } };
  has(readByLua(store.state), { ...STILL, wind, fog2: { mode: 4, manual } });

  const centres = [
    { kind: 'low', pos: { x: 40000, y: -25000 }, hpa: 13.1, radiusM: 905000, ellipticity: 1.1 },
    { kind: 'high', pos: { x: -900000, y: 350000 }, hpa: 11.5, radiusM: 880000, ellipticity: 0.9 },
  ];
  does('set_weather', { mode: 'dynamic', centres, fog: null });
  const cyclone = (centerX, centerZ, pressure_excess, pressure_spread, ellipticity) => ({
    centerX,
    centerZ,
    pressure_excess,
    pressure_spread,
    ellipticity,
    rotation: 0,
  });
  const none = { speed: 0, dir: 0 };
  has(readByLua(store.state), {
    ...STILL,
    atmosphere_type: 1,
    cyclones: { 1: cyclone(40000, -25000, -1310, 905000, 1.1), 2: cyclone(-900000, 350000, 1150, 880000, 0.9) },
    clouds: { base: 300, thickness: 200, density: 0, iprecptns: 0 },
    wind: { atGround: none, at2000: none, at8000: none },
    fog2: undefined,
  });
});

test('what stands over the map says the type of a dynamic weather', async () => {
  const { store, does } = await smallStore();
  const typeWith = (kind, x) => {
    does('set_weather', {
      mode: 'dynamic',
      centres: [
        { kind, pos: { x, y: 0 } },
        { kind: 'low', pos: { x: 2e6, y: 0 } },
      ],
    });
    return get(tableOf(store.state), 'type_weather');
  };
  assert.deepEqual([typeWith('low', 0), typeWith('high', 0), typeWith('high', 900000)], [0, 1, 2]);
});

test('a dynamic weather of the file keeps its numbers when one centre moves', async () => {
  const { store, does } = await smallStore();
  does('set_weather', { mode: 'dynamic', centres: [LOW_NEAR, { ...LOW_NEAR, kind: 'high', rotationDeg: 33.3, hpa: 7.77 }] });
  const before = textsOf(store.state).mission;
  const asInput = ({ x, y, ...rest }) => ({ ...rest, pos: { x, y } });
  const [first, second] = weather(store.state).centres.map(asInput);
  does('set_weather', { mode: 'dynamic', centres: [first, second] });
  assert.equal(textsOf(store.state).mission, before, 'saying the same again changes nothing');
  does('set_weather', { mode: 'dynamic', centres: [{ ...first, pos: { x: 5, y: 6 } }, second] });
  const { gone, come } = changedLines(before, textsOf(store.state).mission);
  assert.deepEqual([gone.length, come.sort()], [2, ['["centerX"] = 5,', '["centerZ"] = 6,']]);
});

test('coming back from a dynamic weather, the sky is still again', async () => {
  const { store, does } = await smallStore();
  does('set_weather', { mode: 'dynamic', centres: [LOW_NEAR] });
  does('set_weather', { mode: 'simple', sky: 'scattered' });
  const now = weather(store.state);
  assert.deepEqual([now.dynamic, now.centres, now.preset, simpleSkyOf(tables, now)], [false, [], 'Preset5', 'scattered']);
});

test('each simple sky is found again, at its usual height', async () => {
  const { store, does } = await smallStore();
  for (const sky of ['clear', 'scattered', 'overcast', 'rain']) {
    does('set_weather', { mode: 'simple', sky });
    const now = weather(store.state);
    assert.equal(simpleSkyOf(tables, now), sky);
    if (sky !== 'clear') assert.equal(now.cloudBaseM, tables.weather.simple[sky].baseM);
  }
});

test('the wind that is asked for on a base is the one that blows there', async () => {
  const { store, does, refuses } = await smallStore({ terrain: plateau() });
  const wanted = { fromDeg: 240, speedKmh: 18.52 };
  does('set_weather', { baseWind: { ...wanted, airbaseId: 16 } });
  const { winds } = weather(store.state),
    real = windAt(winds, PLATEAU_M);
  assert.ok(Math.abs(real.speedKmh - wanted.speedKmh) < 0.05 && Math.abs(real.fromDeg - wanted.fromDeg) < 0.2, JSON.stringify(real));
  assert.ok(winds[0].speedKmh < wanted.speedKmh, 'the setting is lower than the wind');
  does('set_weather', { baseWind: { ...wanted, groundM: 0 } });
  assert.ok(Math.abs(weather(store.state).winds[0].speedKmh - 18.52) < 0.1, 'at the level of the sea, DCS says true');
  // the wind of 2000 m weighs on that of a high base: given together, both hold
  does('set_weather', { winds: [{ altM: 2000, fromDeg: 280, speedKmh: 60 }], baseWind: { ...wanted, groundM: 900 } });
  const windsNow = () => weather(store.state).winds;
  assert.ok(Math.abs(windAt(windsNow(), 900).speedKmh - wanted.speedKmh) < 0.05);
  assert.equal(Math.round(windsNow()[1].speedKmh), 60);
  // higher, that of 2000 m commands: it is set too, unless somebody asks for another one
  does('set_weather', { baseWind: { ...wanted, groundM: 1800 } });
  assert.ok(Math.abs(windAt(windsNow(), 1800).speedKmh - wanted.speedKmh) < 0.05);
  assert.ok(windsNow()[1].speedKmh < 25);
  refuses(
    'set_weather',
    { winds: [{ altM: 2000, fromDeg: 280, speedKmh: 60 }], baseWind: { ...wanted, groundM: 1800 } },
    'WIND_OUT_OF_REACH',
  );
});

test('a direction asked for with no wind stays, for the force that comes next', async () => {
  const { store, does } = await smallStore();
  does('set_weather', { winds: [{ altM: 2000, fromDeg: 90, speedKmh: 50 }], baseWind: { fromDeg: 200, speedKmh: 0, groundM: 400 } });
  assert.equal(Math.round(weather(store.state).winds[0].fromDeg), 200);
});

test('the base is that of the first flight of players that starts from the ground', async () => {
  const { store } = await smallStore({ terrain: plateau() });
  const base = baseOfPlayers(store.state, plateau());
  assert.deepEqual([base.airbaseId, base.groundM], [16, PLATEAU_M]);
  assert.equal(baseOfPlayers(store.state, null).groundM, null);
  const told = weatherOnBase(store.state, plateau()),
    set = weather(store.state);
  assert.ok(told.winds[0].speedKmh > set.winds[0].speedKmh * 1.5);
  assert.deepEqual(told.winds.slice(1), set.winds.slice(1));
  assert.deepEqual(weatherOnBase(store.state, null), set);
});

test('a strong wind on the base of helicopters and layers that turn are said', async () => {
  const { store } = await smallStore();
  const wind = (altM, fromDeg, speedKmh) => ({ altM, fromDeg, speedKmh });
  const said = (groundM, ...winds) => windWarnings(store.state, winds, groundM);
  const calm = [wind(2000, 0, 30), wind(8000, 30, 60)];
  assert.deepEqual(said(0, wind(0, 0, 36), ...calm), []);
  assert.deepEqual(said(0, wind(0, 0, 38), ...calm), [{ code: 'WIND_STRONG' }]);
  assert.deepEqual(said(500, wind(0, 0, 25), ...calm), [{ code: 'WIND_STRONG' }], 'the wind of the base, not its setting');
  assert.deepEqual(said(0, wind(0, 340, 20), wind(2000, 12, 30), wind(8000, 300, 60)), [
    { code: 'WIND_TURNS', why: 'low', deg: 32 },
    { code: 'WIND_TURNS', why: 'high', deg: 72 },
  ]);
  assert.deepEqual(said(0, wind(0, 180, 5), ...calm), [], 'a light wind has no direction to speak of');
  const { store: planes } = await smallStore({
    changes: { mission: textsOf(store.state).mission.replaceAll('["skill"] = "Client"', '["skill"] = "High"') },
  });
  assert.deepEqual(windWarnings(planes.state, [wind(0, 0, 60), ...calm], 0), [], 'nobody to warn');
});

test('a fog that DCS makes, a fog of moments and dust take the place of one another', async () => {
  const { store, does, refuses } = await smallStore();
  const seen = () => (({ fog, autoFog, dust }) => [fog, autoFog, dust])(weather(store.state));
  does('set_weather', { autoFog: true });
  assert.deepEqual(seen(), [null, true, null]);
  refuses('set_weather', { dust: { visibilityM: 900 } }, 'FOG_AND_DUST');
  const fog = { visibilityM: 800, thicknessM: 90, later: [{ atS: 600, visibilityM: 0, thicknessM: 0 }] };
  does('set_weather', { fog });
  assert.deepEqual(seen(), [fog, false, null]);
  does('set_weather', { autoFog: false });
  assert.deepEqual(seen(), [fog, false, null], 'no automatic fog to take away');
  does('set_weather', { fog: null, dust: { visibilityM: 900 } });
  assert.deepEqual(seen(), [null, false, { visibilityM: 900 }]);
});

test('a mission that says « no fog » in the recent form has none, whatever the old form says', async () => {
  const { store, does } = await smallStore();
  does('set_weather', { turbulence: 25 });
  assert.equal(weather(store.state).turbulence, 25);
  const text = textsOf(store.state).mission.replace('["enable_fog"] = false', '["enable_fog"] = true, ["fog2"] = { ["mode"] = 1 }');
  const { store: other } = await smallStore({ changes: { mission: text } });
  assert.deepEqual([weather(other.state).fog, weather(other.state).autoFog], [null, false]);
});
