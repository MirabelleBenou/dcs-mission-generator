/** The wind that a ship makes for those who land on it: that of the sea and that of its own way. */
import { headingTo, normalDeg, offset } from './geo.js';
import { landOnLeg } from './ground.js';
import { shipInfo } from './hulls.js';
import { weather } from './views.js';
import { windAt } from './wind.js';

/** Twenty-five knots down the deck: what a carrier looks for. */
export const WANTED_KMH = 46;
/** What a ship keeps to steer, and how far it goes into the wind, the longest way first. */
const SLOWEST_KMH = 9;
const LEGS_M = [80000, 60000, 40000, 30000, 20000, 10000, 5000];
const LONGEST_M = 40000; // an hour or so
/** Less than this is no wind. */
export const CALM_KMH = 1;
/** A deck that is turned this little from the wind is into it. */
const INTO_WIND_DEG = 10;
const radians = (deg) => (deg * Math.PI) / 180;

/** The wind ten metres above the sea, or null when DCS makes it as it goes. @returns {{ fromDeg: number, speedKmh: number } | null} */
export function windAtSea(state) {
  const { dynamic, winds } = weather(state);
  return dynamic ? null : windAt(winds, 0);
}

/**
 * The wind on the deck of a ship as it leaves its start.
 * @param {object} state
 * @param {import('./views.js').GroupView} group  a group of ships
 * @returns {{ headingDeg: number, speedKmh: number, wind: { fromDeg: number, speedKmh: number }, alongKmh: number, acrossKmh: number,
 *   isIntoWind: boolean } | null}  `alongKmh`: down the deck, its own way counted; `acrossKmh`: from the right when it is over zero
 */
export function windOnDeck(state, { route, headingDeg }) {
  const wind = windAtSea(state);
  if (!wind) return null;
  const [start, next] = route,
    speedKmh = next ? next.speedKmh : 0,
    heading = next ? headingTo(start, next) : headingDeg,
    off = radians(wind.fromDeg - heading);
  const isIntoWind = wind.speedKmh < CALM_KMH || Math.abs(((wind.fromDeg - heading + 540) % 360) - 180) <= INTO_WIND_DEG;
  return {
    headingDeg: heading,
    speedKmh,
    wind,
    alongKmh: speedKmh + wind.speedKmh * Math.cos(off),
    acrossKmh: wind.speedKmh * Math.sin(off),
    isIntoWind,
  };
}

/** How fast a type goes for the wind that one wants on its deck, no faster than it can. */
export const speedIntoWind = (tables, type, windKmh, wantedKmh = WANTED_KMH) =>
  Math.min(shipInfo(tables, type)?.maxKmh ?? WANTED_KMH, Math.max(SLOWEST_KMH, wantedKmh - windKmh));

/** The end of the longest straight leg that stays on the water, or null when there is no room at all. */
export function openLeg(terrain, from, headingDeg, longestM = LONGEST_M) {
  const ends = LEGS_M.filter((metres) => metres <= longestM).map((metres) => offset(from, normalDeg(headingDeg), metres));
  return ends.find((end) => terrain?.ground(end) !== 'outside' && !landOnLeg(terrain, from, end)) ?? null;
}
