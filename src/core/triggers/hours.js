/** When things happen, as far as the routes say: who comes within a distance first, and who is still there when somebody comes later. */
import { distance, pathLength } from '../geo.js';
import { isAircraft } from '../kinds.js';
import { shareOf } from '../player-checks.js';
import { roadLegs } from '../route.js';
import { isForTheSky } from '../tasks.js';
import { entersAtS } from '../threats.js';

const MINUTE_S = 60;
/** The way of a convoy is looked at this often. */
const EVERY_M = 250;
/** Fighters that come later are worth it when somebody is there to meet them, for as long at least. */
const LEAST_TOGETHER_S = 5 * MINUTE_S;

/** Where somebody is on his way at an hour. A thing that stands still has a way of one point. */
function placeAt(way, hourS) {
  const next = way.findIndex(({ etaS }) => etaS >= hourS);
  if (next <= 0) return next ? way.at(-1) : way[0];
  const [a, b] = [way[next - 1], way[next]],
    share = (hourS - a.etaS) / (b.etaS - a.etaS);
  return { x: a.x + share * (b.x - a.x), y: a.y + share * (b.y - a.y) };
}

/**
 * The hour at which a flight first comes within a distance of a thing, which may be on its way too; Infinity when it never does. Seen from
 * the thing, the flight goes straight between two hours at which neither turns.
 */
export function meetsAtS({ route }, way, metres) {
  const turnsS = [...new Set([...route, ...way].map(({ etaS = 0 }) => etaS))].filter((hourS) => hourS <= route.at(-1).etaS);
  const seen = turnsS
    .sort((a, b) => a - b)
    .map((etaS) => {
      const [flight, thing] = [placeAt(route, etaS), placeAt(way, etaS)];
      return { x: flight.x - thing.x, y: flight.y - thing.y, etaS };
    });
  return entersAtS(seen, { x: 0, y: 0, reachM: metres });
}

/** How long after it appears a group is at its closest to a place. What drives is felt from where it appears. */
export function comesInS({ category, route }, place) {
  if (!isAircraft(category) || route.length < 2) return 0;
  const [start, ...points] = route;
  return Math.max(0, points.toSorted((a, b) => distance(a, place) - distance(b, place))[0].etaS - start.etaS);
}

/** How far from a place a group passes; Infinity when it goes nowhere. */
export function awayFromWay({ route }, place) {
  const legs = route.slice(1).map((b, i) => {
    const a = route[i],
      share = shareOf(a, b, place);
    return distance(place, { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share });
  });
  return Math.min(...legs);
}

/** The points of the way of a group, close to one another, each with the seconds that it takes to get there. */
function pointsOnWay({ route }, terrain) {
  const [start] = route,
    points = [{ x: start.x, y: start.y, afterS: 0 }];
  for (const { from, to, points: road } of roadLegs(route, terrain)) {
    const line = road ?? [route[from], route[to]],
      lengthM = pathLength(line),
      hourAt = (doneM) => route[from].etaS + ((route[to].etaS - route[from].etaS) * doneM) / (lengthM || 1) - start.etaS;
    let doneM = 0;
    for (const [i, b] of line.slice(1).entries()) {
      const a = line[i],
        legM = distance(a, b),
        steps = Math.max(1, Math.ceil(legM / EVERY_M));
      for (let k = 1; k <= steps; k++) {
        const share = k / steps;
        points.push({ x: a.x + share * (b.x - a.x), y: a.y + share * (b.y - a.y), afterS: hourAt(doneM + share * legM) });
      }
      doneM += legM;
    }
  }
  return points;
}

/**
 * Where a group that is about to appear has to do with somebody who passes: the first place of its way that he comes closest to, within a
 * distance; where it starts when he passes there, when it has no way, or when he passes nowhere near.
 * @param {import('../views.js').GroupView} group
 * @param {(place: { x: number, y: number }) => number} awayOf  how far from a place he passes
 * @returns {{ x: number, y: number, afterS: number }}  `afterS`: how long it takes to get there; 0 where it starts
 */
export function firstPassed(group, awayOf, metres, terrain = null) {
  const [start, ...way] = pointsOnWay(group, terrain);
  if (awayOf(start) <= metres) return start;
  let best = null;
  for (const place of way) {
    const away = awayOf(place);
    if (best && away > best.away) break;
    if (away <= metres) best = { ...place, away };
  }
  return best ? { x: best.x, y: best.y, afterS: best.afterS } : start;
}

/** Can this group meet fighters? Those who are there for the sky, whoever flies them, and any plane of players; no helicopter. */
export const meetsFighters = ({ category, players, task }) => category === 'plane' && (players > 0 || isForTheSky(task));

/** Is somebody of the team there to meet fighters that come at this hour? */
export const isMet = ({ members }, hourS) =>
  members.some(
    ({ group, isOld, onStationS, untilS }) => !isOld && meetsFighters(group) && onStationS <= hourS && hourS + LEAST_TOGETHER_S <= untilS,
  );

/**
 * The hour at which fighters have to appear for the team to meet them, as close as can be to H; undefined when there is none.
 * @param {import('../team.js').Team} team
 * @param {import('../views.js').GroupView} called
 * @param {{ x: number, y: number }} place  what the mission is about
 */
export function hourToBeMet(team, called, place) {
  const comesS = comesInS(called, place),
    offS = (hourS) => Math.abs(hourS + comesS - team.atS);
  const firstMin = Math.max(1, Math.ceil(called.route[0].etaS / MINUTE_S)), // before its own hour, DCS may not let it come
    lastMin = Math.max(...team.members.map(({ untilS }) => untilS)) / MINUTE_S;
  const hours = [];
  for (let min = firstMin; min <= lastMin; min++) if (isMet(team, min * MINUTE_S + comesS)) hours.push(min * MINUTE_S);
  return hours.sort((a, b) => offS(a) - offS(b))[0];
}
