/** Writes what was drawn as operations of the core. With the stage that clears the last draw, the only file that knows their fields. */

import { pathLength } from '../core/geo.js';
import { startValues } from '../core/triggers/recipes.js';
import { airbaseSides, clock } from '../core/views.js';
import { fighterPoints } from './force.js';
import { GENRES } from './genres.js';
import { roundM } from './geometry.js';
import { createNamer, kindOfSlot } from './names.js';
import { pieceOf, templateInput } from './templates.js';
import {
  whyColumn, whyContact, whyDecoy, whyDefence, whyEscort, whyFighters, whyFriends, whyObjective, whyOnAirfield, whyRoute, whySecond,
} from './why.js';

/** The role that a sort of group plays; every other one is air defence. */
const ROLE_OF = { close: 'close', patrol: 'patrol', convoy: 'patrol', decoy: 'patrol', friendly: 'friendly', second: 'objective' };
/** What a group that comes with an objective is, in the name of its site. */
const GUARD_NAMES = { close: 'GRD', guns: 'AD', escort: 'AD', friends: 'FRD' };
/** Alarm states of DCS. */
const [AUTOMATIC, RED] = [0, 2];
/** Between the initial point and the way out, helicopters stay under the radar of the site that they come for. */
const UNDER_RADAR_M = 30;
const CRUISE_ALTITUDE = { helicopter: { altM: 100, altRef: 'AGL' }, plane: { altM: 4500, altRef: 'MSL' } };

/**
 * @param {import('./world.js').World} world
 * @param {object} scene
 * @param {object} drawn { removals, before, front, airfield, groups, fighters }
 * @param {object[]} flights each with its route
 * @returns {{ operations: { op: string, input: object }[], slots: Object<string, number>, notes: object }} the operations in the order
 *   they must run (`$3.groupId` is what the fourth one returns), which of them places each slot, and what the next draw will need to know
 */
export function writeOperations(world, scene, drawn, flights) {
  const operations = [];
  const slots = {};
  const push = (op, input) => operations.push({ op, input }) - 1;
  const context = { world, scene, push, nameFor: createNamer(world.mission.names) };

  drawn.removals.forEach(({ op, input }) => push(op, input));
  const { date, startS } = world.order;
  const now = clock(drawn.before);
  // the equipment is that of the year: the mission takes the date of the order
  if (date !== now.date || startS !== now.startS) push('set_date_time', { date, startS });
  const airbases = writeFront(context, drawn);
  const { site, friends, ...objective } = writeObjective(context, drawn.airfield);
  push('set_objective', objective);
  const signals = [...world.mission.signals, ...writeSignal(context, { site, friends, enemy: objective.groupId })];
  drawn.groups.forEach((plan) => { slots[plan.slot] = writeForce(context, plan); });
  if (drawn.fighters) slots.fighters = writeFighters(context, drawn.fighters);
  const routes = flights.map((flight) => writeFlight(context, flight)).filter(Boolean);
  // a column that is there before the players is no longer to be stopped
  const code = scene.objective.march?.isStopped ? 'DESTROY_OBJECTIVE' : GENRES[world.order.genre].success;
  const success = { code, ...objective, ...(friends !== undefined && { friendsId: friends }) };
  return { operations, slots, notes: { airbases, routes, signals, success } };
}

/** Smoke on demand, from the radio menu of DCS. The one of a site that stayed is still there. */
function writeSignal({ world, scene, push }, { site, friends, enemy }) {
  const { signal } = scene.story;
  if (!signal || world.mission.signals.length) return [];
  const recipe = 'radioCommand', { lang } = world.order;
  const { menuText } = startValues(world.tables, recipe, lang), name = world.tables.triggerRecipes.recipes[recipe].title[lang];
  const at = { kind: 'group', id: signal.on === 'friends' ? friends : enemy };
  const index = push('add_trigger', { recipe, name, values: { menuText, colour: signal.colour, at, side: world.order.side } });
  // between two forces of the user, it belongs to no site of ours: the next draw takes it away
  return [{ sentenceId: `$${index}.sentenceId`, site: site ?? '', ...signal, menuText }];
}

/**
 * Notes the draw in the mission. The next one starts from it: which airfields and which routes are ours, how often a slot was asked.
 * There, a slot is its groups: a place in the batch means nothing once the batch has run.
 */
export function noteDraw({ order, tries, refused, summary }, { operations, slots }) {
  const returned = { place_template: 'groupIds', add_flight: 'groupId' };
  const placed = Object.fromEntries(Object.entries(slots).map(([slot, i]) => [slot, `$${i}.${returned[operations[i].op]}`]));
  return { op: 'set_generator', input: { order, tries, slots: placed, refused, summary } };
}

/**
 * Only the airfields that change are written: those of the last draw go back to neutral, those of this one take their side.
 * @returns {{ airbaseId: number, side: string }[]} what to note: those of this draw, and those of earlier ones that stay as they are
 */
function writeFront({ world, push }, { before, front }) {
  const { heldSides } = world.mission;
  const [now, then] = [airbaseSides(before), airbaseSides(world.state)];
  const wanted = new Map(front.map(({ airbaseId, side }) => [airbaseId, side]));
  Object.keys(now).map(Number).forEach((airbaseId) => {
    const side = wanted.get(airbaseId) || then[airbaseId];
    if (side !== now[airbaseId]) push('set_airbase', { airbaseId, side });
  });
  return [...front, ...heldSides.filter((a) => !wanted.has(a.airbaseId))];
}

/** @returns {object} what to declare as the objective of the mission, with the site that it is and the friends that face it */
function writeObjective(context, airfield) {
  const { world, scene, nameFor, push } = context;
  const { objective } = scene;
  if (airfield) writeAirfield(context, airfield);
  if (objective.given) return { ...objective.given, ...writeFacing(context) };
  if (objective.template) {
    const site = nameFor('objective');
    const notes = { role: 'objective', slot: 'objective', why: whyObjective(world, scene) };
    const index = writeTemplate(context, { ...objective, name: site }, notes);
    (objective.guard || []).forEach((plan) => {
      const escort = { role: 'airDefence', slot: 'objective', why: whyEscort(plan) };
      writeTemplate(context, { ...plan, name: `${site}-${GUARD_NAMES[plan.slot]}`, site }, escort);
    });
    return { groupId: `$${index}.groupIds.0`, ...writeFacing(context, site) };
  }
  const { x, y, ...target } = objective.target || runwayTarget(objective);
  return { targetId: `$${push('add_target', { ...target, pos: { x, y }, source: 'generated' })}.targetId` };
}

/** The force to help: part of the site of the enemy that it faces, or a site of its own when that one was there. */
function writeFacing(context, ofEnemy) {
  const { world, scene, nameFor } = context;
  const { friends, isThere } = scene.objective;
  if (!friends) return {};
  if (isThere) return { friends: friends.group.id };
  const site = ofEnemy ?? nameFor('friendly');
  const plan = { ...friends, site, name: ofEnemy ? `${site}-${GUARD_NAMES.friends}` : site };
  const notes = { role: 'friendly', slot: ofEnemy ? 'objective' : 'friends', why: whyContact(world, scene) };
  return { site, friends: `$${writeTemplate(context, plan, notes, world.order.side)}.groupIds.0` };
}

const runwayTarget = ({ airfield, runway: { x, y, headingDeg, lengthM, widthM } }) => ({
  kind: 'runway', x, y, headingDeg, lengthM, widthM, airfieldId: airfield.id,
});

/** The guns and missiles of an airfield, in one group; its stores and its parked aircraft, one static each: one site all the same. */
function writeAirfield({ world, scene, nameFor, push }, airfield) {
  const { side, country } = world.means;
  const { level } = airfield;
  const site = nameFor('objective');
  const notes = { source: 'generated', slot: 'objective', site, why: whyOnAirfield(scene.objective.airfield) };
  if (airfield.defence.length) {
    push('add_group', {
      side, country, name: site, pos: placeOf(airfield.defence[0]), orders: { alarm: level === 'easy' ? AUTOMATIC : RED },
      units: airfield.defence.map((u) => ({ ...pieceOf(u), skill: world.tables.templates.skills[level] })),
      meta: { ...notes, role: 'airDefence', level, threatPoints: airfield.points },
    });
  }
  [...airfield.stores, ...airfield.parked].forEach((unit, i) => push('add_static', {
    side, country, ...pieceOf(unit), name: `${site}-${i + 1}`, meta: { ...notes, role: 'objective' },
  }));
}

/** @returns {number} the place of the operation that adds the main group */
function writeForce(context, plan) {
  const { world, scene, nameFor } = context;
  const { slot, guard = [] } = plan;
  const sort = kindOfSlot(slot);
  const name = nameFor(slot);
  const roleOf = (kind) => ROLE_OF[kind] || 'airDefence';
  const side = slot === 'friendly' ? world.order.side : world.enemy;
  const index = writeTemplate(context, { ...plan, name }, { role: roleOf(sort), slot, why: whyOf(world, scene, plan) }, side);
  guard.forEach((group) => {
    const notes = { role: roleOf(group.slot), slot, why: whyDefence(world, { ...scene, objective: plan }, group) };
    writeTemplate(context, { ...group, name: `${name}-${GUARD_NAMES[group.slot]}`, site: name }, notes);
  });
  return index;
}

function whyOf(world, scene, plan) {
  if (plan.slot === 'decoy') return whyDecoy(world, scene, plan);
  if (plan.route) return whyColumn(world, scene, plan);
  if (kindOfSlot(plan.slot) === 'second') return whySecond(world, scene, plan);
  return plan.slot === 'friendly' ? whyFriends(world, scene, plan) : whyDefence(world, scene, plan);
}

/** @returns {number} the place of the operation; its first group is the main one, and all of them are one site */
function writeTemplate({ world, push }, plan, notes, side = world.enemy) {
  const { template, name, site = name, units, route = [] } = plan;
  return push('place_template', templateInput({ ...template, units }, {
    side, name, route: route.map((p) => ({ pos: placeOf(p), speedKmh: p.speedKmh, formation: p.formation || 'On Road' })),
    meta: { source: 'generated', site, ...notes },
  }));
}

const placeOf = ({ x, y }) => ({ x: roundM(x), y: roundM(y) });

function writeFighters({ world, scene, push, nameFor }, flight) {
  const { side, country } = world.means;
  const name = nameFor('fighters');
  const notes = { source: 'generated', role: 'fighters', slot: 'fighters', site: name, threatPoints: fighterPoints(flight.count) };
  return push('add_flight', {
    side, country, type: flight.type, count: flight.count, player: false, role: 'cap', start: 'air', name, pos: placeOf(flight),
    route: flight.route.map((p) => ({ pos: placeOf(p), altM: p.altM, altRef: 'MSL', speedKmh: p.speedKmh })),
    meta: { ...notes, why: whyFighters(scene, flight) },
  });
}

/**
 * A flight to place comes with its route. One that is there already only gets a route when it has none, or still has the one we wrote.
 * @returns {object|null} the route written for a flight that was there, to know it again
 */
function writeFlight({ world, push, nameFor }, flight) {
  const { base, route, category, cruiseKmh } = flight;
  if (flight.group && !flight.routable) return null;
  const [, ...ahead] = route.points;
  const isLow = (name, i) => world.order.genre === 'airDefence' && category === 'helicopter'
    && (['IP', 'OBJ'].includes(name) || ahead[i - 1]?.name === 'OBJ');
  const points = ahead.map((p, i) => ({
    pos: placeOf(p), name: p.name, ...(i || flight.overS === undefined ? { speedKmh: cruiseKmh } : { etaS: hourOfFirst(flight) }),
    ...CRUISE_ALTITUDE[category], ...(isLow(p.name, i) && { altM: UNDER_RADAR_M }),
    ...(i === ahead.length - 1 && base.airfield && { type: 'land', airbaseId: base.airfield.id }),
  }));
  if (flight.group) {
    const { id: groupId } = flight.group;
    push('set_route', { groupId, points, touch: false });
    const noted = ({ pos, altM, speedKmh, etaS, airbaseId }) => (
      { ...pos, altM, ...(etaS === undefined ? { speedKmh } : { etaS }), ...(airbaseId && { airbaseId }) });
    return { groupId, points: points.map(noted) };
  }
  const { side } = world.order;
  const name = nameFor('flight');
  // beside a pad, in a row to the east, as `besidePad` found it clear
  const start = base.airfield ? { start: 'parkingCold', airbaseId: base.airfield.id }
    : { start: 'groundCold', pos: placeOf(base), headingDeg: 0 };
  push('add_flight', {
    side, country: world.mission.countryOf(side), type: flight.type, count: flight.count, player: true, role: flight.role,
    ...start, name, route: points,
    meta: { source: 'generated', role: 'flight', slot: flight.slot, site: name, why: whyRoute(flight) },
  });
  return null;
}

/** A flight waits on the ground, not over the enemy: it is at its first point at the hour that brings it over the objective on time. */
function hourOfFirst({ overS, route: { points }, cruiseKmh }) {
  const over = points.findIndex((p) => p.name === 'OBJ');
  return Math.round(overS - pathLength(points.slice(1, over + 1)) / 1000 / cruiseKmh * 3600);
}
