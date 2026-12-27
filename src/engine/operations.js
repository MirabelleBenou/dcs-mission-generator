/** Writes what was drawn as operations of the core. The only file of the generator that knows their names and their fields. */

import { clock } from '../core/views.js';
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
 * @returns {{ operations: { op: string, input: object }[], slots: Object<string, number> }} the operations in the order they must run
 *   (`$3.groupId` is what the fourth one returns), and which of them places each slot
 */
export function writeOperations(world, scene, forces, flights) {
  const operations = [];
  const slots = {};
  const push = (op, input) => operations.push({ op, input }) - 1;
  const context = { world, scene, push, nameFor: createNamer(new Set(world.mission.names)) };

  removeEarlierDraw(context);
  setClock(context);
  const objective = writeObjective(context, forces.airfield);
  if (objective) push('set_objective', objective);
  forces.groups.forEach((plan) => { slots[plan.slot] = writeForce(context, plan); });
  if (forces.fighters) slots.fighters = writeFighters(context, forces.fighters);
  flights.forEach((flight) => writeFlight(context, flight));
  return { operations, slots };
}

/** What an earlier draw placed, and nobody touched since, goes away first. */
function removeEarlierDraw({ world, push }) {
  const { mission, state, order } = world;
  const targets = state.meta.targets.filter((t) => t.source === 'generated' && t.id !== order.objective.targetId);
  const refs = [...mission.removedIds.map((id) => ({ kind: 'group', id })), ...targets.map((t) => ({ kind: 'target', id: t.id }))];
  if (refs.length) push('delete_objects', { refs, evenIfReferenced: true });
}

/** The equipment is that of the year: the mission takes the date of the order. */
function setClock({ world, push }) {
  const { date, startS } = world.order;
  const now = clock(world.state);
  if (date !== now.date || startS !== now.startS) push('set_date_time', { date, startS });
}

/** @returns {object|null} what to declare as the objective of the mission */
function writeObjective(context, airfield) {
  const { world, scene, nameFor, push } = context;
  const { objective } = scene;
  if (airfield) writeAirfield(context, airfield);
  if (objective.given) return objective.given;
  if (objective.template) {
    const notes = { role: 'objective', why: whyObjective(world, scene) };
    const index = writeTemplate(context, { ...objective, name: nameFor('objective') }, notes, world.means.side);
    return { groupId: `$${index}.groupIds.0` };
  }
  const { x, y, ...target } = objective.target || runwayTarget(objective, airfield);
  return { targetId: `$${push('add_target', { ...target, pos: { x, y }, source: 'generated' })}.targetId` };
}

const runwayTarget = ({ airfield }, { frame }) => ({
  kind: 'runway', x: frame.x, y: frame.y, headingDeg: frame.headingDeg, lengthM: frame.runway.lengthM, widthM: frame.runway.widthM,
  airfieldId: airfield.id,
});

/** The guns and missiles of an airfield, in one group; its stores and its parked aircraft, one static each. */
function writeAirfield({ world, scene, nameFor, push }, airfield) {
  const { airfield: field, level } = scene.objective;
  const { side, country } = world.means;
  const why = whyOnAirfield(field);
  if (airfield.defence.length) {
    push('add_group', {
      side, country, name: nameFor('airDefence'), pos: placeOf(airfield.defence[0]), orders: { alarm: level === 'easy' ? AUTOMATIC : RED },
      units: airfield.defence.map((u) => vehicle(u, world.tables.templates.skills[level])),
      meta: { source: 'generated', role: 'airDefence', level, threatPoints: airfield.points, why },
    });
  }
  [...airfield.stores, ...airfield.parked].forEach((unit) => push('add_static', {
    side, country, ...building(unit, nameFor('objective')), meta: { source: 'generated', role: 'objective', why },
  }));
}

/** @returns {number} the place of the operation */
function writeForce(context, plan) {
  const { world, scene, nameFor } = context;
  const { slot } = plan;
  const name = nameFor(slot in ROLE_OF_SLOT ? slot : 'airDefence');
  const notes = { role: ROLE_OF_SLOT[slot] || 'airDefence', why: whyOf(world, scene, plan) };
  return writeTemplate(context, { ...plan, name }, notes, slot === 'friendly' ? world.order.side : world.means.side);
}

function whyOf(world, scene, plan) {
  if (plan.route) return whyColumn(world, scene, plan);
  return plan.slot === 'friendly' ? whyFriends(world, scene, plan) : whyDefence(scene, plan);
}

/**
 * One group per part of a template, and one static for each building: a launcher needs its radar in its own group.
 * @returns {number} the place of the operation; its first group is the main one
 */
function writeTemplate({ push }, plan, notes, side) {
  const { template, name, route = [], units } = plan;
  const { alarm, dispersalS, skill } = template;
  const vehicles = units.filter((u) => u.category === 'vehicle');
  const statics = units.filter((u) => u.category === 'static');
  const parts = template.moving ? [vehicles] : PARTS.map((part) => vehicles.filter((u) => u.part === part));
  const groups = parts.filter((list) => list.length).map((list, i) => ({
    category: 'vehicle', name: i ? `${name}-${list[0].part}` : name, units: list.map((u) => vehicle(u, skill)),
    ...(route.length && { route: route.map((p) => ({ pos: placeOf(p), speedKmh: p.speedKmh, formation: 'On Road' })) }),
    orders: { alarm, ...(dispersalS && { dispersalS }) },
  }));
  if (statics.length) {
    groups.push({ category: 'static', units: statics.map((u, i) => building(u, groups.length || i ? `${name}-${i + 1}` : name)) });
  }
  return push('place_template', {
    templateId: template.id, level: template.level, side, country: template.country, threatPoints: template.threatPoints, groups,
    meta: { source: 'generated', ...notes },
  });
}

const placeOf = ({ x, y }) => ({ x: roundM(x), y: roundM(y) });
const vehicle = (unit, skill) => ({ type: unit.type, pos: placeOf(unit), headingDeg: unit.headingDeg, skill });
const building = (unit, name) => ({ type: unit.type, pos: placeOf(unit), headingDeg: unit.headingDeg, name });

function writeFighters({ world, scene, push, nameFor }, flight) {
  const { side, country } = world.means;
  return push('add_flight', {
    side, country, type: flight.type, count: flight.count, player: false, start: 'air', name: nameFor('fighters'), pos: placeOf(flight),
    route: flight.route.map((p) => ({ pos: placeOf(p), altM: p.altM, altRef: 'MSL', speedKmh: p.speedKmh })),
    meta: { source: 'generated', role: 'fighters', threatPoints: fighterPoints(flight.count), why: whyFighters(scene, flight) },
  });
}

/** A flight to place comes with its route. One that is there already only gets a route when it has none and nobody touched it. */
function writeFlight({ world, push, nameFor }, flight) {
  const { base, route, category, cruiseKmh } = flight;
  if (flight.group && !flight.routable) return;
  const [, ...ahead] = route.points;
  const points = ahead.map((p, i) => ({
    pos: placeOf(p), name: p.name, speedKmh: cruiseKmh, ...CRUISE_ALTITUDE[category],
    ...(i === ahead.length - 1 && base.airfield && { type: 'land', airbaseId: base.airfield.id }),
  }));
  if (flight.group) {
    push('set_route', { groupId: flight.group.id, points });
    return;
  }
  const { side } = world.order;
  push('add_flight', {
    side, country: world.mission.countryOf(side), type: flight.type, count: flight.count, player: true, start: 'parkingCold',
    airbaseId: base.airfield.id, name: nameFor('flight'), route: points,
    meta: { source: 'generated', role: 'flight', why: whyRoute(flight) },
  });
}
