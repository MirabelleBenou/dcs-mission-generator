/** Who speaks where, when several flights work together: a frequency for each, and one that all of them can hear. */

import { radiosOf } from '../core/equipment.js';
import { typeInfo } from '../core/tables.js';

/** Where nobody else speaks: past the towers of the map, and away from the two of distress. In MHz, the band of most aircraft first. */
const POOLS = [{ from: 262, to: 398, step: 0.5 }, { from: 125, to: 148, step: 0.25 }];
/** Two that are closer than this are heard one over the other. */
const APART_MHZ = 1;

/**
 * @param {() => number} random
 * @param {{ slot: string, type: string, category: string, group?: object }[]} flights one that was there keeps its own
 * @param {{ tables: object, taken: number[] }} context taken: those that the mission uses already
 * @returns {{ commonMhz: number|null, bySlot: Record<string, number> }} an aircraft whose radios our tables do not know keeps what DCS
 *   gives it
 */
export function tuneTeam(random, flights, { tables, taken }) {
  const used = [...taken];
  const bandsOf = ({ category, type }) => typeInfo(tables, category, type)?.bandsMhz ?? [];
  const known = flights.filter((f) => bandsOf(f).length);
  const hears = (mhz) => (f) => bandsOf(f).some(([low, high]) => mhz >= low && mhz <= high);
  const pick = (those) => {
    for (const { from, to, step } of POOLS) {
      const free = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step)
        .filter((mhz) => used.every((other) => Math.abs(other - mhz) >= APART_MHZ) && those.every(hears(mhz)));
      if (!free.length) continue;
      const mhz = free[Math.floor(random() * free.length)];
      used.push(mhz);
      return mhz;
    }
    return null;
  };
  const commonMhz = known.length > 1 ? pick(known) : null;
  const own = known.filter((f) => !f.group).map((f) => [f.slot, pick([f])]).filter(([, mhz]) => mhz !== null);
  return { commonMhz, bySlot: Object.fromEntries(own) };
}

/**
 * The channels of the players: the first of a radio is that of their flight, the next one that of everybody.
 * @returns {{ radio: number, channels: { channel: number, mhz: number }[] }|null} null when no radio of the type can be set to them
 */
export function channelsFor(type, { ownMhz, commonMhz }, tables) {
  const wanted = [ownMhz, commonMhz].filter((mhz) => mhz !== null && mhz !== undefined);
  const has = ({ bandsMhz }, mhz) => bandsMhz.some(([low, high]) => mhz >= low && mhz <= high);
  const isFit = (one) => Object.keys(one.channels).length > wanted.length && wanted.every((mhz) => has(one, mhz));
  const set = radiosOf(tables, type).find(isFit);
  return set && wanted.length ? { radio: set.radio, channels: wanted.map((mhz, i) => ({ channel: i + 1, mhz })) } : null;
}
