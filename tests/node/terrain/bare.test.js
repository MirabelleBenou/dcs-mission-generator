/** The maps whose ground we do not have: their airfields, their stands, their sea, and what is asked and refused there. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { check } from '../../../src/core/checks.js';
import { distance } from '../../../src/core/geo.js';
import { groundProblem, hasGround, landOnLeg, waterOnLeg } from '../../../src/core/ground.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { resolveTemplate, templateInput } from '../../../src/engine/templates.js';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { groupById } from '../../../src/core/views.js';
import { fromLatLon, hasProjection } from '../../../src/export/projection.js';
import { bareTerrain } from '../../../src/terrain/bare.js';
import { closestRoom } from '../../../src/ui/map/room.js';

const tables = loadTables(), MAPS = Object.keys(tables.bareMaps.maps);
const terrainOf = (theatre) => bareTerrain(theatre, tables);
/** Iraq and the Marianas of 1944: by dcs-retribution/pydcs.
 * By map: how many airfields and stands, and one that everybody knows, where Mission Plan has it, by the projection of pydcs (degrees). */
const KNOWN = {
  Afghanistan: [26, 1381, 'Kandahar', 31.505774, 65.847656],
  Falklands: [26, 277, 'Mount Pleasant', -51.820679, -58.457737],
  Kola: [37, 1161, 'Bodo', 67.269203, 14.365363],
  MarianaIslands: [8, 264, 'Andersen AFB', 13.581703, 144.931052],
  Nevada: [17, 632, 'Nellis', 36.235224, -115.033001],
  Normandy: [89, 3434, 'Carpiquet', 49.175126, -0.454461],
  SinaiMap: [55, 3383, 'Cairo International Airport', 30.108988, 31.43482],
  TheChannel: [12, 572, 'Manston', 51.34198, 1.346141],
  Iraq: [20, 1397, 'Baghdad International Airport', 33.255819, 44.225627],
  MarianaIslandsWWII: [11, 512, 'Rota', 14.174431, 145.242031],
};
/** Open sea, land far from any coast, and the coast itself (degrees). */
const PLACES = {
  Falklands: { water: [-50, -60], land: [-51.68, -58.75] },
  Kola: { water: [70.5, 40], land: [67.5, 26] },
  MarianaIslands: { water: [17, 144] },
  Normandy: { water: [50.2, -0.8], land: [48.9, 0.5], unknown: [49.36, -0.87] },
  SinaiMap: { water: [32, 32], land: [29.8, 33.8], unknown: [31.27, 32.3] },
  TheChannel: { water: [50.5, 0.5], land: [50.4, 2.3], unknown: [50.97, 1.85] },
  Iraq: { water: [29.2, 48.85], land: [33, 43] },
  MarianaIslandsWWII: { water: [17, 144] },
};
const pointOf = (theatre, [lat, lon]) => fromLatLon(theatre, { lat, lon });

function openedOn(theatre) {
  const terrain = terrainOf(theatre);
  return { terrain, store: createStore(blankMission(tables, { theatre }), { terrain, tables }) };
}

test('every map of the table can be placed, has no terrain file, and has the airfields of a new mission', () => {
  const files = JSON.parse(fs.readFileSync('data/terrain/index.json', 'utf8'));
  assert.deepEqual(MAPS, Object.keys(KNOWN));
  assert.deepEqual([...MAPS, ...Object.keys(files)].sort(), Object.keys(tables.theatres.theatres).sort());
  for (const theatre of MAPS) {
    const { airfields, isBare } = terrainOf(theatre);
    assert.ok(hasProjection(theatre) && isBare && !hasGround(terrainOf(theatre)) && Object.hasOwn(tables.weather.utcOffsetH, theatre));
    assert.deepEqual(airfields.map(({ id }) => String(id)), Object.keys(tables.theatres.theatres[theatre].airports));
    const stands = airfields.flatMap((airfield) => airfield.stands);
    assert.deepEqual([airfields.length, stands.length], KNOWN[theatre].slice(0, 2), theatre);
    assert.ok(stands.every(({ id, name, x, y, lengthM }) => id >= 0 && name && Number.isFinite(x + y) && lengthM >= 0));
  }
  assert.equal(terrainOf('Syria'), null);
  assert.equal(terrainOf('Nowhere'), null);
});

test('an airfield that everybody knows is where its latitude and its longitude say', () => {
  for (const [theatre, [, , name, lat, lon]] of Object.entries(KNOWN)) {
    const airfield = terrainOf(theatre).airfields.find((one) => one.name === name);
    assert.ok(distance(airfield, pointOf(theatre, [lat, lon])) < 1, theatre);
  }
});

test('the open sea takes ships and refuses the rest, the land does the opposite, and near the coast nothing is refused', () => {
  for (const [theatre, places] of Object.entries(PLACES)) {
    const terrain = terrainOf(theatre);
    for (const [ground, place] of Object.entries(places)) {
      const point = pointOf(theatre, place), whys = ['ship', 'vehicle', 'static', 'plane'].map((one) => groundProblem(terrain, one, point));
      assert.equal(terrain.ground(point), ground, `${theatre}, ${place}`);
      const expected = { water: [null, 'water', 'water', null], land: ['land', null, null, null], unknown: [null, null, null, null] };
      assert.deepEqual(whys, expected[ground], `${theatre}, ${ground}`);
    }
  }
  for (const theatre of ['Nevada', 'Afghanistan']) assert.equal(terrainOf(theatre).ground({ x: 0, y: 0 }), 'land', 'no coast there');
  assert.equal(terrainOf('Kola').ground({ x: 5e6, y: 5e6 }), 'unknown', 'nothing is refused far away');
});

test('no airfield is in the water, however small its island', () => {
  for (const theatre of MAPS) {
    const terrain = terrainOf(theatre), places = terrain.airfields.flatMap((airfield) => [airfield, ...airfield.stands]);
    assert.deepEqual(places.filter((place) => terrain.ground(place) === 'water'), [], theatre);
  }
});

test('a column does not cross the Gulf of Suez, nor a ship the Sinai', () => {
  const terrain = terrainOf('SinaiMap'), at = (lat, lon) => pointOf('SinaiMap', [lat, lon]);
  assert.ok(waterOnLeg(terrain, at(28.6, 32.4), at(29.1, 33.6)) && !waterOnLeg(terrain, at(29.8, 33.8), at(30.2, 33.9)));
  assert.ok(landOnLeg(terrain, at(28.6, 33), at(28.6, 34.65)) && !landOnLeg(terrain, at(32, 32), at(31.9, 31)));
});

/** A tank and a template near the first airfield that has six stands for helicopters, and a flight that leaves from it. */
function fill(theatre) {
  const { store, terrain } = openedOn(theatre), run = (op, input) => {
    const result = store.run(op, input, op);
    assert.ok(result.ok, `${theatre}, ${op}: ${JSON.stringify(result.error)}`);
    return result;
  };
  const base = terrain.airfields.find(({ stands }) => stands.filter(({ helicopter }) => helicopter).length > 6);
  const side = 'red', country = 'USSR', pos = { x: base.x + 3000, y: base.y };
  const tank = run('add_group', { side, country, units: [{ type: 'T-55' }], pos });
  const resolved = resolveTemplate('east-sa6', { side, country, year: 1985, x: base.x - 3000, y: base.y }, tables);
  run('place_template', templateInput(resolved, { side, name: 'Site' }));
  const flight = run('add_flight', { side, country, type: 'Mi-24P', count: 2, player: true, start: 'parkingCold', airbaseId: base.id,
    route: [{ pos }] });
  return { store, terrain, base, tank, flight };
}

test('on every map, a new mission takes a tank, a template and a flight on its stands, and comes back the same', async () => {
  for (const theatre of MAPS) {
    const { store, terrain, base, flight } = fill(theatre), again = await openMiz(await saveMiz(store.state));
    assert.equal(again.theatre, theatre);
    const { units, route } = groupById(again, flight.groupId), stands = new Map(base.stands.map((stand) => [stand.name, stand]));
    assert.equal(route[0].airbaseId, base.id);
    assert.ok(units.every((unit) => distance(unit, stands.get(unit.stand)) < 0.1), theatre);
    const checks = check(again, { terrain, tables }), named = Object.fromEntries(checks.map((one) => [one.code, one]));
    assert.deepEqual(checks.filter(({ state, severity }) => state === 'toSee' && severity === 'blocking'), [], theatre);
    assert.equal(named.WRONG_STAND.state, 'good');
    for (const code of ['BAD_GROUND', 'WATER_ON_ROUTE', 'NO_ROAD_PATH', 'RUNWAY_SHORT']) {
      assert.deepEqual([named[code].state, named[code].why], ['notLooked', 'noGround'], `${theatre}, ${code}`);
    }
  }
});

test('what the sea shows is wrong is said, though the ground is not known', () => {
  const { store, terrain } = openedOn('SinaiMap'), coast = pointOf('SinaiMap', [29.8, 33.8]);
  const input = { side: 'red', country: 'USSR', units: [{ type: 'T-55' }] };
  const refused = store.run('add_group', { ...input, pos: pointOf('SinaiMap', [32, 32]) }, 'x');
  assert.deepEqual([refused.error.code, refused.error.params.why], ['BAD_GROUND', 'water']);
  store.setTerrain(null);
  assert.ok(store.run('add_group', { ...input, pos: pointOf('SinaiMap', [32, 32]) }, 'x').ok, 'nobody looks without the table');
  assert.ok(store.run('add_group', { ...input, pos: coast }, 'x').ok);
  const bad = check(store.state, { terrain, tables }).find(({ code }) => code === 'BAD_GROUND');
  assert.deepEqual([bad.state, bad.params.found.map(({ why }) => why)], ['toSee', ['water']]);
});

test('the wind of a base whose height nobody knows is refused, unless it is given', () => {
  const { store, terrain } = openedOn('Kola'), baseWind = { fromDeg: 270, speedKmh: 20, airbaseId: terrain.airfields[0].id };
  assert.equal(store.run('set_weather', { baseWind }, 'x').error.code, 'NO_TERRAIN_DATA');
  assert.ok(store.run('set_weather', { baseWind: { ...baseWind, groundM: 12 } }, 'x').ok);
});

test('a free place is only offered where it is surely dry', () => {
  const { store } = openedOn('SinaiMap'), input = { side: 'red', country: 'USSR', units: [{ type: 'T-55' }] };
  const operationsAt = function* ({ x, y }) {
    yield [{ op: 'add_group', input: { ...input, pos: { x, y } } }];
  };
  const roomAt = (lat, lon) => closestRoom(store, pointOf('SinaiMap', [lat, lon]), { label: 'x', category: 'vehicle', operationsAt });
  assert.ok(roomAt(29.8, 33.8));
  assert.equal(roomAt(32, 32), null, 'the coast is too far');
  assert.equal(roomAt(31.27, 32.3), null, 'nobody knows, on the coast itself');
});
