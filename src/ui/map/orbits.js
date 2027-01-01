/**
 * Where a flight goes round while it waits or covers the others: an oval between two points of its route, or a ring around one. In DCS, an
 * E-3A and three tankers went straight from the one to the other, turned to the left in 123 s whatever their speed, and came back beside
 * their way: 12 to 15 km wide, and 7 km past each end. Behind a flight that took fuel, one went 19 km past it.
 */
import { KMH, isAircraft } from '../../core/kinds.js';
import { distance, headingTo, offset } from '../../core/geo.js';
import { TURN_S } from '../../core/refuel-point.js';
import { tasksAt } from '../../core/views.js';

const STEP_DEG = 10;

/**
 * @param {import('../../core/state.js').State} state
 * @param {import('../../core/views.js').GroupView} group
 * @returns {{ x: number, y: number }[][]}  a closed line for each orbit of its route
 */
export function orbitsOf(state, { id, category, route }) {
  if (!isAircraft(category)) return [];
  return route.flatMap((point, index) => (point.tasks ? tasksAt(state, id, index) : [])
    .filter(({ task, enabled }) => task === 'orbit' && enabled)
    .map(({ params }) => around(point, (params.pattern === 'raceTrack' && route[index + 1]) || point, params.speedKmh ?? point.speedKmh)));
}

/** Half a turn to the left at each end; with one end only, the two halves make a ring around it. */
function around(from, to, speedKmh) {
  const radiusM = speedKmh / KMH * TURN_S / Math.PI, isRing = !distance(from, to), heading = isRing ? 0 : headingTo(from, to);
  const beside = end => (isRing ? end : offset(end, heading - 90, radiusM));
  const half = (centre, startDeg) => Array.from({ length: 180 / STEP_DEG + 1 }, (_, i) => offset(centre, startDeg + i * STEP_DEG, radiusM));
  return [...half(beside(to), heading - 90), ...half(beside(from), heading + 90)];
}
