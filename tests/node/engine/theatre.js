/** A real map, opened once for all the tests that need it: Syria, or the theatre that MG_THEATRE names. What they ask holds on any. */
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { standsFor } from '../../../src/core/stands.js';
import { GENRES } from '../../../src/engine/genres.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { THEATRE, blank, tables } from './mission_kit.js';

const FOLDER = 'data/terrain/';
const { file } = JSON.parse(readFileSync(`${FOLDER}index.json`, 'utf8'))[THEATRE];

export const terrain = await openTerrain(new Uint8Array(readFileSync(FOLDER + file)), tables);
const standsOf = ({ id }, category, type) => standsFor({ state: blank(), terrain, tables }, id, category, type).length;
/** The airfields where any flight of the tests finds its stands. */
export const largeBases = terrain.airfields.filter((a) => a.runways.length && standsOf(a, 'helicopter', 'Mi-24P') >= 12
  && standsOf(a, 'plane', 'F-4E-45MC') >= 12);
/** Of each map: a place far from all that is drawn, the airfield of an enemy that helicopters of ours can reach, and one of ours. */
export const { far, theirs, ours } = {
  Syria: { far: { x: 41234, y: 398765 }, theirs: 'Hama', ours: 'Bassel Al-Assad' },
  GermanyCW: { far: { x: -160000, y: -270000 }, theirs: 'Hasselfelde', ours: 'Fulda' },
  PersianGulf: { far: { x: -300000, y: -60000 }, theirs: 'Al Ain Intl', ours: 'Al Minhad AFB' },
  Nevada: { far: { x: -150000, y: 60000 }, theirs: 'Groom Lake', ours: 'Creech' },
  Normandy: { far: { x: 100000, y: 140000 }, theirs: 'Creil', ours: 'Saint-Andre-de-lEure' },
  MarianaIslands: { far: { x: 7000, y: -2000 }, theirs: 'Saipan Intl', ours: 'Tinian Intl' },
  MarianaIslandsWWII: { far: { x: 7000, y: -2000 }, theirs: 'Kobler', ours: 'Ushi' },
  Caucasus: { far: { x: 60000, y: 900000 }, theirs: 'Sukhumi-Babushara', ours: 'Senaki-Kolkhi' },
}[THEATRE];

/** The genres that find a place on this map wherever they look: on islands, the others want more open ground, or a longer road. */
export const genresAnywhere = terrain.islands ? ['strike', 'airDefence', 'transport'] : Object.keys(GENRES);

/** What has to have a sea cannot be asked of a map that has none: the test says so, and is skipped. */
export const seaTest = (name, run) => test(name, { skip: THEATRE === 'Nevada' && `${THEATRE} has no sea` }, run);

/** The same map, with its airfields changed one by one: for what they all have on one map, and only some on another. */
export function withAirfields(change) {
  const airfields = terrain.airfields.map(change);
  const read = (map, key) => (key === 'airfields' ? airfields : typeof map[key] === 'function' ? map[key].bind(map) : map[key]);
  return new Proxy(terrain, { get: read });
}

const [RING_M, ROOM_M] = [250, 70];
const around = (p, metres) => Array.from({ length: 12 }, (_, i) => i * Math.PI / 6)
  .map((a) => ({ x: Math.round(p.x + metres * Math.cos(a)), y: Math.round(p.y + metres * Math.sin(a)) }));
const isClear = (p) => [p, ...around(p, ROOM_M)].every((q) => terrain.ground(q) === 'free' && terrain.slopeDeg(q) <= 10);
/** The nearest place to this one where a few vehicles stand: what a test puts there has no wood, no water and no house under it. */
export function clearNear(place) {
  for (let metres = 0; metres < 30000; metres += RING_M) {
    const found = (metres ? around(place, metres) : [place]).find(isClear);
    if (found) return found;
  }
  throw new Error(`nothing is clear around ${place.x}, ${place.y}`);
}
