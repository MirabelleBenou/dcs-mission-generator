/** A real map, opened once for all the tests that need it: Syria, or the theatre that MG_THEATRE names. What they ask holds on any. */
import { readFileSync } from 'node:fs';
import { standsFor } from '../../../src/core/stands.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { THEATRE, blank, tables } from './mission_kit.js';

const FOLDER = 'data/terrain/';
const { file } = JSON.parse(readFileSync(`${FOLDER}index.json`, 'utf8'))[THEATRE];

export const terrain = await openTerrain(new Uint8Array(readFileSync(FOLDER + file)));
const standsOf = ({ id }, category, type) => standsFor({ state: blank(), terrain, tables }, id, category, type).length;
/** The airfields where any flight of the tests finds its stands. */
export const largeBases = terrain.airfields.filter((a) => a.runways.length && standsOf(a, 'helicopter', 'Mi-24P') >= 12
  && standsOf(a, 'plane', 'F-4E-45MC') >= 12);
/** Of each map: a place far from all that is drawn, the airfield of an enemy that helicopters of ours can reach, and one of ours. */
export const { far, theirs, ours } = {
  Syria: { far: { x: 41234, y: 398765 }, theirs: 'Hama', ours: 'Bassel Al-Assad' },
  GermanyCW: { far: { x: -160000, y: -270000 }, theirs: 'Hasselfelde', ours: 'Fulda' },
  Caucasus: { far: { x: 60000, y: 900000 }, theirs: 'Sukhumi-Babushara', ours: 'Senaki-Kolkhi' },
}[THEATRE];
