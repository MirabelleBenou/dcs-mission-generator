/** The Persian Gulf: its sea, its two shores, its airfields whose runways were measured on the tiles, and where its roads are known. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { landOnLeg, waterOnLeg } from '../../../src/core/ground.js';
import { longestRunwayM } from '../../../src/core/runways.js';
import { fromLatLon } from '../../../src/export/projection.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf } from './helpers.js';

const { PersianGulf: { file } } = JSON.parse(new TextDecoder().decode(bytesOf('data/terrain/index.json')));
const terrain = await openTerrain(bytesOf(`data/terrain/${file}`));
const at = (lat, lon) => fromLatLon('PersianGulf', { lat, lon });
const named = (name) => terrain.airfields.find((airfield) => airfield.name === name);
/** What the tiles do not show: the one is beyond them, the other has no white threshold. */
const WITHOUT_RUNWAY = ['Tunb Kochak', 'Bandar-e-Jask'];

test('it has the airfields and the stands of the game, where Mission Plan has them', () => {
  assert.deepEqual([terrain.airfields.length, terrain.airfields.flatMap(({ stands }) => stands).length], [29, 1289]);
  assert.ok(distance(named('Al Dhafra AFB'), at(24.248288, 54.547699)) < 5);
});

test('every runway that the tiles show goes by its number, and is as long as in the world', () => {
  assert.deepEqual(terrain.airfields.filter(({ runways }) => !runways.length).map(({ name }) => name), WITHOUT_RUNWAY);
  for (const { name, runways } of terrain.airfields) {
    for (const { ends, headingDeg, lengthM, widthM } of runways) {
      const off = Math.abs((headingDeg - 10 * parseInt(ends[0], 10) + 540) % 360 - 180);
      const said = `${name} ${ends}: ${headingDeg}, ${lengthM}`;
      assert.ok(off <= 9 && lengthM >= 600 && lengthM <= 4700 && widthM >= 25 && widthM <= 80, said);
    }
  }
  const metres = (name) => Math.round(longestRunwayM(named(name)) / 100) * 100;
  // as long as those of the world, that DCS follows
  assert.deepEqual(['Kerman', 'Kish Intl', 'Qeshm Island', 'Khasab', 'Al Minhad AFB'].map(metres), [3800, 3600, 4200, 2500, 3900]);
});

test('a ship can stand off its ports: water, and flat', () => {
  const off = { Fujairah: [25.2, 56.6], Dubai: [25.45, 55.05], 'Bandar Abbas': [26.98, 56.35], Jask: [25.4, 57.7] };
  for (const [port, [lat, lon]] of Object.entries(off)) {
    const { x, y } = at(lat, lon);
    for (let north = -3000; north <= 3000; north += 500) {
      for (let east = -3000; east <= 3000; east += 500) {
        const place = { x: x + north, y: y + east };
        assert.equal(terrain.ground(place), 'water', `off ${port}, ${place.x}, ${place.y}`);
        assert.equal(terrain.slopeDeg(place), terrain.slopeStepsDeg[0], `off ${port}, ${place.x}, ${place.y}`);
      }
    }
  }
});

test('a column does not cross the Strait of Hormuz, nor a ship the peninsula', () => {
  assert.ok(waterOnLeg(terrain, at(25.3, 55.6), at(27.3, 56.2)) && !waterOnLeg(terrain, at(24.2, 54.8), at(24.1, 55.6)));
  assert.ok(landOnLeg(terrain, at(25.6, 54.8), at(25.2, 57)) && !landOnLeg(terrain, at(26, 53.5), at(25.7, 54.6)));
});

test('its roads are known around its airfields, on both shores and at Shiraz, and nowhere else', () => {
  const known = [[25.2, 55.4], [24.4, 54.6], [27.2, 56.2], [26.7, 55.9], [29.6, 52.6], [30.2, 57], [25.9, 55.03]];
  const unknown = [[25.65, 57.8], [29, 54.6], [23.3, 54]];
  assert.deepEqual(known.map(([lat, lon]) => terrain.roads.coverage(at(lat, lon))), known.map(() => 'fine'));
  assert.deepEqual(unknown.map(([lat, lon]) => terrain.roads.coverage(at(lat, lon))), unknown.map(() => 'none'));
  assert.ok(terrain.roads.path(named('Dubai Intl'), named('Al Ain Intl')).lengthM < 200000);
});
