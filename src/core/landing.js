/** Where a helicopter lands to take men aboard: beside them, never on them, nor on anything else that stands there. */
import { centre, distance, headingTo, offset } from './geo.js';
import { groundProblem } from './ground.js';
import { isAircraft } from './kinds.js';
import { groups } from './views.js';

/** How far from the middle of the men, and how far round from the way that they will take. */
const BESIDE_M = [60, 80, 100, 130, 160],
  TURNS_DEG = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180];
/** An aircraft that comes down on a mark of the map is a few metres beside it. */
const CLEAR_M = 45;

/** The places around some men, the closest first, and then the closest to the way that they will take. */
export function placesBeside(men, to) {
  const middle = centre(men),
    way = headingTo(middle, to);
  return BESIDE_M.flatMap((farM) => TURNS_DEG.map((turn) => offset(middle, way + turn, farM)));
}

/** Does the ground take an aircraft there, as far as that from each of these units? */
export const fitsAt = ({ terrain }, place, units, clearM) =>
  !groundProblem(terrain, 'static', place, { aircraft: true }) && units.every((unit) => distance(unit, place) > clearM);

/** What stands on the ground as the mission starts, or will once it appears, but for these groups. @param {number[]} [but] */
export const onTheGround = (state, but = []) =>
  groups(state)
    .filter(({ id, category, route }) => !but.includes(id) && (!isAircraft(category) || route[0]?.type !== 'turningPoint'))
    .flatMap(({ units }) => units);

/**
 * The step from the middle of these men to where one lands for them: the one that it was, as long as it does; none when there is no room.
 * @param {{ x: number, y: number }} [was] @returns {{ x: number, y: number }}
 */
export function stepBeside(ctx, state, men, to, was) {
  const { x, y } = centre(men),
    there = onTheGround(state),
    kept = was && (was.x || was.y) ? [{ x: x + was.x, y: y + was.y }] : [];
  const place = [...kept, ...placesBeside(men, to)].find((one) => fitsAt(ctx, one, there, CLEAR_M));
  return place ? { x: Math.round(place.x - x), y: Math.round(place.y - y) } : { x: 0, y: 0 };
}
