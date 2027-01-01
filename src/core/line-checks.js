/** What a mission has too close to a power line, or too low above one. Each finding is as in checks.js. */
import { carriedBy } from './carriage.js';
import { distance } from './geo.js';
import { isAircraft } from './kinds.js';
import { meetingPlace } from './player-checks.js';
import { LINE_M, crossingsOf, linesOf, lowCrossings } from './power-lines.js';

const PAD = 'Heliports';
const ON_THE_GROUND = ['groundCold', 'groundHot'];
/**
 * Near what it goes for, a helicopter of the AI is lower than its route: on 1 January 2027, two Mi-24P that were told to go at 100 m above
 * the ground died in a line that their way to the objective passed, 5 km before it; the one that was seen was 37 m up. One that takes men
 * comes down in the last few hundred metres.
 */
const COMES_DOWN_M = { attacks: 7000, lands: 1000 };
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
  /** The line closest to the objective, of those that one of the AI passes as it comes to it or leaves it. */
  const fights = (group, said, withinM) => {
    const objective = group.category === 'helicopter' && !group.players && meetingPlace(state, group, terrain);
    if (!objective) return [];
    const [first] = crossingsOf(terrain, group.route).filter(({ from }) => !said.has(from))
      .map((place) => distance(place, objective)).filter((metres) => metres < withinM).sort((a, b) => a - b);
    if (first === undefined) return [];
    return [{ params: { why: 'comesDown', name: group.name, distanceM: Math.round(first) }, refs: [refTo(group)] }];
  };
  return ours.flatMap((group) => {
    if (!isAircraft(group.category)) return padsOf(group).flatMap((pad) => beside(group, pad.name, 'near', [pad]));
    const legs = new Map();
    lowCrossings(terrain, group.route).forEach((one) => {
      if (!(legs.get(one.from)?.heightM <= one.heightM)) legs.set(one.from, one);
    });
    const low = [...legs.values()].map(({ from, to, heightM }) => (
      { params: { why: 'low', name: group.name, from, to, heightM: Math.round(heightM) }, refs: [refTo(group)] }));
    const [start] = group.route, stops = carriedBy(state, tables, group.id);
    return [...low, ...fights(group, legs, stops.length ? COMES_DOWN_M.lands : COMES_DOWN_M.attacks),
      ...beside(group, group.name, 'starts', ON_THE_GROUND.includes(start?.type) ? [start] : []),
      ...beside(group, group.name, 'lands', stops.flatMap(({ from, to }) => [from, to]))];
  });
}
