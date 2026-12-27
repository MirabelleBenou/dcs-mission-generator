/** The real map, opened once for all the tests that need it. */
import { readFileSync } from 'node:fs';
import { standsFor } from '../../../src/core/stands.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { blank, tables } from './mission_kit.js';

const FOLDER = 'data/terrain/';
const { Syria } = JSON.parse(readFileSync(`${FOLDER}index.json`, 'utf8'));

export const syria = await openTerrain(new Uint8Array(readFileSync(FOLDER + Syria.file)));
const standsOf = ({ id }, category, type) => standsFor({ state: blank(), terrain: syria, tables }, id, category, type).length;
/** The airfields where any flight of the tests finds its stands. */
export const largeBases = syria.airfields.filter((a) => a.runways.length && standsOf(a, 'helicopter', 'Mi-24P') >= 12
  && standsOf(a, 'plane', 'F-4E-45MC') >= 12);
