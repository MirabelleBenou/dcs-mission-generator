/** Syria, for the tests that follow one drawn mission of that map to the second. Those that hold on any map take `theatre.js`. */
import { readFileSync } from 'node:fs';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { tables } from './mission_kit.js';

const FOLDER = 'data/terrain/';

const { file } = JSON.parse(readFileSync(`${FOLDER}index.json`, 'utf8')).Syria;

export const syria = await openTerrain(new Uint8Array(readFileSync(FOLDER + file)), tables);
