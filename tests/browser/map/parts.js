/** What the tests of the map need inside the page, that the page does not hand out: a terrain from the bytes of its file. */
import { openTerrain } from '../../../src/terrain/terrain.js';

globalThis.openTerrain = openTerrain;
