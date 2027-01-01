/**
 * DCS brings the temperature of a mission back within bounds that depend on the map and on the season. These were read in DCS 2.9.32.30490 at
 * the end of 2026, and tried: in summer in Germany, 45 °C set and 39.9 read; in winter in the Caucasus, -20 set and -12.5 read. Those of the
 * other maps have not been read.
 */
const SEASONS = {
  Syria: { winter: [5, 30], spring: [10, 40], summer: [20, 50], autumn: [10, 40] },
  GermanyCW: { winter: [-30, 20], spring: [-15, 30], summer: [0, 40], autumn: [-15, 30] },
  Caucasus: { winter: [-12.4, 10.4], spring: [-3.1, 23.2], summer: [8.4, 50], autumn: [-6.6, 26.5] },
};
const IN_ORDER = ['winter', 'spring', 'summer', 'autumn'];

/** @param {string} date  « 2026-12-31 » @returns {{ minimum: number, maximum: number } | null}  null where nobody has read them */
export function temperatureBounds(theatre, date) {
  const month = Number(date.slice(5, 7)), bounds = SEASONS[theatre]?.[IN_ORDER[Math.floor((month % 12) / 3)]];
  return bounds ? { minimum: bounds[0], maximum: bounds[1] } : null;
}
