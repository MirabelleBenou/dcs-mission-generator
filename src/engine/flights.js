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
  const refused = [];
  const flights = order.players.flights.map((asked, i) => {
    const slot = `flight${i + 1}`;
    if (asked.groupId !== undefined) return flightInMission(mission.group(asked.groupId), slot, mission) || missing(asked.groupId);
    const { category, cruiseKmh } = aircraftFacts(asked.type, tables);
    const airfield = asked.airfieldId === undefined ? null : mission.airfields.find((a) => a.id === asked.airfieldId);
    if (airfield === undefined) return missing(asked.airfieldId);
    return { slot, type: asked.type, count: asked.count, category, cruiseKmh, base: airfield && asBase(airfield) };
  }).filter(Boolean);
  function missing(id) {
    refused.push({ role: 'flight', code: 'NOT_FOUND', params: { id } });
    return null;
  }
  return { flights: flights.map((f) => ({ ...f, cruiseKmh: aircraftFacts(f.type, tables, f.category).cruiseKmh })), refused };
}

function flightInMission(group, slot, mission) {
  if (!group || !group.units.length) return null;
  const airfield = mission.airfields.reduce((best, a) => (!best || distance(a, group) < distance(best, group) ? a : best), null);
  const onField = airfield && distance(airfield, group) <= ON_AIRFIELD_M;
  const { meta } = group;
  return {
    slot, group, type: group.units[0].type, count: group.units.length, category: group.category,
    base: { x: group.x, y: group.y, airfield: onField ? airfield : null },
    /** A flight just placed, without a route of its own: we may draw one. Any other is left alone. */
    routable: Boolean(meta) && !meta.locked && !meta.touched && group.route.length <= 1,
  };
}

/** Gives each flight a base with room for it beside the others. The ones without any are refused. */
export function settleFlights(world, flights, commonBase) {
  const refused = [];
  const settled = [];
  flights.forEach((flight) => {
    const wanted = flight.base || commonBase;
    const beside = (base) => settled.filter((f) => !f.group && f.base.airfield === base.airfield);
    const roomAt = (base) => hasRoom(base.airfield, [flight, ...beside(base)], world.ground);
    if (flight.group || !wanted.airfield || roomAt(wanted)) {
      settled.push({ ...flight, base: wanted });
      return;
    }
    const other = neighboursOf(world, wanted).find(roomAt);
    if (other) settled.push({ ...flight, base: other, wantedBase: wanted });
    else refused.push({ role: 'flight', code: 'NO_STAND', params: { type: flight.type, count: flight.count, base: wanted.airfield.name } });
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
