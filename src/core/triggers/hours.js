/** When things happen, as far as the routes say: who comes within a distance first, and who is still there when somebody comes later. */
import { distance } from '../geo.js';
import { isAircraft } from '../kinds.js';
import { isForTheSky } from '../tasks.js';
import { entersAtS } from '../threats.js';

const MINUTE_S = 60;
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
