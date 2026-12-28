/** What the tests of the triggers need when everybody is on his way: where each one is, and a sentence played with all of them. */
import { distance } from '../../../src/core/geo.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groups } from '../../../src/core/views.js';
import { tables } from '../core/helpers.js';
import { inRealLua, playing } from './helpers.js';

export const NEVER = Infinity;
const KINDS = { helicopter: 'HELICOPTER', plane: 'AIRPLANE' };

export const run = (state, op, input) => runOperation({ state, terrain: null, tables }, op, input);

/** Where a group goes, for the small world. */
export const trackOf = ({ id, side, category, units, route, lateActivation }) => ({
  group: id,
  side,
  kind: KINDS[category] ?? 'GROUND',
  late: lateActivation,
  units: units.map((unit) => ({ id: unit.id, dx: unit.x - units[0].x, dy: unit.y - units[0].y })),
  points: route.map(({ x, y, etaS }) => ({ x, y, t: etaS })),
});

/** Where the first unit of a track is, `clock` seconds after it set off. */
export function placeAt({ points }, clock) {
  const next = points.findIndex(({ t }) => t >= clock);
  if (next <= 0) return next ? points.at(-1) : points[0];
  const [a, b] = [points[next - 1], points[next]],
    share = (clock - a.t) / (b.t - a.t);
  return { x: a.x + share * (b.x - a.x), y: a.y + share * (b.y - a.y) };
}

/** The first second at which an aircraft of a flight is within a distance of a place that may move. */
export function firstWithin(flight, placeOf, metres, { from = 0, until }) {
  for (let s = from; s <= until; s++) {
    const { x, y } = placeAt(flight, s),
      place = placeOf(s);
    if (flight.units.some(({ dx, dy }) => distance({ x: x + dx, y: y + dy }, place) <= metres)) return s;
  }
  return NEVER;
}

/** Writes a sentence in a drawn mission, plays it with everybody on the way, and gives the second at which an action was done. */
export function played(state, recipe, values, action, { until, tracks = groups(state).map(trackOf), landed = [], flags, drawn }) {
  const { state: written, warnings } = run(state, 'add_trigger', { recipe, values });
  const late = new Set(groups(written).flatMap(({ id, lateActivation }) => (lateActivation ? [id] : [])));
  const events = [{ at: 0, landed }, ...(flags ? [flags] : [])];
  const world = { until, events, ...(drawn && { drawn }), tracks: tracks.map((track) => ({ ...track, late: late.has(track.group) })) };
  const [log] = inRealLua([playing(written, world)]);
  const done = log.find(([, name]) => name === action);
  return { at: done?.[0] ?? NEVER, done, written, warnings };
}
