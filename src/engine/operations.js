/** Writes what was drawn as operations of the core. The only file of the generator that knows their names and their fields. */

import { fighterPoints } from './force.js';
import { roundM } from './geometry.js';
import { createNamer } from './names.js';
import { whyColumn, whyDefence, whyFighters, whyFriends, whyObjective, whyOnAirfield, whyRoute } from './why.js';

/** The role a group plays; every other slot is air defence. */
const ROLE_OF_SLOT = { close: 'close', patrol: 'patrol', convoy: 'patrol', friendly: 'friendly' };
const PARTS = ['site', 'support', 'guard', 'radar'];
/** Alarm states of DCS. */
const [AUTOMATIC, RED] = [0, 2];
const CRUISE_ALTITUDE = { helicopter: { altM: 100, altRef: 'AGL' }, plane: { altM: 4500, altRef: 'MSL' } };

/**
 * @returns {{ operations: { op: string, input: object }[] }} in the order they must run; `$3.groupId` is what the fourth one returns
 */
export function writeOperations(world, scene, forces, flights) {
  const operations = [];
  const push = (op, input) => operations.push({ op, input }) - 1;
  const context = { world, scene, push, nameFor: createNamer(new Set(world.mission.names)) };

  removeEarlierDraw(context);
  const objective = writeObjective(context, forces.airfield);
  if (objective) push('set_objective', objective);
  forces.groups.forEach((plan) => writeForce(context, plan));
  if (forces.fighters) writeFighters(context, forces.fighters);
  flights.forEach((flight) => writeFlight(context, flight));
  return { operations };
}

/** What an earlier draw placed, and nobody touched since, goes away first. */
function removeEarlierDraw({ world, push }) {
  const { mission, state, order } = world;
  const targets = state.meta.targets.filter((t) => t.source === 'generated' && t.id !== order.objective.targetId);
  const refs = [...mission.removedIds.map((id) => ({ kind: 'group', id })), ...targets.map((t) => ({ kind: 'target', id: t.id }))];
  if (refs.length) push('delete_objects', { refs, evenIfReferenced: true });
}

/** @returns {object|null} what to declare as the objective of the mission */
function writeObjective(context, airfield) {
  const { world, scene, push, nameFor } = context;
  const { objective } = scene;
  if (airfield) writeAirfield(context, airfield);
  if (objective.given) return objective.given;
  const why = whyObjective(world, scene);
  if (objective.template) {
    const main = writeTemplate(context, { ...objective, name: nameFor('objective') }, { role: 'objective', why }, world.means);
    return { group: `$${main}.groupId` };
  }
  const { frame } = airfield || {};
  const target = objective.target || {
    kind: 'runway', x: frame.x, y: frame.y, headingDeg: frame.headingDeg, lengthM: frame.halfM * 2, widthM: frame.runway.widthM,
    airfieldId: objective.airfield.id,
  };
  const index = push('add_target', { ...target, source: 'generated' });
  return { target: `$${index}.targetId` };
}

function writeAirfield(context, airfield) {
  const { world, scene, nameFor } = context;
  const { airfield: field, level } = scene.objective;
  const why = whyOnAirfield(field);
  if (airfield.defence.length) {
    writeVehicles(context, airfield.defence, {
      name: nameFor('airDefence'), skill: world.tables.templates.skills[level], orders: { alarm: level === 'easy' ? AUTOMATIC : RED },
      meta: { role: 'airDefence', why, level, threatPoints: airfield.points },
    }, world.means);
  }
  const objects = [...airfield.stores, ...airfield.parked];
  objects.forEach((unit) => writeStatic(context, unit, nameFor('objective'), { role: 'objective', why }, world.means));
}

function writeForce(context, plan) {
  const { world, scene, nameFor } = context;
  const { slot } = plan;
  const name = nameFor(slot in ROLE_OF_SLOT ? slot : 'airDefence');
  const side = slot === 'friendly' ? world.order.side : world.means.side;
  writeTemplate(context, { ...plan, name }, { role: ROLE_OF_SLOT[slot] || 'airDefence', why: whyOf(world, scene, plan) }, { side });
}

function whyOf(world, scene, plan) {
  if (plan.route) return whyColumn(world, scene, plan);
  return plan.slot === 'friendly' ? whyFriends(world, scene, plan) : whyDefence(scene, plan);
}

/**
 * One group per part of a template, and one static for each building: a launcher needs its radar in its own group.
 * @returns {number} the place of the operation that adds the main part
 */
function writeTemplate(context, plan, { role, why }, { side }) {
  const { template, name, route } = plan;
  const meta = { role, why, template: template.id, level: template.level, threatPoints: template.threatPoints };
  const { skill, alarm, dispersalS } = template;
  const orders = { skill, orders: { alarm, ...(dispersalS && { dispersalS }) } };
  const vehicles = plan.units.filter((u) => u.category === 'vehicle');
  const statics = plan.units.filter((u) => u.category === 'static');
  const parts = template.moving ? [vehicles] : PARTS.map((part) => vehicles.filter((u) => u.part === part));
  const owner = { side, country: template.country };
  const beside = { ...meta, threatPoints: 0 };
  const written = parts.filter((units) => units.length).map((units, i) => writeVehicles(context, units, {
    name: i ? `${name}-${units[0].part}` : name, route, ...orders, meta: i ? beside : meta,
  }, owner));
  statics.forEach((unit, i) => {
    const isMain = !written.length;
    written.push(writeStatic(context, unit, isMain ? name : `${name}-${i + 1}`, isMain ? meta : beside, owner));
  });
  return written[0];
}

function writeVehicles({ push }, units, { name, route = [], skill, orders, meta }, { side, country }) {
  return push('add_group', {
    side, country, name, pos: { x: units[0].x, y: units[0].y }, headingDeg: units[0].headingDeg,
    units: units.map((u) => ({ type: u.type, skill, pos: { x: u.x, y: u.y }, headingDeg: u.headingDeg })),
    ...(route.length && { route: route.map((p) => ({ pos: { x: p.x, y: p.y }, speedKmh: p.speedKmh, formation: 'On Road' })) }),
    orders, meta: { source: 'generated', ...meta },
  });
}

function writeStatic({ push }, unit, name, meta, { side, country }) {
  return push('add_static', {
    side, country, type: unit.type, name, pos: { x: unit.x, y: unit.y }, headingDeg: unit.headingDeg,
    meta: { source: 'generated', ...meta },
  });
}

function writeFighters({ world, scene, push, nameFor }, flight) {
  const { means } = world;
  push('add_flight', {
    side: means.side, country: means.country, type: flight.type, count: flight.count, player: false, start: 'air',
    name: nameFor('fighters'), pos: { x: flight.x, y: flight.y },
    route: flight.route.map(({ x, y, altM, speedKmh }) => ({ pos: { x, y }, altM, altRef: 'MSL', speedKmh })),
    meta: { source: 'generated', role: 'fighters', threatPoints: fighterPoints(flight.count), why: whyFighters(scene, flight) },
  });
}

/** A flight to place comes with its route. One that is there only gets a route if it has none and nobody touched it. */
function writeFlight({ world, push, nameFor }, flight) {
  const { base, route } = flight;
  const [, ...ahead] = route.points;
  const points = ahead.map((p, i) => ({
    pos: { x: roundM(p.x), y: roundM(p.y) }, name: p.name, speedKmh: flight.cruiseKmh, ...CRUISE_ALTITUDE[flight.category],
    ...(i === ahead.length - 1 && base.airfield && { type: 'land', airbaseId: base.airfield.id }),
  }));
  if (flight.group) {
    if (flight.routable) push('set_route', { group: { kind: 'group', id: flight.group.id }, points });
    return;
  }
  push('add_flight', {
    side: world.order.side, country: world.mission.countryOf(world.order.side), type: flight.type, count: flight.count, player: true,
    start: 'parkingCold', airbaseId: base.airfield.id, name: nameFor('flight'), route: points,
    meta: { source: 'generated', role: 'flight', why: whyRoute(flight) },
  });
}
