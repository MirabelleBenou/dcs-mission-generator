/** The open sea of the maps that have a terrain file: their tiles stop before it does, and a file then says free ground, and steep. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { loadTables } from '../../../src/core/tables.js';
import { groupById } from '../../../src/core/views.js';
import { fromLatLon } from '../../../src/export/projection.js';
import { readSquares } from '../../../src/terrain/squares.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf } from './helpers.js';

const index = JSON.parse(new TextDecoder().decode(bytesOf('data/terrain/index.json')));
const tables = loadTables(), { seas } = tables.bareMaps;
const UNKNOWN_DEG = 90;
/** Places where a ship is expected (degrees): off a port, and where the tiles of the map have stopped. */
const OFF = {
  Caucasus: { 'the south of Novorossiysk': [44.3, 37.6], 'the Sea of Azov': [46.23, 36.06] },
  GermanyCW: {
    Rostock: [54.4, 12], Kiel: [54.6, 10.5], Wilhelmshaven: [53.95, 7.9],
    'the German Bight': [54.1, 7.6], 'the North Sea': [54.5, 6], 'the Baltic, off Ustka': [55, 16.5],
  },
  MarianaIslands: { 'Apra Harbor': [13.45, 144.5], Saipan: [15.2, 145.66], 'the north of Pagan': [18.5, 145.8], 'the west': [16, 144] },
  MarianaIslandsWWII: { 'Apra Harbor': [13.45, 144.5], Tinian: [15, 145.55], 'the west': [16, 144] },
  Normandy: { Cherbourg: [49.8, -1.65], 'the Seine bay': [49.55, -0.5], Brighton: [50.6, -0.1], 'the middle of the Channel': [50.1, -0.5] },
  PersianGulf: { Fujairah: [25.2, 56.6], Dubai: [25.45, 55.05], 'the middle of the Gulf': [26, 53.5], 'the Gulf of Oman': [24.6, 58.5] },
  Syria: { Latakia: [35.5, 35.5], 'the south of Cyprus': [34.4, 33], Haifa: [32.9, 34.7] },
};
const BEYOND_TILES = { Caucasus: 1, GermanyCW: 3, MarianaIslands: 1, MarianaIslandsWWII: 1, Normandy: 0, PersianGulf: 0, Syria: 0 };
const known = new Map();
/** A map as the page opens it, and as its file says it. */
async function both(theatre) {
  const bytes = bytesOf(`data/terrain/${index[theatre].file}`);
  if (!known.has(theatre)) known.set(theatre, { terrain: await openTerrain(bytes, tables), file: await openTerrain(bytes) });
  return known.get(theatre);
}

test('every map with a terrain file has its open sea, but Nevada, that has no coast', () => {
  assert.deepEqual([...Object.keys(seas), 'Nevada'].sort(), Object.keys(index).sort());
  assert.ok(Object.keys(seas).every((theatre) => !Object.hasOwn(tables.bareMaps.maps, theatre)));
});

for (const [theatre, places] of Object.entries(OFF)) {
  test(`${theatre}: a ship is placed off its ports, and where the tiles of the map have stopped`, async () => {
    const { terrain, file } = await both(theatre);
    let beyond = 0;
    for (const [name, [lat, lon]] of Object.entries(places)) {
      const pos = fromLatLon(theatre, { lat, lon });
      const put = (ground) => runOperation({ state: blankMission(tables, { theatre }), terrain: ground, tables }, 'add_ships',
        { side: 'blue', country: 'USA', pos, units: [{ type: 'PERRY' }] });
      const { state, groupId } = put(terrain);
      assert.equal(groupById(state, groupId).category, 'ship', name);
      assert.deepEqual([terrain.ground(pos), terrain.slopeDeg(pos), terrain.altitudeM(pos), terrain.freeShare(pos, 300)],
        ['water', terrain.slopeStepsDeg[0], 0, 0], name);
      assert.equal(terrain.roads.nearest(pos), null, name);
      assert.equal(terrain.isSeaBeyond(pos), file.ground(pos) !== 'water', name);
      if (file.ground(pos) === 'water') continue;
      beyond++;
      assert.throws(() => put(file), { code: 'BAD_GROUND' }, `${name}: the file alone does not know it`);
    }
    assert.equal(beyond, BEYOND_TILES[theatre]);
  });

  test(`${theatre}: the open sea is water or an island that the tiles know, and nothing else has changed`, async () => {
    const { terrain, file } = await both(theatre), sea = readSquares(seas[theatre]), { minX, maxX, minY, maxY } = file.bounds;
    const wrong = [];
    for (let x = minX + 50; x < maxX; x += 500) for (let y = minY + 50; y < maxY; y += 500) {
      const p = { x, y }, [was, is] = [file, terrain].map((one) => [one.ground(p), one.slopeDeg(p), one.altitudeM(p)]);
      const isOpenSea = sea.at(p) === 'water', isUnknown = was[0] === 'free' && was[1] === UNKNOWN_DEG;
      if (isOpenSea && isUnknown) {
        // a cliff of an island would be as steep, and higher than the sea
        if (was[2] || is.join() !== `water,${file.slopeStepsDeg[0]},0`) wrong.push([p, was, is]);
      } else if (is.join() !== was.join()) wrong.push([p, was, is]);
    }
    assert.deepEqual(wrong.slice(0, 5), []);
  });
}

test('the page tells where that sea comes from, when it is not DCS', async () => {
  const told = async (theatre) => (await both(theatre)).terrain.sources.filter((source) => source.startsWith('Open sea: '));
  assert.deepEqual([await told('GermanyCW'), await told('Caucasus'), await told('Syria')].map((all) => all.length), [1, 1, 0]);
});
