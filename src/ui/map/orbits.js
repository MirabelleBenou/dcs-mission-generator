/**
 * Where a flight goes round while it waits or covers the others: an oval between two points of its route, or a ring around one. DCS does
 * not say how tight its pilots turn: the width is that of an easy turn at the speed of the task. It shows the place, not the track.
 */
import { KMH, isAircraft } from '../../core/kinds.js';
import { distance, headingTo, offset } from '../../core/geo.js';
import { tasksAt } from '../../core/views.js';

const G = 9.81;
const EASY_TURN = Math.tan(30 * Math.PI / 180);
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

/** Half a turn around each end; with one end only, the two halves make a ring. */
function around(from, to, speedKmh) {
  const radiusM = (speedKmh / KMH) ** 2 / (G * EASY_TURN), heading = distance(from, to) ? headingTo(from, to) : 0;
  const half = (centre, startDeg) => Array.from({ length: 180 / STEP_DEG + 1 }, (_, i) => offset(centre, startDeg + i * STEP_DEG, radiusM));
  return [...half(to, heading - 90), ...half(from, heading + 90)];
}
