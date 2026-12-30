/** Who speaks where, when several flights work together: a frequency for each, and one that all the players can hear. */

import { radiosOf } from '../core/equipment.js';
import { typeInfo } from '../core/tables.js';
import { placeIn } from '../core/team-radio.js';

/** Where nobody else speaks: past the towers of the map, and away from the two of distress. In MHz, the band of most aircraft first. */
const POOLS = [{ from: 262, to: 398, step: 0.5 }, { from: 125, to: 148, step: 0.25 }];
/** Two that are closer than this are heard one over the other. */
const APART_MHZ = 1;
/** Around what DCS gives to an aircraft whose radios our tables do not know. */
const USUAL_BANDS = [[118, 148]];
const OWN_STEP_MHZ = 0.1;

/**
 * @param {() => number} random
 * @param {{ slot: string, type: string, category: string, crew: string, group?: object }[]} flights one that was there keeps its own
 * @param {{ tables: object, taken: number[], sharedMhz?: number|null }} context taken: those that the mission uses already; sharedMhz: the
 *   one that the players who were there share, and that the others join
 * @returns {{ commonMhz: number|null, bySlot: Record<string, number> }} commonMhz: null for one flight of players alone, since the AI
 *   hears its own frequency and no other, and when no frequency is in the radios of all of them
 */
export function tuneTeam(random, flights, { tables, taken, sharedMhz = null }) {
  const used = [...taken], isFree = (mhz) => used.every((other) => Math.abs(other - mhz) >= APART_MHZ);
  const bandsOf = ({ category, type }) => {
    const known = typeInfo(tables, category, type)?.bandsMhz ?? [];
    return known.length ? known : USUAL_BANDS;
  };
  const hears = (mhz) => (f) => bandsOf(f).some(([low, high]) => mhz >= low && mhz <= high);
  const pick = (those) => {
    // the first radios had a few megahertz of their own
    const own = those.length > 1 ? [] : bandsOf(those[0]).map(([from, to]) => ({ from, to, step: OWN_STEP_MHZ }));
    for (const { from, to, step } of [...POOLS, ...own]) {
      const free = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => Math.round((from + i * step) * 1000) / 1000)
        .filter((mhz) => isFree(mhz) && those.every(hears(mhz)));
      if (!free.length) continue;
      const mhz = free[Math.floor(random() * free.length)];
      used.push(mhz);
      return mhz;
    }
    return null;
  };
  const players = flights.filter(({ crew }) => crew === 'players');
  const joins = sharedMhz !== null && isFree(sharedMhz) && players.every(hears(sharedMhz));
  const commonMhz = players.length < 2 ? null : joins ? sharedMhz : pick(players);
  if (joins && commonMhz) used.push(commonMhz);
  const own = flights.filter((f) => !f.group).map((f) => [f.slot, pick([f])]).filter(([, mhz]) => mhz !== null);
  return { commonMhz, bySlot: Object.fromEntries(own) };
}

/**
 * The channels of the players: the first of a radio is that of their flight, the next one that of everybody. Where no radio has both, that
 * of everybody goes in the one that takes it, and the other follows the flight as DCS has it.
 * @returns {{ radio: number, channels: { channel: number, mhz: number }[] }|null} null when no radio of the type can be set to them
 */
export function channelsFor(type, { ownMhz, commonMhz }, tables) {
  const wanted = [ownMhz, commonMhz].filter((mhz) => mhz !== null && mhz !== undefined);
  const has = ({ bandsMhz }, mhz) => bandsMhz.some(([low, high]) => mhz >= low && mhz <= high);
  const isFit = (one) => Object.keys(one.channels).length > wanted.length && wanted.every((mhz) => has(one, mhz));
  const radios = radiosOf(tables, type), set = radios.find(isFit);
  if (set && wanted.length) return { radio: set.radio, channels: wanted.map((mhz, i) => ({ channel: i + 1, mhz })) };
  const place = wanted.includes(commonMhz)
    && placeIn(radios.map((one) => ({ ...one, channels: Object.keys(one.channels).map((key) => ({ channel: Number(key) })) })), commonMhz);
  return place ? { radio: place.radio, channels: [{ channel: place.channel, mhz: commonMhz }] } : null;
}
