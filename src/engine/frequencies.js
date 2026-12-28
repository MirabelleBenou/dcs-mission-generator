/**
 * Who speaks where, when several flights work together: a frequency for each, and one that all of them can hear. They come from how many
 * flights there are and from the place of each, and not from the seed: players know them from one mission to the next, and whoever reads
 * them learns nothing of the draw.
 */

import { radiosOf } from '../core/equipment.js';
import { typeInfo } from '../core/tables.js';
import { createRandom, pick as pickOne } from './random.js';

/** Where nobody else speaks: past the towers of the map, and away from the two of distress. In MHz, the band of most aircraft first. */
const POOLS = [{ from: 262, to: 398, step: 0.5 }, { from: 125, to: 148, step: 0.25 }];
/** Two that are closer than this are heard one over the other. */
const APART_MHZ = 1;
/** Around what DCS gives to an aircraft whose radios our tables do not know. */
const USUAL_BANDS = [[118, 148]];
const OWN_STEP_MHZ = 0.1;

/** What `tuning` says, in the notes of a draw, of a flight whose frequency follows this rule: that of an older draw tells its seed. */
export const BY_RANK = 'rank';

/**
 * @param {{ slot: string, type: string, category: string, group?: object, isRetuned?: boolean }[]} flights one that was there keeps its
 *   own, unless it is to have another
 * @param {{ tables: object, taken: number[], shared?: number }} context taken: those that the mission uses already; shared: the one that
 *   they have in common already
 * @returns {{ commonMhz: number|null, bySlot: Record<string, number> }} commonMhz: null when no frequency is in the radios of all of them
 */
export function tuneTeam(flights, { tables, taken, shared }) {
  const used = [...taken];
  const bandsOf = ({ category, type }) => {
    const known = typeInfo(tables, category, type)?.bandsMhz ?? [];
    return known.length ? known : USUAL_BANDS;
  };
  const hears = (mhz) => (f) => bandsOf(f).some(([low, high]) => mhz >= low && mhz <= high);
  const pick = (those, rank) => {
    // the first radios had a few megahertz of their own
    const own = those.length > 1 ? [] : bandsOf(those[0]).map(([from, to]) => ({ from, to, step: OWN_STEP_MHZ }));
    for (const { from, to, step } of [...POOLS, ...own]) {
      const free = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => Math.round((from + i * step) * 1000) / 1000)
        .filter((mhz) => used.every((other) => Math.abs(other - mhz) >= APART_MHZ) && those.every(hears(mhz)));
      if (!free.length) continue;
      const mhz = pickOne(createRandom('frequency', flights.length, rank), free);
      used.push(mhz);
      return mhz;
    }
    return null;
  };
  const commonMhz = shared ?? (flights.length > 1 ? pick(flights, 0) : null);
  const own = flights.map((f, i) => [f.slot, f.group && !f.isRetuned ? null : pick([f], i + 1)]).filter(([, mhz]) => mhz !== null);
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
