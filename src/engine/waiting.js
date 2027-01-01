/**
 * Two forces that wait for the players: both are asleep, out of range of each other, until an aircraft comes near. So nobody finds a
 * graveyard because he started his engines late, and nobody waits over an empty field because he was quick. From then on the time counts:
 * the force that comes needs some minutes to be in range, and in DCS the weaker one does not stand for two under fire.
 */

import { distance } from '../core/geo.js';
import { samplesOf } from './geometry.js';

/** The players are over the objective so long before the first shot, when the force that comes takes long enough for it. */
const THERE_BEFORE_S = 2 * 60;
/** Two forces that are in range of each other as they wake leave no more than this to whoever comes. */
const LEAST_LEAD_S = 60;
/**
 * The distance at which they wake: a round number, never so near that one is over them already, nor so far that it is our own base, or a
 * tanker that is at home.
 */
const WAKE_M = { least: 4000, most: 60000, step: 500, shareOfWay: 0.8 };
const LOOK_EVERY_M = 250;
const AIRCRAFT = ['plane', 'helicopter'];

/** How long before the players are over the objective the two forces wake. @param {number} drivesS until the first shot, once awake */
export const wakesBeforeS = (drivesS) => Math.max(LEAST_LEAD_S, drivesS - THERE_BEFORE_S);

/**
 * At what distance of the force that stands they wake, for whom, and so the hour of the first shot.
 * @param {object} world
 * @param {object} scene with its `story`
 * @param {object[]} flights with their routes and their hours
 * @returns {object} the scene, whose contact `waits`: { drivesS, distanceM, slots }, `slots` the flights that are watched, or null for any
 *   aircraft of the side
 */
export function withWake(world, scene, flights) {
  const { objective, story: { contact } } = scene;
  if (!contact?.waits) return scene;
  const { drivesS } = contact.waits, stands = contact.stance === 'advances' ? objective : contact;
  const guests = flights.filter((f) => f.part === undefined || f.part === 'main'), leadS = wakesBeforeS(drivesS);
  const ways = guests.map((flight) => wayBefore(flight, leadS)).filter(Boolean);
  const wantedM = ways.length ? Math.min(...ways.map((way) => nearestM(way, stands))) : leadS * world.players.kmh / 3.6;
  const homeM = Math.min(distance(scene.base, stands), ...ways.map(([start]) => distance(start, stands))) * WAKE_M.shareOfWay;
  const distanceM = Math.max(WAKE_M.least, Math.floor(Math.min(wantedM, homeM, WAKE_M.most) / WAKE_M.step) * WAKE_M.step);
  const comesS = ways.length ? Math.min(...guests.map((flight) => entersS(flight, stands, distanceM))) : contact.atS - drivesS;
  const waits = { drivesS, distanceM, slots: isAlone(world, flights, guests) ? null : guests.map(({ slot }) => slot) };
  return { ...scene, story: { ...scene.story, contact: { ...contact, atS: Math.round(comesS + drivesS), waits } } };
}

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
function entersS(flight, place, distanceM) {
  const { points } = flight.route, over = overAt(flight), atS = flight.overS ?? flight.hours?.onStationS ?? 0;
  if (over < 1) return atS;
  const steps = points.slice(1, over + 1).flatMap((to, i) => samplesOf([points[i], to], LOOK_EVERY_M)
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
