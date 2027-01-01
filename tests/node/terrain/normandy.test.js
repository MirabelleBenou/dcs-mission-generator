/** Normandy: two shores and the islands between them, grass fields without a runway, and a relief read on the contour lines of its map. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { landOnLeg, waterOnLeg } from '../../../src/core/ground.js';
import { longestRunwayM } from '../../../src/core/runways.js';
import { fromLatLon } from '../../../src/export/projection.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf } from './helpers.js';

const { Normandy: { file } } = JSON.parse(new TextDecoder().decode(bytesOf('data/terrain/index.json')));
const terrain = await openTerrain(bytesOf(`data/terrain/${file}`));
const at = (lat, lon) => fromLatLon('Normandy', { lat, lon });
const named = (name) => terrain.airfields.find((airfield) => airfield.name === name);
/** The game got these after the tiles were made: fields and houses are drawn there. */
const UNSEEN = ['Guernsey', 'Jersey', 'Alderney', 'Headcorn', 'Saint-Pol-Bryas', 'Northolt', 'Holmsley South', 'Bembridg'];

test('it has the airfields and the stands of the game, and says which ones its tiles do not show', () => {
  assert.deepEqual([terrain.airfields.length, terrain.airfields.flatMap(({ stands }) => stands).length], [89, 3434]);
  assert.ok(distance(named('Carpiquet'), at(49.173, -0.45)) < 3000);
  assert.deepEqual(terrain.airfields.filter(({ isUnseen }) => isUnseen).map(({ name }) => name), UNSEEN);
  assert.ok(UNSEEN.every((name) => !named(name).runways.length));
});

test('the runways that the tiles show go by their numbers; 22 airfields of grass have none', () => {
  assert.equal(terrain.airfields.filter(({ runways, isUnseen }) => !runways.length && !isUnseen).length, 22);
  for (const { name, runways } of terrain.airfields) {
    for (const { ends, headingDeg, lengthM, widthM } of runways) {
      const off = Math.abs((headingDeg - 10 * parseInt(ends[0], 10) + 540) % 360 - 180);
      const said = `${name} ${ends}: ${headingDeg}, ${lengthM}`;
      assert.ok(off <= 20 && lengthM >= 600 && lengthM <= 3000 && widthM >= 20 && widthM <= 80, said);
    }
  }
  const metres = (name) => Math.round(longestRunwayM(named(name)) / 100) * 100;
  assert.deepEqual(['Saint Pierre du Mont', 'Tangmere', 'Evreux'].map(metres), [1500, 1800, 1700]);
});

test('the Channel is water from one shore to the other, and no column crosses it', () => {
  const [cherbourg, wight, leHavre] = [at(49.6, -1.5), at(50.65, -1.3), at(49.55, 0.2)];
  assert.ok(waterOnLeg(terrain, cherbourg, wight) && !waterOnLeg(terrain, at(49.7, 0.6), at(49.75, 0.75)));
  assert.ok(landOnLeg(terrain, at(49.4, -1.95), at(49.5, -0.9)) && !landOnLeg(terrain, at(49.9, -0.9), at(50.2, 0.3)));
  for (const place of [at(49.9, -0.6), at(50.2, -1.0), at(49.45, -0.4)]) {
    assert.deepEqual([terrain.ground(place), terrain.slopeDeg(place), terrain.altitudeM(place)], ['water', terrain.slopeStepsDeg[0], 0]);
  }
  assert.notEqual(terrain.ground(leHavre), 'water');
});

test('the names of the villages, written in blue on the tiles, are no ponds', () => {
  // Les Buissons and Cambes, in the plain north of Caen: nothing but fields and houses
  for (const [lat, lon] of [[49.235, -0.41], [49.232, -0.39], [49.245, -0.36]]) {
    const { x, y } = at(lat, lon);
    for (let d = -1500; d <= 1500; d += 100) assert.notEqual(terrain.ground({ x, y: y + d }), 'water', `${x}, ${y + d}`);
  }
});

/** Metres above the sea, as the charts of the world have them: nobody has read these in DCS. */
const ELEVATION_M = { Maupertus: 139, Carpiquet: 78, Evreux: 141, Tangmere: 15, Odiham: 123, Kenley: 170, 'Beauvais-Tille': 109,
  Farnborough: 72, Orly: 89, 'Rouen-Boos': 157, Deauville: 145, 'Saint-Andre-de-lEure': 148, 'Biggin Hill': 182, Ford: 3 };

test('its relief is that of the world to some twenty metres, and says how sure it is', () => {
  assert.equal(terrain.heightsWithinM, 20);
  const off = Object.entries(ELEVATION_M).map(([name, metres]) => [name, Math.round(terrain.altitudeM(named(name)) - metres)]);
  const metres = off.map(([, one]) => Math.abs(one)).sort((a, b) => a - b), middle = (metres[6] + metres[7]) / 2;
  assert.ok(middle <= 25 && metres.at(-1) <= 80, JSON.stringify(off));
});

test('its roads are known on both shores, and none joins them', () => {
  const places = ['Carpiquet', 'Evreux', 'Tangmere', 'Jersey', 'Merville Calonne'];
  assert.deepEqual(places.map((name) => terrain.roads.coverage(named(name))), places.map(() => 'fine'));
  assert.ok(terrain.roads.path(named('Carpiquet'), named('Evreux')).lengthM < 180000);
  assert.equal(terrain.roads.path(named('Tangmere'), named('Carpiquet')), null);
});
