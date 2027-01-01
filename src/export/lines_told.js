/**
 * The power lines that a briefing tells of: those beside the places where men climb aboard or get off, and those that a low leg passes.
 *
 * @typedef {{ heightM: number, isMeasured: boolean, stops: { stop: 'pick' | 'drop', distanceM: number, towardsDeg: number }[],
 *   legs: { from: string, to: string, n: number, distanceM: number }[] }} LinesTold  `towardsDeg`: where the line is, seen from the place;
 *   `distanceM` of a leg: from its first point to the first line
 */
import { headingTo } from '../core/geo.js';
import { crossingsOf, linesOf, pylonsOf } from '../core/power-lines.js';

/** Further than this from the place where one lands, a line is no matter of the approach. */
const AROUND_M = 3000;
/** Higher than this above the ground, nobody looks for pylons. */
export const WIRES_M = 150;
const MOST_LEGS = 4;

/** Null where nobody knows the lines of the map. @returns {LinesTold | null} */
export function linesToldOf(terrain, flights, transports) {
  const lines = linesOf(terrain);
  if (!lines) return null;
  const places = transports.flatMap(({ from, to }) => [['pick', from], ['drop', to]]).filter(([, place]) => place);
  const stops = places.flatMap(([stop, place]) => {
    const near = lines.nearest(place, AROUND_M);
    return near ? [{ stop, distanceM: near.distanceM, towardsDeg: headingTo(place, near) }] : [];
  });
  const legs = flights.flatMap(({ route }) => legsUnder(terrain, route));
  return { ...pylonsOf(lines), stops: onlyOnce(stops, ({ stop, distanceM }) => `${stop} ${Math.round(distanceM / 100)}`),
    legs: onlyOnce(legs, ({ from, to }) => `${from} ${to}`).slice(0, MOST_LEGS) };
}

/** The legs of a route that pass a line low enough to care. */
function legsUnder(terrain, route) {
  const low = crossingsOf(terrain, route).filter(({ heightM }) => heightM < WIRES_M), legs = new Map();
  low.forEach((one) => legs.set(one.from, [...(legs.get(one.from) ?? []), one]));
  return [...legs.values()].map((all) => ({ from: route[all[0].from].name, to: route[all[0].to].name, n: all.length,
    distanceM: all[0].alongM }));
}

const onlyOnce = (all, keyOf) => [...new Map(all.map((one) => [keyOf(one), one])).values()];
