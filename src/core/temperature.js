/**
 * DCS brings the temperature of a mission back within bounds that depend on the map and on the season. Those of Syria were read in DCS
 * 2.9.32.30490 on 31 December 2026 (a winter date: 8, 12 and -10 °C set, 20, 20 and 5 read; 25 and 20 kept). Those of the other maps have
 * not been read.
 */
const WINTER = { minimum: 5, maximum: 30 },
  SUMMER = { minimum: 20, maximum: 50 },
  BETWEEN = { minimum: 10, maximum: 40 };

/** By map, the bounds of each month, January first. */
const BY_MONTH = {
  Syria: [WINTER, WINTER, BETWEEN, BETWEEN, BETWEEN, SUMMER, SUMMER, SUMMER, BETWEEN, BETWEEN, BETWEEN, WINTER],
};

/** @param {string} date  « 2026-12-31 » @returns {{ minimum: number, maximum: number } | null}  null where nobody has read them */
export const temperatureBounds = (theatre, date) => BY_MONTH[theatre]?.[Number(date.slice(5, 7)) - 1] ?? null;
