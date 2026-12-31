/** Everything that does not move in the view, around a point: the ground, its map, its buildings, its woods. */
import { hasGround } from '../../core/ground.js';
import { loadTables } from '../../core/tables.js';
import { pictureOfGround, reliefAround } from '../rp_ground.js';
import { inOneGo } from './breath.js';
import { buildingsAround } from './buildings.js';
import { AROUND_M, Ground, TABLE_M, heightSource, toDcs } from './ground.js';
import { MAP_PX, paintCountry, paintGround } from './picture.js';
import { plantTrees } from './trees.js';

const PATIENCE_MS = 10000;                     // past it, the view does without what has not come
const CORNER_M = TABLE_M / Math.SQRT2;         // from the centre of the table to its corners
const TOWN_STEP_M = 250;
const SEEN_M = 5000;                            // from a unit, the buildings that are further are lost in the haze

/**
 * @typedef {Object} ViewPlace
 * @property {{ x: number, y: number }} centre  in the frame of DCS
 * @property {Ground} ground
 * @property {import('./buildings.js').Building[]} buildings
 * @property {HTMLCanvasElement} picture
 * @property {number[]} country
 * @property {import('./trees.js').Tree[]} trees
 * @property {string[]} lacks  what the view does without: 'relief.coarse', 'relief.flat', 'map', 'buildings', 'homes'
 */

/**
 * @param {{ x: number, y: number }} centre
 * @param {Object|null} known  the terrain; one without its ground tells nothing here
 * @param {import('./breath.js').Breathe} [breathe]  when something moves meanwhile
 * @returns {Promise<ViewPlace>}
 */
export async function gatherPlace(centre, known, breathe = inOneGo) {
  const terrain = hasGround(known) ? known : null;
  const [relief, base] = await Promise.all([inTime(reliefAround(centre, AROUND_M)), inTime(pictureOfGround(centre, TABLE_M, MAP_PX))]);
  const ground = new Ground(heightSource({ centre, relief, terrain }));
  await breathe();
  const buildings = buildingsAround(terrain, loadTables().unitSizes.scenery, centre, ground, SEEN_M);
  const roads = terrain?.roads.near(centre, CORNER_M) ?? [];
  await breathe();
  const { picture, country, isWood } = await paintGround({ base, terrain, centre, buildings, roads }, breathe);
  await breathe();
  const lacks = [ground.quality !== 'fine' && `relief.${ground.quality}`, !base && 'map', terrain && missingBuildings(terrain, centre)]
    .filter(Boolean);
  return { centre, ground, buildings, picture, country, trees: plantTrees(isWood, TABLE_M), lacks };
}

/** The map of the country around the table, for whoever looks at it from a unit; null when it does not come. */
export async function gatherCountry(centre) {
  const base = await inTime(pictureOfGround(centre, AROUND_M, MAP_PX));
  return base && paintCountry(base);
}

function inTime(promise) {
  let timer;
  const late = new Promise(resolve => {
    timer = setTimeout(resolve, PATIENCE_MS, null);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * In a town: no building was read out of the fine zones; within them, only the large ones, one out of twenty in Homs (the map of DCS draws
 * the others too small to be read: data/terrain/README.md). At the edges of some maps, there is not even a road.
 */
function missingBuildings(terrain, centre) {
  const coverage = terrain.roads.coverage(centre);
  // at the edge of what is known, a road may still come on the table
  if (coverage === 'none') return terrain.roads.nearest(centre, TABLE_M) ? null : 'roads';
  const missing = coverage === 'fine' ? 'homes' : 'buildings';
  for (let x = -TABLE_M / 2; x <= TABLE_M / 2; x += TOWN_STEP_M) {
    for (let z = -TABLE_M / 2; z <= TABLE_M / 2; z += TOWN_STEP_M) {
      if (terrain.ground(toDcs(centre, { x, z })) === 'town') return missing;
    }
  }
  return null;
}
