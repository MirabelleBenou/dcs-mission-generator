/** Where a group that is on its way will be at an hour, by the roads that we know. */

import { distance, pathLength } from '../core/geo.js';
import { HELD_SHARE, heldOnRoad } from '../core/limits.js';
import { alongPath } from './geometry.js';

/**
 * The drive of a group that is already in the mission: by the roads from one point of its route to the next, or straight, at the speed that
 * DCS holds of the one that is written.
 * @param {{ roads: object, theatre?: string }} terrain
 * @param {{ route: { x: number, y: number, speedKmh: number }[], followsRoads: boolean, units?: { type: string }[] }} group
 * @param {object} [tables] without them, nobody knows that it is light
 * @returns {{ points: { x: number, y: number }[], end: { x: number, y: number, atS: number },
 *   at: (seconds: number) => { x: number, y: number } }|null} null when it stands still
 */
export function driveOf({ roads, theatre }, { route, followsRoads, units = [] }, tables) {
  const [start, ...stops] = route;
  if (!stops.length || stops.every((p) => distance(p, start) < 1)) return null;
  const held = followsRoads ? heldOnRoad(theatre) : heldOnFields(units, tables);
  let [from, hour] = [start, 0];
  const legs = stops.map((to) => {
    const points = (followsRoads && roads.path(from, to)?.points) || [from, to];
    const perS = Math.max(1, to.speedKmh) / 3.6 * held;
    const leg = { points, perS, fromS: hour };
    hour += pathLength(points) / perS;
    from = to;
    return { ...leg, toS: hour };
  });
  const end = { x: from.x, y: from.y, atS: hour };
  const at = (seconds) => {
    const leg = legs.find(({ toS }) => seconds <= toS);
    const { x, y } = leg ? alongPath(leg.points, (seconds - leg.fromS) * leg.perS) : end;
    return { x, y };
  };
  return { points: legs.flatMap(({ points }) => points).map(({ x, y }) => ({ x, y })), end, at };
}

/** Across the fields, a force goes at the pace of its tanks when it has some. @param {{ type: string }[]} units */
export function heldOnFields(units, tables) {
  const isLight = units.length > 0 && units.every(({ type }) => tables?.vehicles.types[type]?.family === 'carrier');
  return isLight ? HELD_SHARE.lightOnFields : HELD_SHARE.fields;
}

/** The first hour, looked at every so many seconds until the end of a drive, at which something is true; or null. */
export function firstHour({ end }, stepS, isTrue) {
  for (let atS = 0; atS < end.atS + stepS; atS += stepS) {
    const hour = Math.min(atS, end.atS);
    if (isTrue(hour)) return hour;
  }
  return null;
}
