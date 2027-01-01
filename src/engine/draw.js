/** The generator: from an order to a batch of operations. It changes nothing by itself. */

import { distance } from '../core/geo.js';
import { aircraftFacts } from '../core/budget.js';
import { clock } from '../core/views.js';
import { baseInSession, basesForMen, candidateBases } from './bases.js';
import { placeDefence, placeSecond } from './defence.js';
import { clearLastDraw } from './clean.js';
import { withClimb } from './climb.js';
import { furnishAirfield } from './airfield.js';
import { lateGroup, placeAside, placeLate } from './aside.js';
import { forwardPad } from './farp.js';
import { placeFighters } from './fighters.js';
import { beginnings } from './fleet.js';
import { chooseApproach, flownM, isOverFriends, routeFlights, settleFlights } from './flights.js';
import { chooseForce, fighterPoints, fightersFor, leastEscort } from './force.js';
import { placeFriends } from './friends.js';
import { drawFront, withFront } from './front.js';
import { GENRES } from './genres.js';
import { givenScene } from './given.js';
import { createGround } from './ground.js';
import { BRUSH_M, FAR_FROM_ASKED_M, FUEL_ON_THE_WAY } from '../core/limits.js';
import { longestWayM, neededMin, startUpMinOf } from '../core/session.js';
import { laneOf } from './contact.js';
import { settledIn } from './landing.js';
import { acrossLine } from './line.js';
import { isKept, withOwnWay } from './kept.js';
import { LATE_HOME_MIN, withRealRoom } from './hours.js';
import { caught } from './net.js';
import { placeDecoy } from './march.js';
import { kindOfSlot, missionName } from './names.js';
import { chooseScene } from './objective.js';
import { noteDraw, writeOperations } from './operations.js';
import { placePosts } from './posts.js';
import { SESSION_MIN, isInPeriod, readOrder } from './order.js';
import { createRandom } from './random.js';
import { placeColumn } from './roads.js';
import { followHours } from './sentences.js';
import { expectedS, firstOver, meetFurther, meetSooner, settleStory, timeFlights, waitForFlights } from './story.js';
import { filledAtM } from '../core/refuel-point.js';
import { strikesGround, withSomebodyToLead } from './team.js';
import { oneAfterTheOther, overPlace, ownTarget, pastTheHunters, routeOthers, withoutTheirFlight } from './together.js';
import { ARMED_CLEARANCE_M, armedPlaces, placesNear } from './troops.js';
import { circleOf, covers, isLongArm } from '../core/threats.js';
import { whyObjective } from './why.js';
import { firstOnItsWay, onTheWayIn } from './way-in.js';
import { createWorld } from './world.js';

/** The stage that places each sort of group; every other one is a defence. */
const PLACERS = { patrol: placeColumn, convoy: placeColumn, decoy: placeDecoy, friendly: placeFriends, second: placeSecond };
const ON_ROADS = new Set(['patrol', 'convoy', 'decoy']);
/** At its usual pace, a column is then further than one looks around a waypoint. */
const COLUMN_PASSED_MIN = 4;
/** Nobody of the enemy stands on the road of his own column. */
const ROAD_SIDE_M = 40;
/** Each time the players meet a column further on, their way is a little longer again. */
const MEETINGS_TO_TRY = 3;
/** The fighters that come for a team are there from so long before H, and until as long after. */
const FIGHTERS_AROUND_S = 10 * 60;
/** A session is given to the next five minutes. */
const SESSION_STEP_MIN = 5;
const SESSIONS_TO_TRY = 8;
/** Below, a helicopter has nothing that reaches a site without flying over it: see `weight` in threat_weights.json. */
const ATTACK_HELICOPTER = 2;

/**
 * Draws a mission: the operations that place it, and why. Same input, same output.
 *
 * @param {object} order see ARCHITECTURE.md, section 8
 * @param {{ terrain: object, state: object, tables: object, tries?: Object<string, number>, namesFrom?: number }} context
 *   tries: how many times each slot was asked again; raising one draws that group again and leaves the others where they are
 *   namesFrom: the number of the first site, 1 when it is not said
 * @returns {{ operations: { op: string, input: object }[], name: { fr: string, en: string }|null,
 *             refused: { role: string, code: string, params?: object }[], summary: object }}
 */
export const draw = (order, context) => compose(order, context, true);

/** @param {boolean} isAdvising is the session that it takes looked for, when this one is too short? */
function compose(order, context, isAdvising) {
  const { terrain, state, tables, tries = {} } = context;
  const read = readOrder(order, clock(state));
  if (read.problem) return nothing('order', read.problem);
  if (!terrain) return nothing('order', { code: 'NO_TERRAIN' });
  const random = (slot, retry = tries[slot] || 0) => createRandom(read.order.seed, slot, retry);
  // the world without the last draw, with the ship that the flights are to leave from, if they are to leave from one
  const { bare, empty, chosen, begun } = firstThatHolds(read.order, { state, terrain, tables, random });
  if (chosen.code) return nothing('objective', chosen, [...begun.refused, ...bare.players.refused]);
  const settled = settleFlights(empty, chosen);
  // those who take men go as many times as the places that were found leave them
  const going = chosen.objective.pickup ? settledIn(settled.flights, chosen.objective) : settled.flights;
  const placed = { ...chosen, flights: going, others: withSomebodyToLead({ ...settled, flights: going }) };
  placed.bases = [...(settled.flights.length ? settled.flights : [chosen]), ...settled.others].map((f) => f.base);

  const front = drawFront(bare, placed);
  const world = { ...bare, mission: withFront(bare.mission, front) };
  const withApproach = (goal) => {
    const circles = [...knownCircles(world.mission, goal.objective), ...circlesOf([goal.objective])];
    // the enemy waits for a team on the way that its first flight takes, be it that of its author
    const [first] = world.players.isTeam ? goal.flights.filter((f) => f.part === 'main') : [];
    const own = first && isKept(first) ? withOwnWay(world, first, goal.objective, circles) : null;
    return { ...goal, approach: own?.fixed?.isOver ? own.route : chooseApproach(random('approach'), world, goal, circles) };
  };
  const ground = createGround(terrain, world.mission, tables);
  let planned = settleStory({ ...world, ground }, withApproach(placed));
  if (!planned) return nothing('objective', { code: 'NO_ROAD' }, bare.players.refused);
  const firstMeetingS = planned.story.meeting?.atS;
  // the place where a column of the user is met, before anything is placed around it
  for (let i = 0; i < MEETINGS_TO_TRY; i++) {
    const further = meetFurther(world, planned, [{ overS: expectedS(world, planned) }]);
    if (!further) break;
    planned = withApproach(further);
  }
  const defended = (goal, leftOut) => {
    const forces = placeForces(world, goal, random, { tries, leftOut });
    const routeTo = (other) => routeAll((slot = 'route') => random(slot, tries.route || 0), world, other, forces);
    let [met, routed] = [goal, routeTo(goal)];
    for (let i = 0; i < MEETINGS_TO_TRY; i++) {
      const further = meetFurther(world, met, timeFlights(world, met, routed.flights));
      if (!further) break;
      [met, routed] = [further, routeTo(further)];
    }
    if (world.players.isTeam) {
      const { goal: roomy, routed: wide } = roomier(world, met, routed, routeTo) ?? { goal: met, routed };
      routed = clearAtTheirHour(world, roomy, wide, routeTo) ?? wide;
    }
    return { forces, met, routed };
  };
  const drawn = onTheWayIn(planned, defended);
  // everything is placed again around a place that is another one
  const sooner = meetSooner(world, drawn.met, drawn.routed.flights, firstMeetingS);
  const again = sooner && onTheWayIn(withApproach(sooner), defended);
  const { forces, met, routed } = again && again.met.story.meeting.atS < drawn.met.story.meeting.atS ? again : drawn;
  // the players' routes are known: what is on its way is set by them, around what stands there now
  [...forces.groups, ...forces.groups.flatMap((plan) => plan.guard || [])].forEach((plan) => ground.occupy(plan));
  let scene = waitForFlights({ ...world, ground }, met, timeFlights(world, met, routed.flights));
  const timed = timeFlights(world, scene, routed.flights);
  const flights = world.players.isTeam
    ? withoutTheirFlight(world, scene.objective, pastTheHunters(timed, everyCircle(world, scene, forces))) : timed;
  if (forces.comeLater) callFighters(random('fighters'), world, scene, forces, flights);
  if (scene.objective.pickup) scene = withHour({ ...world, ground }, random('late'), scene, forces, flights);
  // once everybody of the enemy has his place
  const { posts, refused: withoutPost } = placePosts(random, world,
    { scene, forces, flights, tries, circles: everyCircle(world, scene, forces) });

  // the reasons speak of the axis that is flown
  const main = flights.filter((f) => f.part === 'main');
  const first = firstOnItsWay(flights);
  const flown = first ? { ...scene, approach: first.route } : scene;
  const written = writeOperations(world, flown, {
    ...forces, posts, front, removals: begun.cleared.removals, fleet: begun, before: state, namesFrom: context.namesFrom,
  }, flights);
  const late = whyLong(empty, world, { scene, main, flights });
  // the session that is advised is only looked at: nobody will write that one
  const kept = isAdvising ? caught(written.operations, written.owners, { state, terrain, tables }, servedIn(written.notes))
    : { operations: written.operations, refused: [], moved: (value) => value, noted: (value) => value };
  if (!kept.operations.some(({ op }) => op === 'set_objective')) return nothing('objective', { code: 'NO_PLACE' }, kept.refused);
  const refused = [
    ...kept.refused, ...begun.refused, ...(isAdvising ? late.map((one) => withSession(one, order, context)) : late),
    ...bare.players.refused, ...settled.refused, ...padsMissed(flights), ...forces.refused, ...withoutPost, ...routed.refused,
    ...written.refused, ...lateAi(world, flights), ...ownHours(flights), ...keptApart(flights), ...keptElsewhere(flights),
    ...beyondFuel(world, flights), ...warnings(world, scene, flights),
  ];
  const notes = kept.noted(written.notes);
  const slots = placesOf(kept.moved(asRefs(written.slots)));
  const isThere = ({ groupId }) => groupId !== undefined;
  const summary = { ...summarize(world, flown, forces, flights), ...notes, routes: notes.routes.filter(isThere),
    tuned: { ...notes.tuned, flights: notes.tuned.flights.filter(isThere) } };
  const batch = [...kept.operations, noteDraw({ order, tries, refused, summary }, { operations: kept.operations, slots })];
  return {
    operations: isAdvising ? [...batch, ...followHours(batch, { state, terrain, tables }, read.order)] : batch,
    name: missionName(random('name'), read.order.startS),
    refused,
    summary: { ...summary, slots },
  };
}

/**
 * The first way to begin that finds an objective: with a ship at sea when the order wants one, at one place or another; the last way is
 * without any.
 */
function firstThatHolds(order, { state, terrain, tables, random }) {
  const cleared = clearLastDraw(state, order, { terrain, tables }), context = { terrain, tables };
  const worldOf = (from, without) => ({ ...createWorld(from, without, context), randomOf: random });
  const wanted = { ...order, objective: cleared.objective };
  let tried = null;
  for (const begun of beginnings(wanted, cleared, context, { random: random('fleet'), worldOf })) {
    const bare = worldOf(begun.order, begun.cleared), empty = { ...bare, ground: createGround(terrain, bare.mission, tables) };
    tried = { bare, empty, begun, chosen: sceneOf(empty, random('objective')) };
    if (!tried.chosen.code) break;
  }
  const { begun, chosen } = tried;
  if (chosen.code || !begun.shipNear) return tried;
  // no place at sea held: the objective is one that the sea comes close to, if any holds, and the ship goes as near to it as the sea does
  const { near, groupId, targetId } = begun.order.objective;
  // a target that was given stays, and no objective near a place that the sea does not come to is any closer to it
  const isOpen = groupId === undefined && targetId === undefined && !begun.shipReaches(chosen.objective)
    && (!near || begun.shipReaches(near));
  const close = isOpen ? sceneOf({ ...tried.empty, shipReaches: begun.shipReaches }, random('objective')) : chosen;
  const nearer = begun.shipNear((close.code ? chosen : close).objective);
  if (!nearer) return tried;
  const bare = worldOf(nearer.order, nearer.cleared), empty = { ...bare, ground: createGround(terrain, bare.mission, tables) };
  const again = sceneOf(empty, random('objective'));
  // how far the ship stands is told from the objective that is kept
  return again.code ? tried : { bare, empty, begun: { ...nearer, refused: nearer.toldFrom(again.objective) }, chosen: again };
}

/** The name of the flight that each support is there for. */
function servedIn({ package: team }) {
  const names = new Map((team?.flights ?? []).map(({ groupId, name }) => [groupId, name]));
  return new Map((team?.flights ?? []).filter(({ forId }) => names.has(forId)).map(({ name, forId }) => [name, names.get(forId)]));
}

/** The operation that places each slot, called as any value that it would return. */
const asRefs = (slots) => Object.fromEntries(Object.entries(slots).map(([slot, index]) => [slot, `$${index}.groupId`]));
const placesOf = (refs) => Object.fromEntries(Object.entries(refs).map(([slot, ref]) => [slot, Number(ref.slice(1, ref.indexOf('.')))]));

const nothing = (role, { code, params }, more = []) => ({
  operations: [], name: null, refused: [{ role, code, ...(params && { params }) }, ...more], summary: null,
});

/** Every range that a way should keep out of, once the enemy is placed. */
const everyCircle = (world, goal, forces) => {
  const isAll = Boolean(goal.objective.pickup);
  return [...knownCircles(world.mission, goal.objective, isAll), ...circlesOf(sitesOf(goal, forces), isAll)];
};

/** The flights over the objective first; the others of a team go around them. In the order of the order. */
function routeAll(random, world, goal, forces) {
  const circles = everyCircle(world, goal, forces);
  const all = [...goal.flights, ...goal.others];
  const main = routeFlights(random, world, { ...goal, flights: all.filter((f) => f.part === 'main') }, circles);
  if (!world.players.isTeam) return { flights: main.map(withClimb), refused: [] };
  const ways = main.map((f) => (isKept(f) ? withOwnWay(world, f, goal.objective, circles) : f));
  const target = { ...goal.objective, isObjective: true };
  const over = oneAfterTheOther(ways, { circles, terrain: world.terrain }).map((f) => (
    f.fixed ? { ...f, target: ownTarget(world, f, target) } : withClimb({ ...f, target, route: overPlace(f.route) })));
  const around = { ...goal, others: all.filter((f) => f.part !== 'main') };
  const { flights, refused } = routeOthers(random, world, around, { main: over, forces, circles });
  return { flights: [...over, ...flights].sort((a, b) => a.slot.localeCompare(b.slot)), refused };
}

/**
 * The ways again, once H is known, when those who go over the objective were short of room for a way back of their own, or are home late
 * for a way with detours: null when they are neither, or when H would come later for it, or somebody home.
 * @returns {{ goal: object, routed: object } | null} `goal`: what these ways were asked for
 */
function roomier(world, goal, { flights }, routeTo) {
  const { sessionMin } = world.order, timed = timeFlights(world, goal, flights), given = withRealRoom(timed, sessionMin);
  const roomOf = ({ slot }) => given.find((f) => f.slot === slot).longestM;
  if (given.every((f, i) => f.longestM === flights[i].longestM)) return null;
  const roomy = { ...goal, flights: goal.flights.map((f) => ({ ...f, longestM: roomOf(f) })) }, next = routeTo(roomy);
  const isLater = timeFlights(world, goal, next.flights).some(({ slot, part, hours }) => {
    const was = timed.find((f) => f.slot === slot).hours;
    return hours.objectiveS > was.objectiveS || (part === 'main' && hours.endS > Math.max(was.endS, sessionMin * 60));
  });
  return isLater ? null : { goal: roomy, routed: next };
}

/**
 * The ways again, once H is known, when planes that open the way or helicopters over the objective do not come at the hour that the
 * others count on, because they start later or because their hour is an author's: the way of the planes keeps clear of the helicopters at
 * the hours when both are there. Null when everybody comes at his usual hour.
 */
function clearAtTheirHour(world, goal, { flights }, routeTo) {
  const timed = timeFlights(world, goal, flights), isApart = (s) => Math.abs(s) > APART_S;
  const known = new Map(timed.flatMap(({ slot, part, isBehind, hours, afterS = 0 }) => {
    const late = part === 'main' ? hours.onStationS - hours.objectiveS - afterS : 0;
    if (isApart(late)) return [[slot, { apartS: late }]];
    return part === 'attack' && isBehind ? [[slot, { leavesS: hours.takeOffS - hours.objectiveS }]] : [];
  }));
  const hasRotors = timed.some((f) => f.part === 'main' && f.category === 'helicopter');
  if (!known.size || !hasRotors || !timed.some((f) => f.part === 'attack' && !f.fixed)) return null;
  const at = (list) => list.map((f) => ({ ...f, ...known.get(f.slot) }));
  return routeTo({ ...goal, flights: at(goal.flights), others: at(goal.others) });
}

/** The men are on the ground by then, or it is too late: so much after the last of them gets off, when everybody does as was reckoned. */
const SPARE_S = 10 * 60;
/** An hour is given to the five minutes of the clock. */
const ROUND_S = 5 * 60;

/**
 * The hour by which the men have to be on the ground, once the ways are known, and in a hard mission the patrol that is there after it.
 * Nothing of it changes what stands there already.
 * @returns {object} the scene, with `byS` in its story
 */
function withHour(world, random, scene, forces, flights) {
  const { order } = world, { late: group } = forces, carrying = flights.filter((f) => f.lift && f.part === 'main');
  const lastS = (f) => (f.hours?.onStationS ?? f.overS) + (f.route.points.find(({ name }) => name === 'OBJ')?.waitS ?? 0);
  const latestS = carrying.length ? Math.max(...carrying.map(lastS)) : order.sessionMin * 30;
  const byS = Math.ceil((order.startS + latestS + SPARE_S) / ROUND_S) * ROUND_S - order.startS, told = { ...scene, story: { ...scene.story, byS } };
  if (!group) return told;
  const plan = placeLate(random, world, { ...scene, placed: forces.groups.flatMap(({ units }) => units) }, group, byS);
  if (plan) {
    forces.groups.push(plan);
    forces.points += plan.points;
  } else forces.refused.push({ role: 'late', code: 'NO_ROAD' });
  return told;
}

/** The fighters that come for a team: around H, and nobody waits for them all the mission long. Without any flight, there is no H. */
function callFighters(random, world, scene, forces, flights) {
  const atS = firstOver(flights);
  const stay = flights.length ? { fromS: atS - FIGHTERS_AROUND_S, untilS: atS + FIGHTERS_AROUND_S } : undefined;
  forces.fighters = placeFighters(random, world, scene, forces.comeLater, stay);
  if (forces.fighters) forces.points += fighterPoints(forces.comeLater);
  else {
    forces.refused.push({ role: 'fighters', code: 'NO_PLACE' });
    forces.forTheSky = 0;
  }
}

function sceneOf(world, random) {
  const { groupId, targetId } = world.order.objective;
  // a mission of transport is about those who can take somebody
  if (world.order.genre === 'transport' && !world.players.flights.some((f) => f.lift)) return { code: 'NOBODY_CARRIES' };
  if (groupId !== undefined || targetId !== undefined) return givenScene(world, random);
  const { keptMen } = world.mission;
  return chooseScene(world, random, world.order.genre === 'transport' && keptMen.length ? basesForMen(world, random, keptMen[0])
    : candidateBases(world, random));
}

/** Everything on the ground and in the air but the players. Each group has its own stream of numbers; those of `leftOut` find no place. */
function placeForces(world, scene, random, { tries, leftOut }) {
  const { objective, approach } = scene;
  const { mission, players, order, means } = world;
  const filled = mission.filledAround(objective);
  const ground = createGround(world.terrain, mission, world.tables);
  const airfield = objective.airfield && !filled.has('objective') ? furnishAirfield(objective, { ...world, ground }, approach.ip) : null;
  const parts = [...partsOf(objective), ...(airfield ? [airfield] : [])];
  const spent = parts.reduce((sum, part) => sum + (part.points ?? part.template?.threatPoints ?? 0), 0);
  const budget = world.budgetAt(objective);
  // the fighters that were asked for are there for those who keep the sky: these take no point from what stands on the ground
  const keepSky = [...scene.flights, ...scene.others].filter((f) => !strikesGround(f)).reduce((sum, f) => sum + f.count, 0);
  const met = !order.extras.fighters || filled.has('fighters') ? 0 : fightersFor(keepSky, order.difficulty);
  // the patrol that comes once the men have had their time is part of what they meet
  const late = objective.pickup && order.difficulty === 'hard' && !filled.has('late') ? lateGroup(world, budget - spent) : null;
  const force = chooseForce(random('force'), {
    kind: scene.kind, defends: GENRES[order.genre].defends, template: objective.template?.id,
    budget, spent, left: Math.max(0, budget - spent - (late?.points ?? 0)), aircraft: players.aircraft,
    canSuppress: players.canSuppress, isHunted: players.huntsOnly,
    units: mission.keptUnits + parts.reduce((sum, part) => sum + (part.units ? part.units.length : 0), 0),
    extras: { ...order.extras, ...(met && { fighters: false }) }, covering: rangesOver(mission, objective, airfield), filled,
    baseM: Math.min(...scene.bases.map((b) => distance(b, objective))),
  }, means);
  const wanted = [...force.groups, ...(order.extras.friendly && !filled.has('friendly') ? [{ slot: 'friendly' }] : [])];
  const plans = placeSlots(world, scene, wanted, airfield, random, { tries, leftOut });
  const comeLater = players.isTeam ? met || force.fighters : 0;
  const fighters = force.fighters && !comeLater ? placeFighters(random('fighters'), world, scene, force.fighters) : null;

  const groups = [...plans.values()].filter(Boolean);
  const points = spent + groups.reduce((sum, plan) => sum + pointsOf(plan), 0) + (fighters ? fighterPoints(fighters.count) : 0);
  return {
    airfield, fighters, groups, points, comeLater, late, forTheSky: fighterPoints(met),
    unspent: { points: Math.max(0, budget - points - (met ? 0 : fighterPoints(comeLater))), code: force.unspentCode },
    refused: [
      ...(airfield && !objective.level ? [{ role: 'airDefence', code: 'BUDGET_SPENT' }] : []), ...withoutEscort(world, objective),
      ...force.refused,
      ...notPlaced(plans), ...(force.fighters && !fighters && !comeLater ? [{ role: 'fighters', code: 'NO_PLACE' }] : []),
    ],
  };
}

/** What reaches far and was there. A column that is the objective is met there with its escort, and not where it starts. */
function knownCircles(mission, { group, x, y }, isAll = false) {
  const isMetElsewhere = Boolean(group) && distance(group, { x, y }) > 1;
  const comesWithIt = (g) => g.id === group.id || (Boolean(g.meta?.site) && g.meta.site === group.meta?.site);
  return mission.threats.filter((t) => isLongArm(t.rangeM) || (isAll && t.rangeM > 0))
    .map((t) => circleOf(isMetElsewhere && comesWithIt(mission.group(t.id)) ? { ...t, x, y } : t));
}

/** What makes the objective: itself, the escort of a column, the force that faces it, when we place them. */
const partsOf = ({ guard = [], friends, isThere, stands = [], ...objective }) => [objective, ...guard,
  ...(friends && !isThere ? [friends] : []), ...stands];

/** A column that we place and that nothing covers: it is said, with why. */
const withoutEscort = ({ means }, { way, escort }) => (!way || escort ? [] : [leastEscort(means)
  ? { role: 'escort', code: 'BUDGET_SPENT' } : { role: 'escort', code: 'NOT_IN_SERVICE', params: { year: means.year } }]);

const pointsOf = (plan) => [plan, ...(plan.guard || [])].reduce((sum, group) => sum + (group.points || 0), 0);

/** One more group that finds no place is part of what is not spent; the first of its sort is missing, and that is said. */
const notPlaced = (plans) => [...plans].filter(([slot, plan]) => !plan && slot === kindOfSlot(slot))
  .map(([role]) => ({ role, code: ON_ROADS.has(role) ? 'NO_ROAD' : 'NO_PLACE' }));

/** The ranges that already cover the objective: its own, that of its airfield, those of the groups that were there. */
function rangesOver(mission, objective, airfield) {
  const own = [...[objective, ...(objective.guard || [])].map((part) => part.template?.rangeM), airfield && airfield.rangeM];
  return [...own, ...mission.threatsOver(objective).map((t) => t.rangeM)].filter(Boolean);
}

/**
 * The groups asked again are placed last, around the others: that is what keeps the others still.
 * @returns {Map<string, object|null>} a plan per slot, or null where nothing fits
 */
function placeSlots(world, scene, wanted, airfield, random, { tries, leftOut }) {
  const { objective } = scene;
  const plans = new Map();
  const groundWithout = (slot) => {
    const ground = createGround(world.terrain, world.mission, world.tables);
    partsOf(objective).filter((part) => part.units).forEach((part) => ground.occupy(part));
    if (objective.advance?.from) {
      const { line, halfWidthM } = laneOf(objective.advance);
      ground.occupy({ ...objective.advance.from, radiusM: objective.advance.radiusM, units: [] });
      ground.keepLane(line, halfWidthM);
    }
    if (objective.road) ground.keepLane(objective.road, ROAD_SIDE_M);
    if (airfield) ground.occupy({ ...objective, units: airfield.units });
    plans.forEach((plan, other) => { if (plan && other !== slot) settle(ground, plan); });
    return ground;
  };
  // once it is there, nobody stands on the road of a second column either
  const settle = (ground, plan) => {
    ground.occupy(plan);
    if (plan.road) ground.keepLane(plan.road, ROAD_SIDE_M);
  };
  const unitsIn = (plan) => [plan, ...(plan.guard || [])].flatMap(({ units = [] }) => units);
  const place = (group, retry, ground) => {
    const placer = PLACERS[kindOfSlot(group.slot)] || (objective.pickup ? placeAside : placeDefence);
    // where columns of the enemy drive, nobody of ours stands
    const roads = [objective, ...plans.values()].flatMap((other) => (other?.road ? [other.road] : []));
    const standing = [...plans].filter(([slot, other]) => other && slot !== group.slot && !other.route).map(([, other]) => other);
    const placed = [...standing, ...(airfield ? [airfield] : [])].flatMap(unitsIn);
    const its = { ...scene, roads, placed };
    const plan = leftOut.includes(group.slot) ? null : placer(random(group.slot, retry), { ...world, ground }, its, group);
    plans.set(group.slot, plan && { ...group, ...plan });
    return plans.get(group.slot);
  };
  const ground = groundWithout(null);
  wanted.forEach((group) => {
    const plan = place(group, 0, ground);
    if (plan) settle(ground, plan);
  });
  wanted.filter(({ slot }) => tries[slot]).forEach((group) => place(group, tries[group.slot], groundWithout(group.slot)));
  return plans;
}

/** Every site that the draw places against the players. */
function sitesOf({ objective }, { airfield, groups }) {
  const enemies = groups.filter((plan) => plan.slot !== 'friendly').flatMap((plan) => [plan, ...(plan.guard || [])]);
  const guard = (objective.guard || []).map((group) => ({ ...group, x: objective.x, y: objective.y }));
  return [objective, ...guard, ...enemies, ...(airfield ? [{ ...objective, ...airfield, template: airfield }] : [])];
}

/** The circles that a route should keep out of; `isAll`: those of the smallest guns too, for who has men aboard. */
const circlesOf = (sites, isAll = false) => sites
  .filter((s) => s.template && (isLongArm(s.template.rangeM) || (isAll && s.template.rangeM > 0)))
  .map(({ x, y, radiusM, template }) => circleOf({ x, y, radiusM, rangeM: template.rangeM }));

const isTooShort = ({ code }) => code === 'TOO_FAR_FOR_SESSION' || code === 'TOO_SHORT_TOGETHER';

/**
 * A longer session has room for an objective further away: the one that is advised is drawn first, until everybody is home in time. What is
 * said beside it, of a forward pad, is about no session, and may have no values at all.
 */
function withSession(said, order, context) {
  if (!isTooShort(said)) return said;
  let { neededMin } = said.params;
  for (let i = 0; i < SESSIONS_TO_TRY && neededMin && neededMin <= SESSION_MIN.most; i++) {
    const still = compose({ ...order, sessionMin: neededMin }, context, false).refused.find(isTooShort);
    if (!still) return { ...said, params: { ...said.params, neededMin } };
    neededMin = Math.max(neededMin + SESSION_STEP_MIN, still.params.neededMin ?? 0);
  }
  return said;
}

/**
 * A way that the session does not hold, which only happens when the user asked for both ends of it: said before anything else, once, for
 * the flight that lacks the most time, with the session that it takes and the nearest base that would do.
 */
/**
 * What is said of ways that the session does not hold. One that no session holds goes first, whoever flies it: the checks say so of every
 * flight.
 */
function whyLong(empty, world, { scene, main, flights }) {
  const isEndless = ([first]) => first?.params.neededMin === null;
  const far = tooFar(empty, scene, main);
  if (isEndless(far)) return far;
  const any = tooFar(empty, scene, flights);
  if (isEndless(any)) return any;
  return far.length ? far : tooShort(world, flights);
}

function tooFar(world, { objective }, flights) {
  const { sessionMin } = world.order;
  const late = flights.map((flight) => ({ flight, lengthM: flownM(flight) }))
    .filter(({ flight, lengthM }) => lengthM > longestWayM(flight, sessionMin))
    .map((one) => ({ ...one, minutes: neededMin(one.flight, one.lengthM) ?? Infinity }));
  if (!late.length) return [];
  const { flight, lengthM, minutes } = late.reduce((worst, one) => (one.minutes > worst.minutes ? one : worst));
  // the route of the user is his: another base would not make it shorter
  const base = flight.group && !flight.routable ? null : baseInSession(world, flight, objective);
  const params = { lengthM, sessionMin, neededMin: Number.isFinite(minutes) ? minutes : null, base: base && base.name };
  return [{ role: 'flight', code: 'TOO_FAR_FOR_SESSION', params }, ...(base || flight.group ? [] : aboutPad(world, flight, objective))];
}

/** When no airfield will do for helicopters, a forward pad may: it is proposed, and placed when the order says so. */
function aboutPad(world, flight, objective) {
  if (world.players.flights.some((f) => f.category !== 'helicopter' || f.base)) return [];
  if (world.order.players.farp) return [{ role: 'farp', code: 'NO_PLACE' }];
  const pad = forwardPad(world, objective, flight.base);
  return pad ? [{ role: 'flight', code: 'FARP_POSSIBLE', params: { distanceM: Math.round(distance(pad, objective)) } }] : [];
}

/** Whoever was to leave from a pad, and has no room beside it. */
const padsMissed = (flights) => flights.filter(({ pad, base }) => pad && base.pad?.name !== pad.name)
  .map(({ type, count, pad, base }) => ({ role: 'flight', code: 'BASE_FULL',
    params: { type, count, wanted: pad.name, base: base.airfield?.name ?? base.pad?.name ?? '' } }));

/** Whoever has an hour of his own, that the session does not hold, is not waited for. `fits`: it holds him, not those who would wait. */
const ownHours = (flights) => flights.filter((f) => f.isUnlocked).map(({ group: { name }, opensS, isHomeInTime }) => (
  { role: 'flight', code: 'OWN_HOUR', params: { name, minutes: Math.round(opensS / 60), ...(isHomeInTime && { fits: true }) } }));

/** At the end of the route of somebody else, no session is too short: he drew it. */
const isHomeLate = ({ hours, fixed, isUnlocked }, sessionMin) => Boolean(hours) && !fixed && !isUnlocked
  && hours.endS > (sessionMin + LATE_HOME_MIN) * 60;

/** The AI has all its time, but the mission may be closed before it is home. */
const lateAi = ({ order: { sessionMin } }, flights) => flights.filter((f) => f.crew === 'ai' && isHomeLate(f, sessionMin))
  .map(({ type, hours }) => ({ role: 'flight', code: 'AI_HOME_LATE', params: { type, minutes: Math.ceil(hours.endS / 60 - sessionMin) } }));

/**
 * More than a type flies on what it carries, the time on its racetrack counted; or more way than leaves something for that time, when no
 * hour is told. One sentence for each type. Whoever goes by a tanker on a route of his own fills up there.
 */
function beyondFuel({ tables, state }, flights) {
  const long = flights.map((flight) => {
    const { type, category, hours, kmh } = flight;
    const rangeM = (aircraftFacts(type, tables, category).rangeKm ?? Infinity) * 1000;
    const filledM = flight.group && !flight.routable ? filledAtM(state, flight.group.id) : null;
    const sinceFull = (metres) => (filledM === null ? metres : Math.max(filledM, metres - filledM));
    const wayM = sinceFull(flownM(flight));
    const lengthM = Math.round(Math.max(wayM, sinceFull(hours ? (hours.endS - hours.takeOffS) / 3600 * kmh * 1000 : 0)));
    return { type, lengthM, rangeM, isTooLong: lengthM > rangeM || wayM > rangeM * FUEL_ON_THE_WAY };
  }).filter(({ isTooLong }) => isTooLong).sort((a, b) => b.lengthM - a.lengthM);
  return long.filter(({ type }, i) => long.findIndex((one) => one.type === type) === i)
    .map(({ type, lengthM, rangeM }) => ({ role: 'flight', code: 'BEYOND_FUEL', params: { type, lengthM, rangeM } }));
}

/** H is a full minute, the first one when the others can be there: only more than that is too much. */
const APART_S = 60;
/** Who has the route of his author is not where the others count on him, by so much: nobody else can move his hours. */
const keptApart = (flights) => flights.filter((f) => f.fixed?.isOver && Math.abs(f.hours?.apartS ?? 0) > APART_S)
  .map(({ type, hours }) => ({ role: 'flight', code: 'KEPT_APART', params: { type, minutes: Math.round(Math.abs(hours.apartS) / 60) } }));

/** Whoever is to strike, and whose author sends him elsewhere: the draw has its own objective. */
const keptElsewhere = (flights) => flights.filter((f) => f.fixed && !f.fixed.isOver && (f.part === 'main' || f.part === 'attack'))
  .map(({ type, fixed }) => ({ role: 'flight', code: 'KEPT_ELSEWHERE', params: { type, distanceM: Math.round(fixed.awayM) } }));

/** A flight of players that has to wait for the others, or that they wait for, and that is not home when the session ends. */
function tooShort({ order: { sessionMin } }, flights) {
  const ours = flights.filter((f) => f.crew === 'players' && isHomeLate(f, sessionMin));
  if (!ours.length) return [];
  const last = ours.reduce((worst, f) => (f.hours.endS > worst.hours.endS ? f : worst));
  const needed = Math.ceil(last.hours.endS / 60 / SESSION_STEP_MIN) * SESSION_STEP_MIN;
  return [{ role: 'flight', code: 'TOO_SHORT_TOGETHER', params: { type: last.type, sessionMin, neededMin: needed } }];
}

/** How close the road of a column comes to the troops of a side, in metres; infinite when it stays well clear. */
const nearestToRoad = (mission, side, road, tables) => Math.min(Infinity,
  ...placesNear(road, armedPlaces(mission, side, tables), ARMED_CLEARANCE_M).map(({ metres }) => metres));

/** What the players should know: said once per cause, whatever the number of flights. */
function warnings(world, { bases, objective, isAnywhere, story: { contact, meeting } }, flights) {
  const { mission, order, means, tables } = world;
  const { near } = order.objective;
  const farM = near && !objective.given ? Math.round(distance(near, objective)) : 0;
  const isUnderThreat = mission.threats.some((t) => isLongArm(t.rangeM) && bases.some((b) => covers(circleOf(t), b)));
  // with men aboard, all of the way counts, the last leg too
  const avoidableM = Math.round(Math.max(0, ...flights.map((f) => (f.lift && !f.fixed ? f.route.underFireM : f.route.avoidableM))));
  const isAny = (test) => flights.some(({ route }) => test(route)), isPastIt = (r) => Boolean(objective.pickup) && r.underFireM <= BRUSH_M;
  const { atS = Infinity } = contact || meeting || {};
  const lateMin = flights.length ? Math.round((firstOver(flights) - atS) / 60) : 0;
  const isHunted = flights.some((f) => f.role === 'sead' || (f.category === 'helicopter'
    && aircraftFacts(f.type, tables, f.category).weight >= ATTACK_HELICOPTER));
  const friendsM = objective.given && objective.road ? nearestToRoad(mission, order.side, objective.road, tables) : Infinity;
  const said = (isTrue, role, code, params) => (isTrue ? [{ role, code, ...(params && { params }) }] : []);
  return [
    ...said(!isInPeriod(order.date, order.period), 'order', 'DATE_OUT_OF_PERIOD', { year: means.year }),
    ...said(objective.isNeutral, 'objective', 'OBJECTIVE_NEUTRAL'),
    ...said(farM > FAR_FROM_ASKED_M, 'objective', 'FAR_FROM_ASKED', { distanceM: farM }),
    ...said(isAnywhere, 'objective', 'ENEMY_BASES_TOO_FAR'),
    ...acrossLine(world, { bases, objective }),
    ...said(isUnderThreat, 'flight', 'BASE_UNDER_THREAT'),
    ...said(order.genre === 'airDefence' && flights.length && !isHunted, 'flight', 'NOBODY_HUNTS_RADARS'),
    ...said(isAny(({ arrivalDeg }) => isOverFriends(objective, arrivalDeg)), 'flight', 'OVER_FRIENDS'),
    ...said(contact && world.terrain.heightsWithinM, 'objective', 'MAY_NOT_SEE', { withinM: world.terrain.heightsWithinM }),
    ...said(contact && lateMin > contact.holdsMin, 'flight', 'FRIENDS_GONE', { minutes: lateMin, holdsMin: contact?.holdsMin }),
    ...said(objective.march?.isStopped, 'objective', 'COLUMN_ARRIVES_FIRST'),
    ...said(friendsM < ARMED_CLEARANCE_M, 'objective', 'COLUMN_MEETS_FRIENDS', { distanceM: Math.round(friendsM) }),
    ...said(!contact && lateMin >= COLUMN_PASSED_MIN, 'flight', 'COLUMN_PASSED', { minutes: lateMin }),
    // the men are taken by where nothing fires: that a range is close to their way is no news
    ...said(isAny((r) => !r.ipSafe && !isPastIt(r)), 'flight', 'INITIAL_POINT_UNDER_FIRE'),
    ...said(isAny((r) => !r.exitSafe && !isPastIt(r)), 'flight', 'WAY_OUT_UNDER_FIRE'),
    ...said(avoidableM > BRUSH_M, 'flight', 'WAY_UNDER_FIRE', { distanceM: avoidableM }),
    ...flights.filter((f) => f.group && !f.routable).flatMap((f) => said(true, 'flight', 'ROUTE_KEPT', { groupId: f.group.id })),
  ];
}

const leastStartUp = (flights) => Math.min(...flights.map(startUpMinOf));

function summarize(world, scene, forces, flights) {
  const { objective, base, kind, story } = scene;
  const { airfield } = base;
  const { meeting, contact, end, start } = story;
  return {
    genre: world.order.genre,
    kind,
    year: world.means.year,
    budget: world.budget + forces.forTheSky,
    threatPoints: forces.points,
    alreadyThere: world.budget - world.budgetAt(objective),
    unspent: forces.unspent,
    base: { airfieldId: airfield ? airfield.id : null, name: airfield ? airfield.name : base.pad?.name ?? null, x: base.x, y: base.y },
    objective: { x: objective.x, y: objective.y, why: whyObjective(world, scene) },
    distanceM: Math.round(distance(base, objective)),
    arrivalDeg: Math.round(scene.approach.arrivalDeg),
    network: world.terrain.roads.coverage(objective),
    flights: flights.map(({ slot, route, overS }) => ({
      slot, lengthM: Math.round(route.lengthM), minutes: Math.round(route.minutes), underFireM: Math.round(route.underFireM),
      ...(overS !== undefined && { overS }),
    })),
    ...(story.byS && { byS: story.byS }), ...(meeting && { meeting }), ...(contact && { contact }), ...(end && { end }), ...(start && { start }),
    ...(GENRES[world.order.genre].keepsHours && { startUpMin: leastStartUp(flights.length ? flights : [world.players]) }),
  };
}
