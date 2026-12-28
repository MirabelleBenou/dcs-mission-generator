/**
 * When the sun rises and sets, by the clock of the mission. The equations are those of the solar calculator of the NOAA, good to a minute
 * or two at our latitudes; DCS has its own, which its editor shows.
 */

const RADIANS = Math.PI / 180;
const DAY_S = 86400,
  NOON_S = DAY_S / 2;
/** The upper edge of the sun touches the horizon, and the air lifts it: 50 minutes of arc below. */
const HORIZON_DEG = 90.833;
const J2000_MS = Date.UTC(2000, 0, 1, 12),
  CENTURY_MS = 36525 * DAY_S * 1000;

const sin = (deg) => Math.sin(deg * RADIANS),
  cos = (deg) => Math.cos(deg * RADIANS);
const seconds = (value) => ((Math.round(value) % DAY_S) + DAY_S) % DAY_S;

/** Where the sun is on its way: its declination, and how far its noon is ahead of that of the clock. */
function sunOf(ms) {
  const t = (ms - J2000_MS) / CENTURY_MS,
    longitude = 280.46646 + t * (36000.76983 + t * 0.0003032),
    anomaly = 357.52911 + t * (35999.05029 - t * 0.0001537),
    eccentricity = 0.016708634 - t * (0.000042037 + t * 0.0000001267);
  const centre =
    sin(anomaly) * (1.914602 - t * (0.004817 + t * 0.000014)) + sin(2 * anomaly) * (0.019993 - t * 0.000101) + sin(3 * anomaly) * 0.000289;
  const node = 125.04 - 1934.136 * t,
    apparent = longitude + centre - 0.00569 - 0.00478 * sin(node),
    tilt = 23.4392911 - t * 0.0130042 + 0.00256 * cos(node);
  const y = Math.tan((tilt / 2) * RADIANS) ** 2;
  const ahead =
    y * sin(2 * longitude) -
    2 * eccentricity * sin(anomaly) +
    4 * eccentricity * y * sin(anomaly) * cos(2 * longitude) -
    0.5 * y * y * sin(4 * longitude) -
    1.25 * eccentricity ** 2 * sin(2 * anomaly);
  return { declination: Math.asin(sin(tilt) * sin(apparent)) / RADIANS, aheadS: (ahead / RADIANS) * 240 };
}

/**
 * @param {{ date: string, lat: number, lon: number, utcOffsetH: number }} when  « 1986-05-12 », a place in degrees, and how far its clock
 *   is ahead of UTC
 * @returns {{ riseS: number, setS: number } | { always: 'day' | 'night' }}  in seconds after midnight, by that clock
 */
export function sunTimes({ date, lat, lon, utcOffsetH }) {
  const noonOf = (aheadS) => NOON_S - lon * 240 - aheadS + utcOffsetH * 3600,
    midnight = Date.parse(`${date}T00:00:00Z`) - utcOffsetH * 3600000;
  const noon = noonOf(sunOf(midnight + NOON_S * 1000).aheadS),
    edge = (side) => edgeOf(side, { lat, noonOf, midnight, noon });
  const [rise, set] = [edge(-1), edge(1)];
  if (rise === null || set === null) return { always: sunOf(midnight + noon * 1000).declination * lat > 0 ? 'day' : 'night' };
  return { riseS: seconds(rise), setS: seconds(set) };
}

/** The hour of one of the two edges of the day, worked out again where the sun is at that hour; null when it does not come. */
function edgeOf(side, { lat, noonOf, midnight, noon }) {
  let at = noon;
  for (let i = 0; i < 3; i++) {
    const { declination, aheadS } = sunOf(midnight + at * 1000);
    const angle = (cos(HORIZON_DEG) - sin(lat) * sin(declination)) / (cos(lat) * cos(declination));
    if (Math.abs(angle) > 1) return null;
    at = noonOf(aheadS) + side * (Math.acos(angle) / RADIANS) * 240;
  }
  return at;
}

/** Is it night at this hour? @param {ReturnType<typeof sunTimes>} times @param {number} atS */
export function isNight(times, atS) {
  if (times.always) return times.always === 'night';
  const { riseS, setS } = times;
  return riseS < setS ? atS < riseS || atS > setS : atS > setS && atS < riseS;
}
