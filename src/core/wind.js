/**
 * The wind that DCS really blows, which is not the one of its settings. DCS takes the wind « at 10 m » for that of the sea: over a base
 * at 250 m it blows a third harder at 10 m, and twice as hard a few hundred metres above any ground.
 *
 * The law was measured in DCS by the VEAF (docs/whitepapers/dcs-wind-model of VEAF-Mission-Creation-Tools): 2.9.31, map of Syria, static
 * weather, more than five thousand points, within 0.0003 m/s. Only its numbers are taken here. A player had already found the exponent
 * near the ground in 2016 (forum.dcs.world/topic/151208). We have not measured it ourselves. The turbulence, the temperature and what
 * covers the ground change nothing.
 *
 * @typedef {{ fromDeg: number, speedKmh: number }} Wind
 * @typedef {{ altM: number, fromDeg: number, speedKmh: number }} Setting  as the weather of a mission has them, at 0, 2000 and 8000 m
 */
import { normalDeg } from './geo.js';

/** The free wind at the level of the sea, for a setting of 1 « at 10 m ». */
const SEA_GAIN = 45 ** 0.2;
/** Below this height the ground slows the wind down. */
const FREE_M = 500;
/** How the exponent of that slowing changes with the altitude, which counts up to 1500 m. */
const EXPONENT = [0.9957, -0.001844, 1.379e-6, -3.592e-10],
  EXPONENT_TOP_M = 1500;
const LEVELS_M = [0, 2000, 8000];
/** The height at which one says the wind of a base. */
export const MAST_M = 10;
/** Above a base where the wind of 2000 m counts for more than this, no setting of the ground makes the wind of the base. */
const MOST_OF_2000 = 0.5;

const toVector = ({ fromDeg, speedKmh }) => {
  const angle = (fromDeg * Math.PI) / 180;
  return { x: speedKmh * Math.cos(angle), y: speedKmh * Math.sin(angle) };
};
const toWind = ({ x, y }) => ({ fromDeg: normalDeg((Math.atan2(y, x) * 180) / Math.PI), speedKmh: Math.hypot(x, y) });
const times = ({ x, y }, k) => ({ x: x * k, y: y * k });
const plus = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });

/** What the ground leaves of the wind, at a height above it. */
function groundShare(groundM, heightM) {
  if (heightM >= FREE_M) return 1;
  if (heightM <= 0) return 0;
  const altM = Math.min(Math.max(groundM + heightM, 0), EXPONENT_TOP_M);
  return (heightM / FREE_M) ** (0.2 * EXPONENT.reduce((sum, factor, i) => sum + factor * altM ** i, 0));
}

/** The share of the upper of two levels, at an altitude between them: DCS goes from one vector to the other, it does not turn. */
function upperShare(altM, low, high) {
  return Math.exp(-(((altM - high) / ((high - low) / 2)) ** 4));
}

/** The free wind at an altitude, from those of the three levels. */
function freeWind([sea, middle, top], altM) {
  const [bottom, m2000, m8000] = LEVELS_M;
  if (altM <= bottom) return sea;
  if (altM >= m8000) return top;
  const [below, above, low, high] = altM <= m2000 ? [sea, middle, bottom, m2000] : [middle, top, m2000, m8000],
    share = upperShare(altM, low, high);
  return plus(times(below, 1 - share), times(above, share));
}

/**
 * The wind at a height above a ground.
 * @param {Setting[]} winds  the three settings, from the lowest
 * @param {number} groundM  the altitude of the ground
 * @param {number} [heightM]
 * @returns {Wind}
 */
export function windAt([low, middle, top], groundM, heightM = MAST_M) {
  const levels = [times(toVector(low), SEA_GAIN), toVector(middle), toVector(top)];
  return toWind(times(freeWind(levels, groundM + heightM), groundShare(groundM, heightM)));
}

/**
 * The setting « at 10 m » that gives a wind at 10 m above a base, or null on a high base, where DCS follows the wind of 2000 m.
 * @param {Wind} wanted
 * @param {Wind} at2000  the setting of 2000 m
 * @param {number} groundM
 * @returns {Wind | null}
 */
export function settingFor(wanted, at2000, groundM) {
  const [bottom, m2000] = LEVELS_M,
    share = upperShare(Math.min(Math.max(groundM + MAST_M, bottom), m2000), bottom, m2000);
  if (share > MOST_OF_2000) return null;
  const sea = times(plus(toVector(freeOver(wanted, groundM)), times(toVector(at2000), -share)), 1 / (1 - share));
  return toWind(times(sea, 1 / SEA_GAIN));
}

/** On a high base, the settings « at 10 m » and at 2000 m that give the wind together. @returns {[Wind, Wind]} */
export function settingsOver(wanted, groundM) {
  const free = freeOver(wanted, groundM);
  return [{ ...free, speedKmh: free.speedKmh / SEA_GAIN }, free];
}

/** The free wind that gives a wind at 10 m above a ground. */
function freeOver({ fromDeg, speedKmh }, groundM) {
  return { fromDeg, speedKmh: speedKmh / groundShare(groundM, MAST_M) };
}

/** The angle between two winds, from 0 to 180 degrees. */
export function turnBetween(a, b) {
  return Math.abs(normalDeg(a.fromDeg - b.fromDeg + 180) - 180);
}
