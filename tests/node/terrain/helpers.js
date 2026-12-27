import { readFileSync, readdirSync } from 'node:fs';
import { openTerrain } from '../../../src/terrain/terrain.js';

const root = new URL('../../../', import.meta.url);

/** The bytes of a file of the repository. */
export function bytesOf(path) {
  return new Uint8Array(readFileSync(new URL(path, root)));
}

/** The test terrain: the coast by Jablah, half fine roads and half main roads, one airfield. */
export const TEST_TERRAIN = 'tests/fixtures/terrain/jablah.mgt';

export function openTestTerrain() {
  return openTerrain(bytesOf(TEST_TERRAIN));
}

/** Numbers from 0 to 1, always the same for a seed. */
export function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A point drawn anywhere on a terrain. */
export function drawPoint(terrain, random) {
  const { minX, maxX, minY, maxY } = terrain.bounds;
  return { x: minX + random() * (maxX - minX), y: minY + random() * (maxY - minY) };
}

/** Every file with an extension under a directory outside the repository. */
export function filesUnder(directory, extension) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => `${entry.parentPath}/${entry.name}`).sort();
}

