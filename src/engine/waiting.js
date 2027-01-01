/**
 * Two forces that wait for the players: both are asleep, out of range of each other, until an aircraft comes near. So nobody finds a
 * graveyard because he started his engines late, and nobody waits over an empty field because he was quick. From then on the time counts:
 * the force that comes needs some minutes to be in range, and in DCS the weaker one does not stand for two under fire.
 */

import { distance } from '../core/geo.js';
import { samplesOf } from './geometry.js';
import { COME_AFTER } from './hours.js';

/** The players are over the objective so long before the first shot, when the force that comes takes long enough for it. */
const THERE_BEFORE_S = 2 * 60;
/** Two forces that are in range of each other as they wake, or nearly, do so this long before somebody is there: they fire at once. */
const LEAST_LEAD_S = 60;
/** And never sooner than that by more than this: a minute and a half, but for what the hours of the file are rounded by. */
const SOONER_AT_MOST_S = 28;
/**
 * The distance at which they wake: a round number, never so near that one is over them already, nor so far that it is our own base, or a
 * tanker that is at home. Those that fire at once wait until one is nearer, but not so near that he is there without waking them. One who
 * comes by the side of the force that stands is near it long before he is over the objective: the distance is then cut `fineStep` by
 * `fineStep`, and his way still goes `pastGoalM` inside it.
 */
const WAKE_M = { least: 4000, leastInRange: 2000, pastGoalM: 250, most: 60000, step: 500, fineStep: 100, shareOfWay: 0.8 };
/** How near the planes that open the way for others come to what they strike beside the objective: they are remembered from there. */
const OTHERS_WITHIN_M = 15000;
const LOOK_EVERY_M = 250;
const CLOSE_LOOK_M = 25;
const AIRCRAFT = ['plane', 'helicopter'];

/**
 * How long before the players are over the objective the two forces wake.
 * @param {number} drivesS until the first shot, once awake
 * @param {{ starts: string, minutes?: number }} [fight] what the order asks: first shots so many minutes before the players
 */
export const wakesBeforeS = (drivesS, fight) => (fight?.starts === 'before' ? drivesS + fight.minutes * 60
  : Math.max(LEAST_LEAD_S, drivesS - THERE_BEFORE_S));

/**
 * At what distance of the force that stands they wake, for whom, and so the hour of the first shot.
 * @param {object} world
 * @param {object} scene with its `story`
 * @param {object[]} flights with their routes and their hours
 * @returns {object} the scene, whose contact `waits`: { drivesS, distanceM, around, slots, later, opensS, shotsAfterS, isInRange }.
 *   `around`: which of the two its zone is around, `friends` or `enemy`; `slots`: the flights that are watched, or null for any aircraft of
 *   the side; `later`: { slots, afterS, withinM }, the planes of players that open the way for them: too early and too fast for the others,
 *   so that they have come only counts from the hour at which these should be there; `opensS`: the first shot, from when they wake;
 *   `shotsAfterS`: the same from the first flight over the objective, less than nothing when it is before; `isInRange`: nobody has to come
 *   to the other to fire, and they wake as the players arrive
 */
export function withWake(world, scene, flights) {
  const { objective, story: { contact } } = scene;
  if (!contact?.waits) return scene;
  const { fight } = world.order, { drivesS } = contact.waits, firesAtOnce = drivesS < LEAST_LEAD_S;
  const isInRange = firesAtOnce && fight?.starts !== 'before';
  // around the one that does not move, and around the objective when neither does: the flights go there
  const around = contact.stance === 'advances' || !objective.advance ? 'enemy' : 'friends';
  const stands = around === 'enemy' ? objective : contact;
  const guests = flights.filter((f) => f.part === undefined || f.part === 'main'), leadS = wakesBeforeS(drivesS, fight);
  const ways = guests.map((flight) => wayBefore(flight, leadS)).filter(Boolean);
  const wantedM = ways.length ? Math.min(...ways.map((way) => nearestM(way, stands))) : leadS * world.players.kmh / 3.6;
  const homeM = Math.min(distance(scene.base, stands), ...ways.map(([start]) => distance(start, stands))) * WAKE_M.shareOfWay;
  const leastM = firesAtOnce ? Math.max(WAKE_M.leastInRange, roundUp(distance(objective, stands) + WAKE_M.pastGoalM)) : WAKE_M.least;
  const wholeM = Math.max(leastM, Math.floor(Math.min(wantedM, homeM, WAKE_M.most) / WAKE_M.step) * WAKE_M.step);
  const mostS = (isInRange ? LEAST_LEAD_S : leadS - drivesS) + SOONER_AT_MOST_S;
  const distanceM = firesAtOnce ? notTooSoon(guests, stands, wholeM, drivesS + mostS) : wholeM;
  const comesS = ways.length ? Math.min(...guests.map((flight) => entersS(flight, stands, distanceM))) : contact.atS - drivesS;
  const atS = Math.round(comesS + drivesS), slotsOf = (some) => some.map(({ slot }) => slot);
  const thereS = Math.min(...guests.map(hourOf));
  const others = flights.filter((f) => !guests.includes(f) && f.crew !== 'ai' && COME_AFTER.has(f.part));
  const waits = { drivesS, distanceM, around, slots: isAlone(world, flights, guests) ? null : slotsOf(guests),
    opensS: drivesS, shotsAfterS: guests.length ? Math.round(atS - thereS) : drivesS - leadS, ...(isInRange && { isInRange }),
    ...(guests.length && others.length && {
      later: { slots: slotsOf(others), afterS: Math.max(1, Math.round(thereS)), withinM: Math.max(OTHERS_WITHIN_M, distanceM) } }) };
  return { ...scene, story: { ...scene.story, contact: { ...contact, atS, waits } } };
}

/** The same distance, or less when somebody would wake them more than `mostS` before the first flight is over the objective. */
function notTooSoon(guests, stands, wholeM, mostS) {
  const ways = guests.filter((flight) => overAt(flight) > 0), thereS = Math.min(...guests.map(hourOf));
  const passesM = Math.max(...ways.map((flight) => nearestM(flight.route.points.slice(0, overAt(flight) + 1), stands)));
  const isTooSoon = (metres) => ways.some((flight) => thereS - entersS(flight, stands, metres, CLOSE_LOOK_M) > mostS);
  let metres = wholeM;
  while (isTooSoon(metres) && metres - WAKE_M.fineStep >= passesM + WAKE_M.pastGoalM) metres -= WAKE_M.fineStep;
  return metres;
}

/** When a flight is over the objective. */
const hourOf = ({ overS, hours }) => overS ?? hours?.onStationS ?? 0;

const roundUp = (metres) => Math.ceil(metres / WAKE_M.step) * WAKE_M.step;
const paceOf = ({ kmh }, point) => (point.kmh ?? kmh) / 3.6;
const overAt = ({ route: { points, key } }) => (key > 0 ? key : points.findIndex(({ name }) => name === 'OBJ'));

/** The way of a flight until so many seconds before it is over the objective; null for one that does not go there. */
function wayBefore(flight, leadS) {
  const { points } = flight.route, over = overAt(flight);
  if (over < 1) return null;
  const way = points.slice(0, over + 1);
  for (let i = over, leftM = leadS * paceOf(flight, points[i]); i > 0; i--) {
    const [from, to] = [way[i - 1], way[i]], legM = distance(from, to);
    if (leftM <= legM) return [...way.slice(0, i), { x: to.x + (from.x - to.x) * leftM / legM, y: to.y + (from.y - to.y) * leftM / legM }];
    leftM = (leftM - legM) / paceOf(flight, to) * paceOf(flight, from);
  }
  return [way[0]];
}

const nearestM = (way, place) => Math.min(...(way.length > 1 ? samplesOf(way, LOOK_EVERY_M) : way).map((p) => distance(p, place)));

/** When a flight is first so near to a place, by the hour at which it is over the objective. */
function entersS(flight, place, distanceM, everyM = LOOK_EVERY_M) {
  const { points } = flight.route, over = overAt(flight), atS = hourOf(flight);
  if (over < 1) return atS;
  const steps = points.slice(1, over + 1).flatMap((to, i) => samplesOf([points[i], to], everyM)
    .map((p, k, all) => ({ ...p, s: (k ? distance(all[k - 1], p) : 0) / paceOf(flight, to) })));
  const first = steps.findIndex((p) => distance(p, place) < distanceM);
  return first < 0 ? atS : atS - steps.slice(first + 1).reduce((sum, { s }) => sum + s, 0);
}

/** Does nobody of the side fly there but those whom the fight waits for? Any aircraft then wakes it, one that is added later too. */
function isAlone({ mission, order: { side } }, flights, guests) {
  const ours = new Set(flights.map(({ group }) => group?.id));
  const isOther = (g) => g.side === side && AIRCRAFT.includes(g.category) && !g.dead && !ours.has(g.id) && g.meta?.role !== 'support';
  return guests.length === flights.length && !mission.groups.some(isOther);
}
