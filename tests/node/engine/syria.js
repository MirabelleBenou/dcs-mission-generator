/** The real map, opened once for all the tests that need it. */
import { readFileSync } from 'node:fs';
import { openTerrain } from '../../../src/terrain/terrain.js';

const FOLDER = 'data/terrain/';
const { Syria } = JSON.parse(readFileSync(`${FOLDER}index.json`, 'utf8'));

export const syria = await openTerrain(new Uint8Array(readFileSync(FOLDER + Syria.file)));
/** The airfields where any flight of the tests finds its stands. */
export const largeBases = syria.airfields.filter((a) => a.runways.length && a.stands.filter((s) => s.plane && s.helicopter).length >= 12);
