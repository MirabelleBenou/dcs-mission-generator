/**
 * The hours of a route that is told elsewhere than it is. With the true ones, or with the speed that somebody's hours made of a true leg,
 * whoever has a ruler finds the true point again. So one hour alone stays, to the minute, and the others are counted from it along the
 * route that is told, at the speeds of the mission.
 */
import { distance } from '../core/geo.js';

const MINUTE_S = 60;
/** A speed that comes out of a true leg and its hours is told to this: to the metre, it would give the leg back. */
const ROUND_KMH = 10;
/** A leg is flown at the speed that its hours make when it is as long as this says, but for so much of it. */
const SAME_LEG = 0.01;
const SAME_S = 2;

const toMinutes = (seconds) => Math.round(seconds / MINUTE_S) * MINUTE_S;
const isSame = (a, b) => a.x === b.x && a.y === b.y;
const fliesS = (from, to) => (to.speedKmh > 0 ? (distance(from, to) / 1000 / to.speedKmh) * 3600 : 0);

function speedTold(route, told, i) {
  const [from, to] = [route[i - 1], route[i]],
    { speedKmh, isTimed, isPaced } = to;
  if (!i || !isTimed || isPaced || (isSame(from, told[i - 1]) && isSame(to, told[i]))) return speedKmh;
  const metres = distance(from, to),
    isMade = Math.abs((speedKmh / 3.6) * (to.etaS - from.etaS) - metres) <= metres * SAME_LEG;
  return isMade ? Math.max(ROUND_KMH, Math.round(speedKmh / ROUND_KMH) * ROUND_KMH) : speedKmh;
}

/**
 * @param {import('./flights.js').RoutePoint[]} route  as the mission has it, at the hours of its flight
 * @param {import('./flights.js').RoutePoint[]} told  the same points, where they are told
 * @param {{ startS: number, at: number | undefined }} hour  `startS`: that of the mission; `at`: the point whose hour stays, none when the
 *   route has no hours
 * @returns {import('./flights.js').RoutePoint[]} those that are told, with their hours and their speeds
 */
export function withToldHours(route, told, { startS, at }) {
  const paced = told.map((point, i) => ({ ...point, speedKmh: speedTold(route, told, i) }));
  if (at === undefined) return paced;
  // what he waits on the way, to the minute: to the second, it would give the true leg back
  const tookS = (i) => {
    const waitsS = toMinutes(route[i].etaS - route[i - 1].etaS - fliesS(route[i - 1], { ...route[i], speedKmh: paced[i].speedKmh }));
    return Math.max(0, fliesS(paced[i - 1], paced[i]) + waitsS);
  };
  const hours = paced.map(({ etaS }) => etaS);
  hours[at] = toMinute(startS, route[at].etaS);
  for (let i = at - 1; i > 0; i--) hours[i] = Math.max(hours[0], hours[i + 1] - tookS(i + 1));
  for (let i = at + 1; i < hours.length; i++) hours[i] = hours[i - 1] + tookS(i);
  return paced.map((point, i) => ({ ...point, etaS: Math.round(hours[i]) }));
}

/** An hour of the mission, to the minute of the clock. */
export const toMinute = (startS, seconds) => toMinutes(startS + seconds) - startS;

/**
 * The hours of a flight of a team, by its route that is told: the ones that « who does what » says.
 * @template {{ startS: number, takeOffS: number, onStationS: number, untilS: number, atS: number | null, key: number | null }} Member
 * @param {Member} member
 * @param {{ route: object[], told: object[], startS: number }} way  the same points in both, each at its hour
 * @returns {Member}
 */
export function memberTold(member, { route, told, startS }) {
  const { key, takeOffS } = member,
    minute = (seconds) => toMinute(startS, seconds),
    hour = member.atS ?? member.onStationS,
    overS = key === null ? minute(hour) : told[key].etaS,
    onStationS = overS + toMinutes(member.onStationS - hour);
  const leavesS = ([start, first], from = start) => (first ? first.etaS - fliesS(from, first) : start.etaS),
    home = route.at(-1),
    middle = route[0].leavesId !== undefined && route[0].leavesId === home.baseId ? home : route[0],
    // the mission counts from the middle of an airfield that he comes back to, and the files from the stand that they give: that is no wait
    waitedS = toMinutes(takeOffS - leavesS(route, middle)),
    offS = Math.min(onStationS, Math.max(0, Math.round(leavesS(told) + waitedS)));
  const left = route.findIndex(({ etaS }, i) => i >= (key ?? Infinity) && Math.abs(etaS - member.untilS) <= SAME_S);
  return {
    ...member,
    startS: Math.max(0, offS - toMinutes(takeOffS - member.startS)),
    takeOffS: offS,
    onStationS,
    untilS: Math.max(onStationS, left < 0 ? minute(member.untilS) : told[left].etaS),
    atS: member.atS === null ? null : overS,
  };
}
