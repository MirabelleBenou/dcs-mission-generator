/** The players' flights: where they start and the way they go. */

import { distance } from '../core/geo.js';
import { aircraftFacts } from '../core/budget.js';
import { asBase, hasRoom, neighboursOf } from './bases.js';
import { planRoute } from './route.js';

const ON_AIRFIELD_M = 5000;
/** A route read back from the mission may differ from what was written by a rounding. */
const SAME = { metres: 2, kmh: 1 };

/**
 * The flights of the order, whether they are already in the mission or still to be placed.
 * @returns {{ flights: object[], refused: object[] }}
 */
export function readFlights(order, mission, tables) {
  const read = order.players.flights.map((asked, i) => {
    const isNew = asked.groupId === undefined;
    const flight = isNew ? newFlight(asked, order.side, mission, tables) : flightInMission(asked.groupId, mission, tables);
    return flight.code ? { role: 'flight', ...flight } : { slot: `flight${i + 1}`, ...flight };
  });
  return { flights: read.filter((f) => !f.code), refused: read.filter((f) => f.code) };
}

function newFlight({ type, count, airfieldId }, side, mission, tables) {
  if (!(type in tables.threatWeights.aircraft)) return { code: 'NOT_FLYABLE', params: { type } };
  const { category, cruiseKmh } = aircraftFacts(type, tables);
  const flight = { type, count, category, cruiseKmh, base: null };
  if (airfieldId === undefined) return flight;
  const airfield = mission.airfields.find((a) => a.id === airfieldId);
  if (!airfield) return { code: 'NOT_FOUND', params: { airfieldId } };
  if (airfield.side && airfield.side !== side) return { code: 'ENEMY_BASE', params: { base: airfield.name } };
  return { ...flight, base: asBase(airfield) };
}

function flightInMission(groupId, mission, tables) {
  const group = mission.group(groupId);
  if (!group || !group.units.length) return { code: 'NOT_FOUND', params: { groupId } };
  const airfield = mission.airfields.reduce((best, a) => (!best || distance(a, group) < distance(best, group) ? a : best), null);
  const onField = airfield && distance(airfield, group) <= ON_AIRFIELD_M;
  const { type } = group.units[0];
  return {
    group, type, count: group.units.length, category: group.category, cruiseKmh: aircraftFacts(type, tables, group.category).cruiseKmh,
    base: { x: group.x, y: group.y, airfield: onField ? airfield : null },
    routable: isRouteOurs(group, mission.last.routes),
  };
}

/** We may draw the route of a flight that has none, or still has the one that the last draw wrote. Any other belongs to its author. */
function isRouteOurs({ id, route, meta }, written) {
  if (meta && meta.locked) return false;
  const [, ...points] = route;
  if (!points.length) return true;
  if (meta && meta.source === 'generated' && !meta.touched) return true;
  const ours = written.find((r) => r.groupId === id);
  if (!ours || ours.points.length !== points.length) return false;
  return points.every((p, i) => isSamePoint(p, ours.points[i]));
}

/** The core puts a landing at the height and in the middle of its airfield: only the airfield says whose it is. */
const isSamePoint = (p, ours) => (p.type === 'land' ? p.airbaseId === ours.airbaseId : distance(p, ours) < SAME.metres
  && Math.abs(p.speedKmh - ours.speedKmh) < SAME.kmh && Math.abs(p.altM - ours.altM) < SAME.metres);

/** Gives each flight a base with room for it beside the others. The ones without any are refused. */
export function settleFlights(world, scene) {
  const refused = [];
  const settled = [];
  const isNew = (f) => !f.group;
  world.players.flights.forEach((flight) => {
    const wanted = flight.base || scene.base;
    const roomAt = ({ airfield }) => airfield
      && hasRoom(world, airfield, [...settled.filter((f) => isNew(f) && f.base.airfield === airfield), flight]);
    if (!isNew(flight) || roomAt(wanted)) {
      settled.push({ ...flight, base: wanted });
      return;
    }
    const other = neighboursOf(world, wanted, scene.objective).find(roomAt);
    if (other) settled.push({ ...flight, base: other, wantedBase: wanted });
    else refused.push({ role: 'flight', code: 'NO_STAND', params: { type: flight.type, count: flight.count } });
  });
  return { flights: settled, refused };
}

/**
 * The axis of arrival, chosen before the defences are placed on it: the way that the first flight would take today.
 * @returns {ReturnType<typeof planRoute>}
 */
export function chooseApproach(random, world, { base, objective }, circles) {
  const { category, cruiseKmh } = world.players;
  return planRoute(random, needOf(world, objective, circles, { base, category, cruiseKmh }));
}

/** One route per base and speed: flights that leave together go together. */
export function routeFlights(random, world, scene, circles) {
  const known = new Map();
  return scene.flights.map((flight) => {
    const key = `${flight.base.x}|${flight.base.y}|${flight.category}|${flight.cruiseKmh}`;
    if (!known.has(key)) {
      const need = needOf(world, scene.objective, circles, flight);
      known.set(key, planRoute(random(), { ...need, arrivalDeg: scene.approach.arrivalDeg }));
    }
    return { ...flight, route: known.get(key) };
  });
}

const needOf = ({ order, terrain }, objective, circles, { base, category, cruiseKmh }) => ({
  base, objective, circles, category, cruiseKmh, sessionMin: order.sessionMin, terrain,
});
