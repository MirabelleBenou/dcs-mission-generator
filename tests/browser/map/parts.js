/**
 * What the tests of the map need inside the page, that the page does not hand out: a terrain from the bytes of its file, and the same one
 * with power lines, which the small terrain of the tests does not have.
 */
import { PowerLines } from '../../../src/terrain/power-lines.js';
import { inSteps } from '../../../src/terrain/steps.js';
import { openTerrain } from '../../../src/terrain/terrain.js';

globalThis.openTerrain = openTerrain;
globalThis.withPowerLines = async (terrain, lines) => Object.assign(terrain, {
  powerLines: await inSteps(PowerLines.of(lines, terrain.bounds, 56)),
});
