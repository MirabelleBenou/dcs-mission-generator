/**
 * The power lines of DCS, where the terrain knows them: two Mi-24P of the AI died in one, and nobody fired. Where nothing is known, nothing
 * is said to be clear: `linesOf` is null, and whoever speaks says that he does not know.
 */

/**
 * The pylons are 56 m high: measured on those of Syria in DCS, to 4 m, on 1 January 2027, where every one is of the same kind. On another
 * map it is supposed, unless its file says it (`heightM` of the lines). So a line is crossed `crossM` above the ground, and nothing lands,
 * waits or is set down within `clearM` of one.
 */
export const LINE_M = { clearM: 150, crossM: 60, pylonM: 56 };

/** The lines of a map, or null where nobody knows them. @param {object | null} terrain */
export const linesOf = (terrain) => terrain?.powerLines ?? null;

/** How high the lines of a map are: `isMeasured` is false where it is only supposed, from those of Syria. */
export const pylonsOf = (lines) => ({ heightM: lines?.heightM ?? LINE_M.pylonM, isMeasured: Boolean(lines?.heightM) });

/** Is a line that we know so close to this point? @param {object | null} terrain @param {{ x: number, y: number }} point */
export const isNearLine = (terrain, point, withinM = LINE_M.clearM) => Boolean(linesOf(terrain)?.nearest(point, withinM));

/** Does this straight way pass under a line that we know? */
export const isUnderLine = (terrain, from, to) => Boolean(linesOf(terrain)?.crossings(from, to).length);

const IN_THE_AIR = ['turningPoint', 'flyOver'];
/** On the ground, on a base or on a pad: how high its route is there says nothing of the way to it. */
const isDown = ({ type = IN_THE_AIR[0], airbaseId = null, baseId = airbaseId, padUnitId = null }) => (
  baseId !== null || padUnitId !== null || !IN_THE_AIR.includes(type));

/** How high above the ground of a place a point of a route asks to be; null when nobody knows. */
function heightOver(terrain, { altM, altRef }, place) {
  if (altRef === 'AGL') return altM;
  const groundM = terrain.altitudeM?.(place) ?? null;
  return groundM === null ? null : altM - groundM;
}

/**
 * Where a route passes under a line, and how high above the ground there: as low as the lower of both ends of the leg, for DCS comes down
 * at once. An end that is on the ground does not count: an aircraft climbs as it leaves.
 * @param {object | null} terrain
 * @param {{ x: number, y: number, altM: number, altRef: 'AGL' | 'MSL', type?: string }[]} route  as in `GroupView`, or in a briefing
 * @returns {{ from: number, to: number, x: number, y: number, alongM: number, heightM: number }[]}  legs whose height nobody knows are
 *   left out
 */
export function crossingsOf(terrain, route) {
  const lines = linesOf(terrain);
  if (!lines) return [];
  return route.slice(1).flatMap((to, i) => {
    const from = route[i], flown = [from, to].filter((end) => !isDown(end));
    if (!flown.length) return [];
    return lines.crossings(from, to).map((place) => ({ from: i, to: i + 1, ...place,
      heightM: Math.min(...flown.map((end) => heightOver(terrain, end, place) ?? Infinity)) })).filter(({ heightM }) => heightM < Infinity);
  });
}

/** Of those, the ones that are lower than a line allows. */
export const lowCrossings = (terrain, route) => crossingsOf(terrain, route).filter(({ heightM }) => heightM < LINE_M.crossM);
