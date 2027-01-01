/**
 * Who speaks where, when several flights work together: a frequency for each, and one that all the players can hear. They come from how
 * many flights there are and from the place of each, and not from the seed: players know them from one mission to the next, and whoever
 * reads them learns nothing of the draw.
 */

import { radiosOf } from '../core/equipment.js';
import { typeInfo } from '../core/tables.js';
import { placeIn } from '../core/team-radio.js';
import { createRandom, pick as pickOne } from './random.js';

/** Where nobody else speaks: past the towers of the map, and away from the two of distress. In MHz, the band of most aircraft first. */
const POOLS = [{ from: 262, to: 398, step: 0.5 }, { from: 125, to: 148, step: 0.25 }];
const APART_MHZ = 1;
/** What is counted on for an aircraft whose bands the table does not know. */
const USUAL_BANDS = [[118, 148]];
const OWN_STEP_MHZ = 0.1;

const bandsOf = ({ category, type }, tables) => {
  const known = typeInfo(tables, category, type)?.bandsMhz ?? [];
  return known.length ? known : USUAL_BANDS;
};
/** The first radios had a few megahertz of their own. */
const ownSteps = (flight, tables) => bandsOf(flight, tables).map(([from, to]) => ({ from, to, step: OWN_STEP_MHZ }));
const stepsIn = ({ from, to, step }) => Array.from({ length: Math.floor((to - from) / step) + 1 },
  (_, i) => Math.round((from + i * step) * 1000) / 1000);
const isStepOf = (mhz) => (steps) => stepsIn(steps).some((one) => Math.abs(one - mhz) < 0.0005);

/**
 * @param {{ slot: string, type: string, category: string, crew: string, group?: object, isRetuned?: boolean,
 *   isChosen?: boolean }[]} flights one that was there keeps its own, unless it is to have another; `isChosen`: its own is that of its
 *   author, and stays all the same
 * @param {{ tables: object, taken: number[], sharedMhz?: number|null, randomOf?: (rank: number) => () => number }} context taken: those
 *   that the mission uses already; sharedMhz: the one that the players who were there share, and that the others join
 * @returns {{ commonMhz: number|null, bySlot: Record<string, number> }} commonMhz: null for one flight of players alone, since the AI
 *   hears its own frequency and no other, and when no frequency is in the radios of all of them
 */
export function tuneTeam(flights, { tables, taken, sharedMhz = null,
  randomOf = (rank) => createRandom('frequency', flights.length, rank) }) {
  const used = [...taken], isFree = (mhz) => used.every((other) => Math.abs(other - mhz) >= APART_MHZ);
  const hears = (mhz) => (f) => bandsOf(f, tables).some(([low, high]) => mhz >= low && mhz <= high);
  const pick = (those, rank) => {
    for (const steps of [...POOLS, ...(those.length > 1 ? [] : ownSteps(those[0], tables))]) {
      const free = stepsIn(steps).filter((mhz) => isFree(mhz) && those.every(hears(mhz)));
      if (!free.length) continue;
      const mhz = pickOne(randomOf(rank), free);
      used.push(mhz);
      return mhz;
    }
    return null;
  };
  const players = flights.filter(({ crew }) => crew === 'players');
  const joins = sharedMhz !== null && isFree(sharedMhz) && players.every(hears(sharedMhz));
  const commonMhz = players.length < 2 ? null : joins ? sharedMhz : pick(players, 0);
  if (joins && commonMhz) used.push(commonMhz);
  const own = flights.map((f, i) => [f.slot, f.group && (!f.isRetuned || f.isChosen) ? null : pick([f], i + 1)]);
  return { commonMhz, bySlot: Object.fromEntries(own.filter(([, mhz]) => mhz !== null)) };
}

/**
 * A frequency that no one of the mission has, for those who are there for the eye alone: one for all that hear it, and another for those
 * who do not. @param {{ category: string, type: string }[]} flights the types that come first choose first
 * @returns {(flight: { category: string, type: string }) => number|null}
 */
export function quietFrequencies(flights, { tables, taken, random }) {
  const used = [...taken], given = new Map(), hears = (flight, mhz) => bandsOf(flight, tables).some(([low, high]) => mhz >= low
    && mhz <= high);
  for (const flight of flights) {
    if (given.has(flight.type)) continue;
    const shared = [...given.values()].find((mhz) => mhz !== null && hears(flight, mhz));
    const free = shared ? [shared] : [...POOLS, ...ownSteps(flight, tables)].map(stepsIn)
      .map((steps) => steps.filter((mhz) => hears(flight, mhz) && used.every((other) => Math.abs(other - mhz) >= APART_MHZ)))
      .find((steps) => steps.length) ?? [];
    const mhz = free.length ? pickOne(random, free) : null;
    if (mhz !== null) used.push(mhz);
    given.set(flight.type, mhz);
  }
  return ({ type }) => given.get(type) ?? null;
}

/** Is it one of those that a draw may give to a flight of this type, or put in one of its channels for everybody? */
export function mayBeDrawn(mhz, flight, tables, { isShared = false } = {}) {
  const heard = POOLS.filter(({ from, to }) => bandsOf(flight, tables).some(([low, high]) => high >= from && low <= to));
  const its = heard.length ? heard.slice(0, isShared ? heard.length : 1) : ownSteps(flight, tables);
  return its.some(isStepOf(mhz));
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
