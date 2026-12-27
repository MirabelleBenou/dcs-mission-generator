/** The players' flights: where they start and the way they go. */

import { distance } from '../core/geo.js';
import { aircraftFacts } from './budget.js';
import { asBase, hasRoom, neighboursOf } from './bases.js';
import { planRoute } from './route.js';

const ON_AIRFIELD_M = 5000;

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
  const { meta } = group;
  const { type } = group.units[0];
  return {
    group, type, count: group.units.length, category: group.category, cruiseKmh: aircraftFacts(type, tables, group.category).cruiseKmh,
    base: { x: group.x, y: group.y, airfield: onField ? airfield : null },
    /** A flight just placed, without a route of its own: we may draw one. Any other is left alone. */
    routable: Boolean(meta) && !meta.locked && !meta.touched && group.route.length <= 1,
  };
}

/** Gives each flight a base with room for it beside the others. The ones without any are refused. */
export function settleFlights(world, flights, commonBase) {
  const refused = [];
  const settled = [];
  const isNew = (f) => !f.group;
  flights.forEach((flight) => {
    const wanted = flight.base || commonBase;
    const roomAt = ({ airfield }) => airfield
      && hasRoom(world, airfield, [...settled.filter((f) => isNew(f) && f.base.airfield === airfield), flight]);
    if (!isNew(flight) || roomAt(wanted)) {
      settled.push({ ...flight, base: wanted });
      return;
    }
    const other = neighboursOf(world, wanted).find(roomAt);
    if (other) settled.push({ ...flight, base: other, wantedBase: wanted });
    else refused.push({ role: 'flight', code: 'NO_STAND', params: { type: flight.type, count: flight.count } });
  });
  return { flights: settled, refused };
}

/** One route per base and speed: flights that leave together go together. */
export function routeFlights(random, world, scene, flights, threats) {
  const known = new Map();
  return flights.map((flight) => {
    const key = `${flight.base.x}|${flight.base.y}|${flight.category}|${flight.cruiseKmh}`;
    if (!known.has(key)) {
      known.set(key, planRoute(random(), {
        base: flight.base, objective: scene.objective, threats, category: flight.category, cruiseKmh: flight.cruiseKmh,
        sessionMin: world.order.sessionMin, terrain: world.terrain,
      }));
    }
    return { ...flight, route: known.get(key) };
  });
}
