/** Writes what was drawn as operations of the core. With the stage that clears the last draw, the only file that knows their fields. */

import { distance } from '../core/geo.js';
import { PAD_SERVICES } from '../core/pad-trucks.js';
import { supportInput } from '../core/support-place.js';
import { SESSION } from '../core/limits.js';
import { LINE_M, isUnderLine } from '../core/power-lines.js';
import { hasChannelFor } from '../core/radios.js';
import { SHIP_POINT } from '../core/session.js';
import { countryHas } from '../core/tables.js';
import { startValues } from '../core/triggers/recipes.js';
import { airbaseSides, clock } from '../core/views.js';
import { nameOfStop, shortOf, wordsFor, writeCarriages, writeMen } from './boarding.js';
import { altitudeOf } from './climb.js';
import { tieTo, whereAt } from './decks.js';
import { isBackToShip } from './flights.js';
import { fighterPoints } from './force.js';
import { channelsFor, tuneTeam } from './frequencies.js';
import { GENRES } from './genres.js';
import { roundDeg, roundM } from './geometry.js';
import { flyingS } from './hours.js';
import { createNamer, kindOfSlot } from './names.js';
import { followDraw } from './sentences.js';
import { deedOf, roleOfAi } from './tasks.js';
import { pieceOf, templateInput } from './templates.js';
import { huntedAs } from './together.js';
import { noteOf, tuningIn, usualMhz } from './tuning.js';
import {
  whyColumn, whyContact, whyDecoy, whyDefence, whyEscort, whyFighters, whyFleet, whyFriends, whyLate, whyObjective, whyOnAirfield,
  whyPad, whyPost, whyRoute, whySecond,
} from './why.js';

/** The role that a sort of group plays; every other one is air defence. */
const ROLE_OF = { close: 'close', patrol: 'patrol', late: 'patrol', convoy: 'patrol', decoy: 'patrol', friendly: 'friendly',
  second: 'objective' };
/** What a group that comes with an objective is, in the name of its site. */
const GUARD_NAMES = { close: 'GRD', guns: 'AD', escort: 'AD' };
/** Helicopters find their ship again at a point of their own, once it has gone so far. */
const SHIP_MOVED_M = 2000;
/** Alarm states of DCS. */
const [AUTOMATIC, RED] = [0, 2];
/** Between the initial point and the way out, helicopters stay under the radar of the site that they come for. */
const UNDER_RADAR_M = 30;
/** Where it passes under a power line that we know: high enough for the pylons, and still low. */
const OVER_LINES_M = LINE_M.crossM;
const ESCORT_WITHIN_KM = 60;
/**
 * The AI that has a target written for it takes nothing else further from its way than this. In DCS, on 31 December 2026, two Mi-24P went
 * for a patrol 2.6 km beside their way and died there, before they came to the guns that were theirs; another one, for a radar 18 km away.
 */
const HUNTS_WITHIN_KM = 2;

/**
 * @param {import('./world.js').World} world
 * @param {object} scene
 * @param {object} drawn { removals, before, front, airfield, groups, fighters, posts, namesFrom }: namesFrom, the first number of the sites
 * @param {object[]} flights each with its route
 * @returns {{ operations: { op: string, input: object }[], owners: (string|null)[], slots: Object<string, number>, refused: object[],
 *   notes: object }} the operations in the order they must run (`$3.groupId` is what the fourth one returns), the flight that each one is
 *   for, which of them places each slot, and what the next draw will need to know
 */
export function writeOperations(world, scene, drawn, flights) {
  const [operations, owners] = [[], []];
  const slots = {};
  let owner = null;
  const push = (op, input) => {
    owners.push(owner);
    return operations.push({ op, input }) - 1;
  };
  /** What is pushed meanwhile is for this flight. */
  const forFlight = ({ slot }, write) => {
    owner = slot;
    const done = write();
    owner = null;
    return done;
  };
  const context = { world, scene, push, forFlight, nameFor: createNamer(world.mission.names, drawn.namesFrom) };

  drawn.removals.forEach(({ op, input }) => push(op, input));
  const { date, startS } = world.order;
  const now = clock(drawn.before);
  // the equipment is that of the year: the mission takes the date of the order
  if (date !== now.date || startS !== now.startS) push('set_date_time', { date, startS });
  drawn.fleet?.operations.forEach((one) => writeFleet(context, drawn.fleet, one));
  const airbases = writeFront(context, drawn);
  const { site, friends, ...objective } = writeObjective(context, drawn.airfield);
  push('set_objective', objective);
  const fight = { site, friends, enemy: objective.groupId };
  const signals = [...world.mission.signals, ...writeSignal(context, fight)];
  if (scene.base.pad?.isNew) context.padId = writeFarp(context, scene);
  drawn.groups.forEach((plan) => { slots[plan.slot] = writeForce(context, plan); });
  if (drawn.fighters) slots.fighters = writeFighters(context, drawn.fighters);
  const isTeam = flights.some((f) => f.hours);
  context.flightNames = namesOf(flights, context.nameFor);
  // the men wait before anybody comes for them
  const isCarrying = Boolean(scene.objective.pickup), men = isCarrying ? writeMen(context, flights) : null;
  context.words = isCarrying ? wordsFor(world, flights) : new Map();
  context.late = drawn.groups.find(({ slot }) => slot === 'late');
  // in the order in which they were given their stands: those over the objective first
  const written = Object.fromEntries(flights.toSorted((a, b) => (b.part === 'main') - (a.part === 'main'))
    .map((flight) => [flight.slot, forFlight(flight, () => writeFlight(context, flight))]));
  const routes = flights.map(({ slot }) => written[slot].noted).filter(Boolean);
  // the first group of a site is the one that shoots; a hunter goes for the one that has the radar
  const firstOf = (target) => (target.isObjective ? objective.groupId : `$${slots[target.slot]}.groupIds.0`);
  const idOf = (target) => target.groupId ?? (target.isAirfield ? `$${context.airfield}.groupId`
    : withRadar(target, firstOf(target), { operations, tables: world.tables }));
  signals.push(...writeWaiting(context, fight, written));
  const refused = isTeam ? [...writeTasks(context, flights, written, idOf), ...lostSupports(flights, written)] : [];
  const lift = isCarrying ? writeCarriages(context, flights, { written, men, words: context.words }) : null;
  const given = isTeam ? writeRadios(context, flights, written) : { commonMhz: null, bySlot: {} };
  const together = isTeam ? packageOf(context, flights, written, idOf, given.commonMhz) : null;
  // the briefing finds each flight of a team by its slot
  if (together) flights.forEach(({ slot }) => { if (written[slot].index !== undefined) slots[slot] = written[slot].index; });
  followDraw({ ...drawn, tables: world.tables }, objective, operations).forEach(({ op, input }) => push(op, input));
  // last, when every frequency is given: each takes one that nobody has
  drawn.posts.forEach((post) => { slots[post.slot] = writePost(context, post); });
  // a column that is there before the players is no longer to be stopped
  const code = scene.objective.march?.isStopped ? 'DESTROY_OBJECTIVE' : GENRES[world.order.genre].success;
  const success = { code, ...objective, ...(friends !== undefined && { friendsId: friends }) };
  const notes = { airbases, routes, signals, success, tuned: tunedBy(context, flights, written, given),
    ...(lift && { lift }), ...(together && { package: together }) };
  return { operations, owners: owners.map((slot) => (slot === null ? null : written[slot].name)), slots, refused, notes };
}

/**
 * The ship that flights leave from, with its group, then the helicopter that guards it: before anything else that takes a number, for they
 * have the ones that it was given when it was tried.
 */
function writeFleet(context, { place }, { op, input }) {
  if (op === 'place_template') context.fleet = context.push(op, { ...input, meta: { ...input.meta, why: whyFleet(context.scene, place) } });
  else context.push(op, { ...input, unitId: `$${context.fleet}.unitIds.0` });
}

/** The names of the flights to place, by their slots: those of players first, as the order lists them. Whoever made it finds them again. */
function namesOf(flights, nameFor) {
  const rankOf = ({ crew, part }) => (crew !== 'ai' ? 0 : part === 'main' ? 1 : 2);
  return new Map(flights.filter(({ group }) => !group).toSorted((a, b) => rankOf(a) - rankOf(b))
    .map(({ slot }) => [slot, nameFor('flight')]));
}

/** The forward pad, with its trucks. @returns {string} the pad, for those who start and land there */
function writeFarp({ world, push, nameFor }, scene) {
  const { side } = world.order;
  const { pad } = scene.base;
  const name = nameFor('farp');
  const country = world.mission.countryOf(side);
  // a truck that was chosen for another side is not one of this country: the usual one comes
  const trucks = Object.fromEntries(Object.entries(world.order.players.farpTrucks ?? {})
    .filter(([role, type]) => PAD_SERVICES[role]?.includes(type) && countryHas(world.tables, country, 'vehicle', type)));
  const index = push('add_farp', {
    side, country, pos: placeOf(pad), kind: 'farp', headingDeg: roundDeg(pad.headingDeg), name,
    ...(Object.keys(trucks).length && { trucks }),
    meta: { source: 'generated', role: 'friendly', slot: 'farp', site: name, why: whyPad(world, scene) },
  });
  return `$${index}.unitId`;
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

/** What keeps the two forces asleep until the players come near. `waits`: the two, for the next draw to know them again. */
function writeWaiting({ world, scene, push }, { site, friends, enemy }, written) {
  const { contact } = scene.story;
  if (!contact?.waits) return [];
  const { distanceM, slots } = contact.waits, recipe = 'fightWaits', { lang, side } = world.order;
  const [groupId, otherId] = contact.stance === 'advances' ? [enemy, friends] : [friends, enemy];
  const flights = slots?.map((slot) => written[slot].ref ?? scene.flights.find((f) => f.slot === slot)?.group?.id).filter(Boolean);
  const index = push('add_trigger', { recipe, name: world.tables.triggerRecipes.recipes[recipe].title[lang],
    values: { groupId, otherId, distanceM, side, ...(flights?.length && { flights }) } });
  return [{ sentenceId: `$${index}.sentenceId`, site: site ?? '', waits: [groupId, otherId] }];
}

/**
 * Notes the draw in the mission. The next one starts from it: which airfields and which routes are ours, how often a slot was asked.
 * There, a slot is its groups: a place in the batch means nothing once the batch has run.
 */
export function noteDraw({ order, tries, refused, summary }, { operations, slots }) {
  const returned = { place_template: 'groupIds', add_flight: 'groupId', add_support: 'groupId' };
  const placed = Object.fromEntries(Object.entries(slots).map(([slot, i]) => [slot, `$${i}.${returned[operations[i].op]}`]));
  return { op: 'set_generator', input: { order, tries, slots: placed, refused, summary } };
}

/**
 * The group of a site that a hunter goes for, by the first one of the site: that one when it has a radar, else the one that does. The
 * armour that is the objective may have its radar in the group that guards it: told to hunt the first one, the AI would find no radar.
 */
function withRadar({ hunted }, first, { operations, tables }) {
  const [, index] = /^\$(\d+)\.groupIds\.0$/.exec(hunted ? first : '') ?? [];
  if (index === undefined) return first;
  const { groups } = operations[index].input;
  // each static of a site is a group of its own
  const pieces = groups.flatMap(({ category, units }) => (category === 'static' ? units.map((unit) => [unit]) : [units]));
  const ranks = pieces.map((units) => huntedAs(tables, units));
  return ranks[0] ? first : `$${index}.groupIds.${ranks.indexOf(Math.max(...ranks))}`;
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

/** @returns {object} what to declare as the objective of the mission, with the friends that face it and their site */
function writeObjective(context, airfield) {
  const { world, scene, nameFor, push } = context;
  const { objective } = scene;
  if (airfield) context.airfield = writeAirfield(context, airfield);
  if (objective.given) return { ...objective.given, ...writeFriends(context) };
  if (objective.pickup) return writeHolder(context);
  if (objective.template) {
    const site = nameFor('objective');
    const notes = { role: 'objective', slot: 'objective', why: whyObjective(world, scene) };
    const index = writeTemplate(context, { ...objective, name: site }, notes);
    (objective.guard || []).forEach((plan) => {
      const escort = { role: 'airDefence', slot: 'objective', why: whyEscort(plan) };
      writeTemplate(context, { ...plan, name: `${site}-${GUARD_NAMES[plan.slot]}`, site }, escort);
    });
    return { groupId: `$${index}.groupIds.0`, ...writeFriends(context) };
  }
  const { x, y, ...target } = objective.target || runwayTarget(objective);
  return { targetId: `$${push('add_target', { ...target, pos: { x, y }, source: 'generated' })}.targetId` };
}

/** The troops who hold the place where men get off: they are what the mission is about. */
function writeHolder(context) {
  const { world, scene, nameFor } = context, notes = { role: 'friendly', slot: 'objective', why: whyObjective(world, scene) };
  const at = writeTemplate(context, { ...scene.objective.holder, name: nameFor('friendly') }, notes, world.order.side);
  return { groupId: `$${at}.groupIds.0` };
}

/** The force to help, a site of its own: whoever takes ours in hand does not take the enemy's with it. */
function writeFriends(context) {
  const { world, scene, nameFor } = context;
  const { friends, isThere } = scene.objective;
  if (!friends) return {};
  if (isThere) return { friends: friends.group.id };
  const site = nameFor('friendly');
  const notes = { role: 'friendly', slot: 'friends', why: whyContact(world, scene) };
  return { site, friends: `$${writeTemplate(context, { ...friends, name: site }, notes, world.order.side)}.groupIds.0` };
}

const runwayTarget = ({ airfield, runway: { x, y, headingDeg, lengthM, widthM } }) => ({
  kind: 'runway', x, y, headingDeg, lengthM, widthM, airfieldId: airfield.id,
});

/**
 * The guns and missiles of an airfield, in one group; its stores and its parked aircraft, one static each: one site all the same.
 * @returns {number|undefined} the place of the operation that adds the guns
 */
function writeAirfield({ world, scene, nameFor, push }, airfield) {
  const { side, country } = world.means;
  const { level } = airfield;
  const site = nameFor('objective');
  const notes = { source: 'generated', slot: 'objective', site, why: whyOnAirfield(scene.objective.airfield) };
  const index = airfield.defence.length ? push('add_group', {
    side, country, name: site, pos: placeOf(airfield.defence[0]), orders: { alarm: level === 'easy' ? AUTOMATIC : RED },
    units: airfield.defence.map((u) => ({ ...pieceOf(u), skill: world.tables.templates.skills[level] })),
    meta: { ...notes, role: 'airDefence', level, threatPoints: airfield.points },
  }) : undefined;
  [...airfield.stores, ...airfield.parked].forEach((unit, i) => push('add_static', {
    side, country, ...pieceOf(unit), name: `${site}-${i + 1}`, meta: { ...notes, role: 'objective' },
  }));
  return index;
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
  if (plan.slot === 'late') return whyLate(world, scene, plan);
  if (plan.route || plan.isHalted) return whyColumn(world, scene, plan);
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
    ...(flight.startS && { startS: flight.startS }),
    route: flight.route.map((p) => ({ pos: placeOf(p), altM: p.altM, altRef: 'MSL', speedKmh: p.speedKmh })),
    meta: { ...notes, why: whyFighters(scene, flight) },
  });
}

/** A radar aircraft or a tanker: what the draw does not say of it is what the tool of the map would take. */
function writePost({ world: { state, tables, terrain, order: { side } }, push, nameFor }, post) {
  const { slot, kind, type, country, from, to, level } = post, name = nameFor(slot);
  return push('add_support', supportInput({ state, tables, terrain }, { side, kind, type, country, from: placeOf(from), to: placeOf(to),
    ...level, name, meta: { source: 'generated', role: 'support', slot, site: name, why: whyPost(post) } }));
}

/**
 * A flight to place comes with its route. One that is there already only gets a route when it has none, or still has the one we wrote.
 * @returns {{ index?: number, ref?: number|string, name: string, noted?: object }} index: the place of the operation that adds it; ref: its
 *   group, when its route is ours; noted: what we wrote, to know the next time what is still ours
 */
function writeFlight({ world, scene, push, flightNames, padId, words }, flight) {
  const { base, category, crew, hours } = flight;
  // of a route that is not ours, what we wrote last is still what tells it from ours
  if (flight.group && !flight.routable) return { name: flight.group.name, noted: flight.lastNote };
  const points = pointsOf(world, flight, padId, words.get(flight.slot));
  // beside a pad, in a row to the east, as `besidePad` found it clear
  const start = base.airfield ? { start: 'parkingCold', ...tieTo(base.airfield) }
    : base.isOnPad ? { start: 'parkingCold', padId } : { start: 'groundCold', pos: placeOf(base), headingDeg: 0 };
  const isAi = crew === 'ai';
  const deed = isAi && hours ? deedOf(world, flight) : null;
  // the hour that somebody gave is his; players take their place at the beginning, whatever the AI had been told before them; one that
  // waits to be called has no hour to start at
  const isCalled = Boolean(flight.group?.lateActivation);
  const startS = isCalled ? flight.startsS : flight.opensS || (isAi && hours ? hours.startS : 0);
  // the base and the hour that somebody chose are his at every draw: the note keeps ours, and never takes his for one of them
  const { startS: lastS, ...lastPlace } = flight.lastNote?.start ?? {};
  const isOurPlace = !flight.group || flight.isStartOurs || flight.isMoved;
  const place = base.airfield ? tieTo(base.airfield) : placeOf(base);
  const notedS = flight.opensS || isCalled ? lastS : startS;
  const noteFor = (groupId) => ({
    groupId, points: points.map(notedPoint),
    start: { ...(isOurPlace ? place : lastPlace), ...(notedS !== undefined && { startS: notedS }) },
    ...(hours && { role: flight.teamRole }),
  });
  if (flight.group) {
    const { id: groupId, name } = flight.group;
    if (flight.isMoved || Math.abs(flight.startsS - startS) > 1) {
      // from the new start, at the new hour, the last route may ask for what nobody can do: this one asks for no hour yet
      push('set_route', { groupId, points: points.map(({ etaS, ...point }) => point), touch: false });
      const from = flight.isMoved ? startingAs(start, startsAs(flight.group), base.airfield?.isDeck) : { start: startsAs(flight.group) };
      push('set_start', { groupId, ...from, ...(!isCalled && { startS }), touch: false });
    }
    push('set_route', { groupId, points, touch: false });
    if (deed?.task) push('set_task', { groupId, task: deed.task, touch: false });
    return { ref: groupId, name, noted: noteFor(groupId), deed };
  }
  const { side } = world.order;
  const name = flightNames.get(flight.slot);
  const role = isAi ? roleOfAi(world.tables, flight) : flight.role;
  const index = push('add_flight', {
    side, country: world.mission.countryOf(side), type: flight.type, count: flight.count, player: !isAi, role,
    ...(flight.isEarly && { anyYear: true }),
    ...start, ...(isAi && { startS }), name, route: points,
    meta: { source: 'generated', role: 'flight', slot: flight.slot, site: name,
      why: whyRoute(flight, scene.objective, world.order.startS) },
  });
  if (deed?.task) push('set_task', { groupId: `$${index}.groupId`, task: deed.task, touch: false });
  // with its men aboard, it would be too heavy with its tanks full
  if (flight.lift?.fuelShare) push('set_payload', { groupId: `$${index}.groupId`, fuelShare: flight.lift.fuelShare, touch: false });
  return { index, ref: `$${index}.groupId`, name, noted: noteFor(`$${index}.groupId`), deed };
}

/** What `set_start` calls the start that a flight has. */
const startsAs = ({ route: [{ type }] }) => (type === 'turningPoint' ? 'air' : type);
const HOT = new Set(['parkingHot', 'groundHot']);
/** From its new place, a flight starts as somebody chose: with its engines running, or on the runway. The draw itself only starts cold. */
const startingAs = ({ start: cold, ...place }, chosen, isDeck = false) => ({
  ...place,
  start: chosen === 'runway' && (place.airbaseId !== undefined || isDeck) ? 'runway' : HOT.has(chosen) ? cold.replace('Cold', 'Hot') : cold,
});

/** What is known again of a point: where it is, and at what hour or at what pace one comes to it. */
const notedPoint = ({ pos, altM, speedKmh, etaS, airbaseId, padId }) => (
  { ...pos, altM, speedKmh, ...(etaS !== undefined && { etaS }), ...(airbaseId && { airbaseId }), ...(padId && { padId }) });

/** The route as the core takes it: a pace, and an hour where one is kept. `words`: those of the men that it carries. */
function pointsOf(world, flight, padId, words) {
  const { base, route, category, kmh, overS, hours } = flight;
  const [, ...ahead] = route.points;
  const isLow = (name, i) => world.order.genre === 'airDefence' && category === 'helicopter'
    && (['IP', 'OBJ'].includes(name) || ahead[i - 1]?.name === 'OBJ');
  /** The leg on each side counts: between two points, DCS flies at the height of the next one. */
  const hasLine = (i) => [[route.points[i], ahead[i]], [ahead[i], ahead[i + 1]]]
    .some(([from, to]) => from && to && isUnderLine(world.terrain, from, to));
  const etaOf = (i) => {
    if (flight.isUnlocked) return undefined;
    if (i === 0 && hours) return Math.round(hours.onStationS - flyingS(flight, 1, route.key));
    if (i === 0) return overS === undefined ? undefined : hourOfFirst(flight);
    // a flight that stays where its men climb aboard, or get off, has an hour where it goes next: what it waits is then in its route
    if (route.points[i].waitS) return hourAt(i + 1);
    // the racetrack is flown once more to its end, then home
    return isOnStation(flight) && i + 1 === route.last ? Math.round(hours.untilS + flyingS(flight, route.key, route.last)) : undefined;
  };
  /** When it is at a point, from its hour over the objective. */
  const hourAt = (at) => {
    const key = route.points.findIndex((p) => p.name === 'OBJ'), fromS = hours?.onStationS ?? overS;
    if (fromS === undefined) return undefined;
    return Math.round(at <= key ? fromS - flyingS(flight, at, key) : fromS + flyingS(flight, key, at));
  };
  const isOnSea = (p) => isBackToShip(flight) && world.terrain.ground(p) === 'water';
  const points = ahead.map((p, i) => {
    const etaS = etaOf(i);
    return {
      // an hour comes with the pace: whoever is early waits on the ground, or on his racetrack
      pos: placeOf(p), name: words ? nameOfStop(words, p, i + 1) : p.name, speedKmh: p.kmh ?? kmh, ...(etaS !== undefined && { etaS }),
      ...altitudeOf(flight), ...(p.waitS && flight.crew === 'ai' && shortOf(p, route.points[i])), ...(isOnSea(p) && { altRef: 'MSL' }),
      ...(isLow(p.name, i) && { altM: hasLine(i) ? OVER_LINES_M : UNDER_RADAR_M }),
      ...(i === ahead.length - 1 && base.airfield && { type: 'land', ...tieTo(base.airfield) }),
      ...(i === ahead.length - 1 && base.isOnPad && { type: 'land', padId }),
    };
  });
  const ship = isBackToShip(flight) ? shipAtReturn(flight) : null;
  // the landing is tied to the ship, and written where it is at the start: the point before it says where to look for it, and when
  return ship ? points.toSpliced(-1, 0, { pos: placeOf(ship), name: SHIP_POINT, speedKmh: kmh, etaS: ship.atS, ...altitudeOf(flight),
    altRef: 'MSL' })
    : points;
}

/** Where the ship of a flight is when that one is back, and at what hour that is; null when it has hardly moved. */
function shipAtReturn(flight) {
  const { base: { airfield: deck }, category, crew, hours, part, overS, route: { minutes, minutesToObjective } } = flight;
  // the AI leaves as soon as it has fired; the players have their time over the objective, which the hours of a team count for everyone
  const stayS = SESSION[category].overMin * 60, isGone = crew === 'ai';
  const backS = hours ? hours.endS - (isGone && part === 'main' ? stayS : 0)
    : overS + (isGone ? 0 : stayS) + (minutes - minutesToObjective) * 60;
  const atS = Math.round(backS), place = whereAt(deck, atS);
  return distance(place, deck) < SHIP_MOVED_M ? null : { ...place, atS };
}

const isOnStation = ({ part }) => part === 'cap' || part === 'sead';

/** A flight waits on the ground, not over the enemy: it is at its first point at the hour that brings it over the objective on time. */
function hourOfFirst(flight) {
  return Math.round(flight.overS - flyingS(flight, 1, flight.route.points.findIndex((p) => p.name === 'OBJ')));
}

/**
 * What the flights of a team do once they are there. Players know it from their briefing, and see their racetrack; the AI needs to be told.
 * @param {{ [slot: string]: { ref?: number|string } }} written the group of each flight whose route is ours
 * @param {(target: object) => number|string} idOf the group that a target is
 * @returns {object[]} what the AI cannot do
 */
function writeTasks({ push, forFlight }, flights, written, idOf) {
  const refused = [];
  flights.filter((f) => written[f.slot].ref !== undefined).forEach((flight) => forFlight(flight, () => {
    const { part, target, route, hours, type } = flight;
    const { ref: groupId, deed } = written[flight.slot];
    const tell = (index, task, params, until) => push('add_task', { groupId, index, task, params, ...(until && { until }), touch: false });
    const job = deed?.job;
    if (job === 'engageGroup') tell(route.key, job, { targetId: idOf(target), weapon: 'antiRadarMissiles' });
    if (isOnStation(flight)) {
      const { altM } = altitudeOf(flight);
      tell(route.key, 'orbit', { pattern: 'raceTrack', altM, speedKmh: flight.kmh }, { atS: hours.untilS });
    }
    const led = flights.find((f) => f.slot === flight.leads);
    if (part === 'escort' && job) {
      const params = { targetId: written[led.slot].ref ?? led.group.id, engageWithinKm: ESCORT_WITHIN_KM, untilIndex: led.route.last };
      tell(route.key, job, params);
    }
    if (job === 'bombPoint') tell(route.key - 1, job, { pos: placeOf(target) });
    if (job === 'attackGroup') tell(route.key - 1, job, { targetId: idOf(target) });
    if (deed?.huntIndex !== undefined) {
      const params = { maxDistanceKm: HUNTS_WITHIN_KM };
      push('change_task', { groupId, index: 0, taskIndex: deed.huntIndex, params, auto: true, touch: false });
    }
    if (deed?.code) refused.push({ role: 'flight', code: deed.code, params: { type } });
  }));
  return refused;
}

/** The supports that somebody holds away from their flight, and those that are in their place after it. */
function lostSupports(flights, written) {
  const nameOf = (slot) => written[slot]?.name;
  return flights.flatMap(({ slot, part, serves, leaves, hours }) => {
    if (leaves) return [{ role: 'flight', code: 'SUPPORT_KEPT', params: { name: nameOf(slot), flight: nameOf(leaves), what: part } }];
    const served = isOnStation({ part }) && flights.find((f) => f.slot === serves);
    const minutes = served ? Math.round((hours.onStationS - served.hours.onStationS) / 60) : 0;
    return minutes > 0 ? [{ role: 'flight', code: 'SUPPORT_LATE', params: { name: nameOf(slot), flight: nameOf(serves), minutes } }] : [];
  });
}

/**
 * One frequency for each flight that we place, and one that the players share, on their first channels: that of the last draw as long as a
 * flight that somebody made his own has it, since nobody changes its radios.
 * @returns {ReturnType<typeof tuneTeam>} what was given
 */
function writeRadios({ world: { state, tables, mission, order }, push, forFlight }, flights, written) {
  // those that are given up count no more: what replaces them would tell them
  const isGivenUp = new Set(flights.filter((f) => f.isRetuned && !f.isChosen).map(({ group }) => group.id));
  const taken = mission.groups.filter(({ id }) => !isGivenUp.has(id)).map((g) => g.frequencyMhz).filter(Boolean);
  const lastMhz = lastCommonOf(state, order);
  const holds = ({ group, isRetuned }) => group?.players && !isRetuned && hasChannelFor(state, tables, group.id, lastMhz);
  const given = tuneTeam(flights, { tables, taken, sharedMhz: lastMhz !== null && flights.some(holds) ? lastMhz : null });
  const { commonMhz, bySlot } = given;
  flights.forEach(({ slot, type, crew, group, isRetuned, isChosen }) => forFlight({ slot }, () => {
    const { ref: groupId, index } = written[slot];
    const ownMhz = bySlot[slot] ?? (isChosen ? group.frequencyMhz : undefined);
    if (bySlot[slot] !== undefined) push('set_group', { groupId, frequencyMhz: ownMhz, touch: false });
    // of a flight that somebody equipped, the radios are his
    const set = crew === 'players' && (!group || isRetuned) ? channelsFor(type, { ownMhz, commonMhz }, tables) : null;
    const unitIds = group ? group.units.map(({ id }) => id) : `$${index}.unitIds`;
    if (set) push('set_radio', { unitIds, ...set, touch: false });
  }));
  return given;
}

const lastCommonOf = (state, order) => order.players.commonMhz ?? state.meta.generator?.summary?.package?.commonMhz ?? null;

/** Where each frequency comes from, for the next draw and for a training: `tuningIn` reads it. */
function tunedBy({ world: { state, tables, order } }, flights, written, { commonMhz, bySlot }) {
  const before = tuningIn(state, tables), isOld = commonMhz === lastCommonOf(state, order) && before.isCommonOld;
  return { ...(commonMhz && !isOld && { commonMhz }), flights: flights.flatMap(({ slot, type, category, group, isRetuned }) => {
    const groupId = written[slot].ref;
    if (!group || isRetuned) return [{ groupId, mhz: bySlot[slot] ?? usualMhz(tables, category, type) }];
    return group.meta?.source === 'generated' ? noteOf(groupId, before.of(group)) : [];
  }) };
}

/**
 * Who does what, for the briefing and the screen: those too whose route is their author's, at the hours that it has. One that has no route
 * at all, and that somebody locked, has nothing to tell.
 */
function packageOf({ world, scene }, flights, written, idOf, commonMhz) {
  const told = flights.filter((f) => !f.group || f.routable || f.fixed);
  // alone and without anybody over the objective, a flight has no hour to share
  if (told.length < 2 && !told.some((f) => f.part === 'main' && !f.fixed)) return null;
  const refOf = (served) => served && (written[served.slot].ref ?? served.group?.id);
  return {
    atS: told[0].hours.objectiveS, ...(commonMhz && { commonMhz }),
    flights: told.map((flight) => {
      const { slot, type, count, part, teamRole, crew, base, target, opensS, hours } = flight;
      const { startS, takeOffS, onStationS, untilS, lateS } = hours;
      const isOver = (part === 'main' || part === 'attack') && (!flight.fixed || flight.fixed.isOver);
      const forId = refOf(told.find((f) => f.slot === flight.serves));
      return {
        slot, name: written[slot].name, groupId: written[slot].ref, type, count, role: teamRole, crew,
        base: (base.airfield || base.pad)?.name ?? '', startS, takeOffS, onStationS, untilS, key: flight.route.key,
        ...(isOver && { atS: onStationS }), ...(forId !== undefined && { forId }),
        // no hour at its points: DCS counts them from its start, without the engines nor what it waits for when the others need it later
        ...((lateS || flight.isUnlocked) && { lateS: lateS || takeOffS - opensS }),
        // over the objective one goes for it; the hunters stay away, and what they hunt is told, be it the objective or not
        ...(target && (part === 'sead' || !target.isObjective) && { targetId: idOf(target) }),
        why: whyRoute(flight, scene.objective, world.order.startS),
      };
    }),
  };
}
