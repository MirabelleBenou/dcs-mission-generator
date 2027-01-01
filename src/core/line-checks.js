/** What a mission has too close to a power line, or too low above one. Each finding is as in checks.js. */
import { carriedBy } from './carriage.js';
import { distance } from './geo.js';
import { isAircraft } from './kinds.js';
import { linesOf, LINE_M, lowCrossings } from './power-lines.js';

const PAD = 'Heliports';
const ON_THE_GROUND = ['groundCold', 'groundHot'];
const refTo = ({ id }) => ({ kind: 'group', id });

const padsOf = ({ category, units }) => (category === 'static' ? units.filter(({ kind }) => kind === PAD) : []);

/** Does the mission have something that a power line stops? */
export const fearsLines = ({ ours }) => ours.some((group) => group.category === 'helicopter' || padsOf(group).length > 0);

/**
 * Low above a line, somewhere on a route; then what comes down, leaves or is set down beside one: a pad, a start in the open, a place where
 * men climb aboard or get off.
 */
export function powerLines({ state, tables, terrain, ours }) {
  const nearest = (place) => linesOf(terrain).nearest(place, LINE_M.clearM);
  const beside = (group, name, why, places) => places.filter(Boolean).flatMap((place) => {
    const line = nearest(place);
    return line ? [{ params: { why, name, distanceM: Math.round(distance(line, place)) }, refs: [refTo(group)] }] : [];
  });
  return ours.flatMap((group) => {
    if (!isAircraft(group.category)) return padsOf(group).flatMap((pad) => beside(group, pad.name, 'near', [pad]));
    const legs = new Map();
    lowCrossings(terrain, group.route).forEach((one) => {
      if (!(legs.get(one.from)?.heightM <= one.heightM)) legs.set(one.from, one);
    });
    const low = [...legs.values()].map(({ from, to, heightM }) => (
      { params: { why: 'low', name: group.name, from, to, heightM: Math.round(heightM) }, refs: [refTo(group)] }));
    const [start] = group.route, stops = carriedBy(state, tables, group.id);
    return [...low, ...beside(group, group.name, 'starts', ON_THE_GROUND.includes(start?.type) ? [start] : []),
      ...beside(group, group.name, 'lands', stops.flatMap(({ from, to }) => [from, to]))];
  });
}
