/**
 * The place where a plane takes fuel on its way: a point at one end of the circuit of a tanker, with the task of DCS, and one at the other
 * end, to which the two fly together. The way between them is the time that it takes.
 */
import { distance, pathLength } from './geo.js';
import { KMH } from './kinds.js';
import { fitOf, outOfReach } from './refuelling.js';
import { startUpMinOf } from './session.js';
import { leftFrom } from './starts.js';
import { circuitOf, supportKind, supports } from './support.js';
import { teamOf } from './team.js';
import { groups, tasksAt } from './views.js';

/** What the two points are called, in every language: air to air refuelling. */
export const REFUEL_POINTS = ['AAR', 'AAR-2'];
/** Further than this from its circuit, a point is not that of a tanker. */
const AT_CIRCUIT_M = 3000;

/** What DCS takes to turn round at an end of a circuit, in seconds: an E-3A and three tankers, on 1 January 2027, whatever their speed. */
export const TURN_S = 123;
/** This near, in seconds, a flight finds the tanker there: it has no more than a few kilometres to make up. */
const MET_WITHIN_S = 90;
const COLD = ['parkingCold', 'groundCold'];

/** The place in its route of the point where a flight is told to take fuel, or -1. */
export const refuelIndex = (state, { id, category, route }) => (category !== 'plane' ? -1 : route.findIndex((point, index) => (
  Boolean(point.tasks) && tasksAt(state, id, index).some(({ task, enabled }) => task === 'refuel' && enabled))));

/** The tanker of its side whose circuit begins or ends at the point where a flight takes fuel, or null. */
export function tankerOf(state, flight) {
  const point = flight.route[refuelIndex(state, flight)];
  if (!point) return null;
  const isAt = (end) => Boolean(end) && distance(end, point) <= AT_CIRCUIT_M;
  return supports(state, flight.side).find((group) => {
    const circuit = group.id !== flight.id && supportKind(state, group) === 'tanker' && circuitOf(state, group);
    return circuit && (isAt(circuit.from) || isAt(circuit.to));
  }) ?? null;
}

/**
 * When a tanker passes the end of its circuit where a flight joins it, and when that flight is there, all in seconds from the start of the
 * mission. Null for a flight that takes fuel nowhere, and for a tanker that turns in a circle or that waits to be called.
 * @param {{ state: object, terrain?: object | null }} ctx
 * @returns {{ comesS: number, firstS: number, lapS: number, startS: number } | null}  `comesS`: the flight, its engines counted; `firstS`:
 *   the tanker for the first time, since its own start at `startS`; `lapS`: its round
 */
export function meetingAt({ state, terrain = null }, flight, tanker) {
  const circuit = circuitOf(state, tanker),
    index = refuelIndex(state, flight),
    [start, first] = flight.route;
  if (!circuit?.to || circuit.pattern !== 'raceTrack' || index < 0 || tanker.lateActivation) return null;
  const perS = circuit.speedKmh / KMH,
    legS = circuit.lengthM / perS,
    isAtEnd = distance(flight.route[index], circuit.to) < distance(flight.route[index], circuit.from);
  const { category, units } = flight,
    who = { category, type: units[0].type, count: units.length },
    engines = COLD.includes(start.type) ? startUpMinOf(who, leftFrom({ state, terrain }, start)) * 60 : 0;
  const wayS = (distance(start, first) / Math.max(1, first.speedKmh)) * KMH,
    leavesS = first.timeLocked ? Math.max(start.etaS, first.etaS - wayS) : start.etaS,
    lackS = Math.max(0, start.etaS + engines - leavesS);
  return {
    comesS: flight.route[index].etaS + lackS,
    firstS: distance(tanker.route[0], circuit.from) / perS + (isAtEnd ? legS + TURN_S : 0),
    lapS: 2 * (legS + TURN_S),
    startS: tanker.route[0].etaS,
  };
}

/** Is the tanker at the point where a flight joins it as this one comes? Null when nothing tells. */
export function isMetThere(ctx, flight) {
  const tanker = tankerOf(ctx.state, flight),
    meeting = tanker && meetingAt(ctx, flight, tanker);
  if (!meeting) return null;
  const { comesS, firstS, lapS, startS } = meeting,
    sinceS = comesS - startS - firstS,
    offS = ((sinceS % lapS) + lapS) % lapS;
  return sinceS > -MET_WITHIN_S && Math.min(offS, lapS - offS) <= MET_WITHIN_S;
}

/** The hour at which a tanker starts to be at the end of its circuit as a flight comes: less than a round after the mission does. */
export function startToMeet({ comesS, firstS, lapS }) {
  const sinceS = comesS - firstS;
  return sinceS < 0 ? 0 : Math.round(sinceS % lapS);
}

/** How far along its way a flight takes fuel from a tanker that is there, or null when it takes none. */
export function filledAtM(state, groupId) {
  const flight = groups(state).find(({ id }) => id === groupId);
  return flight && tankerOf(state, flight) ? pathLength(flight.route.slice(0, refuelIndex(state, flight) + 1)) : null;
}

/** The first point where a flight does its part: it takes fuel before. */
function partIndex(state, { id, route }) {
  const { key } = teamOf(state, groups(state))?.members.find(({ group }) => group.id === id) ?? {},
    far = route.map((point) => distance(route[0], point)),
    told = route.findIndex((point, i) => i > 0 && Boolean(point.tasks) && tasksAt(state, id, i).some(({ auto }) => !auto)),
    known = [key ?? -1, told, route.findIndex(({ name }) => name === 'IP'), far.indexOf(Math.max(...far))];
  return Math.min(...known.filter((index) => index > 0));
}

/**
 * Where a flight leaves its way for a tanker, and comes back to it: before it does its part, where the detour is the shortest.
 * @param {import('./views.js').GroupView} flight  it has a route, and takes fuel nowhere yet
 * @param {import('./support.js').Circuit} circuit
 * @returns {{ afterIndex: number, ends: { x: number, y: number }[], detourM: number }}  `ends`: where it joins the tanker and where it
 *   leaves it; one place alone for a circle
 */
export function refuelStop(state, flight, { from, to }) {
  const { route } = flight,
    ways = to ? [[from, to], [to, from]] : [[from]];
  const stops = Array.from({ length: partIndex(state, flight) }, (_, afterIndex) => {
    const [before, after] = route.slice(afterIndex, afterIndex + 2);
    return ways.map((ends) => ({ afterIndex, ends, detourM: pathLength([before, ...ends, after]) - distance(before, after) }));
  }).flat();
  return stops.reduce((best, stop) => (stop.detourM < best.detourM ? stop : best));
}

/**
 * The tanker of its side that serves a flight the best: one that it can follow, then the one that is the least out of its way; or null.
 * @returns {{ tanker: import('./views.js').GroupView, detourM: number } | null}
 */
export function bestTanker({ state, tables }, flight) {
  const [{ type }] = flight.units,
    found = supports(state, flight.side).filter((group) => group.id !== flight.id && supportKind(state, group) === 'tanker'
      && fitOf(tables, group.units[0].type, type).can).map((tanker) => ({ tanker, circuit: circuitOf(state, tanker) }))
      .filter(({ circuit }) => circuit).map(({ tanker, circuit }) => ({ tanker, detourM: refuelStop(state, flight, circuit).detourM,
        isFar: outOfReach(tables, type, circuit) !== null }));
  return found.sort((a, b) => a.isFar - b.isFar || a.detourM - b.detourM)[0] ?? null;
}
