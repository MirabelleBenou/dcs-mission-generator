/** What the others of a team go for, where each has its place and by which way: around the main flights, never on their axis. */

import { withClimb } from './climb.js';
import { distance, headingTo, lengthInCircle, offset, pathLength } from '../core/geo.js';
import { rangeOf } from '../core/budget.js';
import { hasRadar } from '../core/job-roles.js';
import { LOOP } from '../core/limits.js';
import { SILENT_AFTER_S, circleOf, entersAtS, isLongArm, underFire } from '../core/threats.js';
import { angleBetween } from './geometry.js';
import { isBackToShip, keptOff, needOf } from './flights.js';
import { COME_AFTER, beforeMin, flyingS, wayWith } from './hours.js';
import { elsewhere, isKept, toldTarget, withOwnWay } from './kept.js';
import { longestWayM } from '../core/session.js';
import { asCover, canFollow } from './team.js';
import { TRACK, ownFire, planCap, planEscort, planHalfway, planSead } from './stations.js';
import { planRoute, safetyOf } from './route.js';

/** Between the axis of the helicopters and that of the planes; a route comes within 20 degrees of the axis that it is given. */
const APART_DEG = { asked: 62, others: 25, friends: 60, least: 40 };
const TURN_DEG = 12;
/**
 * Near the helicopters: this close, and less than so many seconds before or after them. Around the target itself, the hour of the attack
 * keeps them apart, but for these few seconds; further than the dive, the height does.
 */
const NEAR = { metres: 2100, seconds: 310, stepM: 1000, exceptBaseM: 8000, targetM: 5000, onTargetSeconds: 160, divesWithinM: 26000,
  withinM: 38000 };
const [AXES_TO_TRY, TARGETS_TO_TRY] = [8, 2];
/** The AI is at its point, a little short of where it lands, so much before the hour of its landing at most. */
const SOONER_S = 20;
/** Beside the way of men, there is nothing else to strike: every group that fires is looked at. */
const ON_THE_WAY_TO_TRY = 4;
/** What opens the way: it can reach the helicopters, and stands near the objective. */
const OPENS_THE_WAY = new Set(['guns', 'short', 'light']);
const NEAR_OBJECTIVE_M = 6000;
/** Beside the way of those who carry men, what fires is never that close to where they land. */
const ON_THE_WAY_M = 30000;
/** Two ways that end closer than this to one another are one. */
const SAME_WAY_M = 500;
/** A radar this far from the objective still counts for those who go there. */
const CONCERNS_M = 40000;
/** What an antiradar missile homes on: what fires by a radar comes first, missiles then guns, and what only watches last. */
const HUNTED = { missiles: 3, guns: 2, watch: 1 };
const AIMED_BY_RADAR = /shilka|gepard|SON_9|phalanx/i;
/** The order in which the routes are drawn: each one keeps away from those before it. */
const PARTS = ['attack', 'sead', 'cap', 'escort'];

/**
 * @param {(slot: string) => () => number} random one stream per flight: another one in a flight leaves the others where they are
 * @param {object} world
 * @param {object} scene with `others`, each with its base
 * @param {{ main: object[], forces: object, circles: object[] }} drawn main: the flights over the objective, with their routes
 * @returns {{ flights: object[], refused: object[] }} the others, with `target` and a route that has its `key` and its `last`
 */
export function routeOthers(random, world, scene, { main, forces, circles }) {
  const axisDeg = main[0]?.route.arrivalDeg ?? scene.approach.arrivalDeg;
  const isHeld = (f) => isKept(f) && f.group.route.length > 1;
  const held = scene.others.filter(isHeld).map((f) => f.group.route);
  const targets = targetsOf(world, scene, forces, [...main.map((f) => f.route.points), ...held]);
  const context = { world, scene, circles, axisDeg, main, done: [], targets };
  const refused = [];
  const add = (planned) => {
    context.done.push(withClimb(planned.flight));
    const { flight: { type }, code, params } = planned;
    if (code) refused.push({ role: 'flight', code, params: { type, ...params } });
  };
  const isPlane = (f) => Number(f.category === 'plane');
  const inOrder = scene.objective.pickup ? scene.others.toSorted((a, b) => isPlane(a) - isPlane(b)) : scene.others;
  const ofPart = (part) => inOrder.filter((f) => f.part === part);
  // those that nobody moves come first: whoever is there for one of them has to know where it goes
  PARTS.filter((part) => part !== 'escort').forEach((part) => ofPart(part).filter(isHeld).forEach((f) => add(asItFlies(f, context))));
  PARTS.forEach((part) => ofPart(part).filter((f) => part === 'escort' || !isHeld(f)).forEach((flight) => (
    add(isHeld(flight) ? asItFlies(flight, context) : ROUTES[part](random(`route.${flight.slot}`), flight, context)))));
  return { flights: scene.others.map(({ slot }) => context.done.find((f) => f.slot === slot)), refused };
}

/**
 * A site that the hunters hold in check before the others come within its range is no danger on their way any more: it counts in nothing
 * that is said of it, but for its length, `silencedM`.
 * @param {object[]} flights with their `hours`
 * @param {{ x: number, y: number, reachM: number }[]} circles
 */
export function pastTheHunters(flights, circles) {
  const hunters = flights.filter((f) => f.part === 'sead' && f.target?.reachM);
  return flights.map((flight) => {
    if (!COME_AFTER.has(flight.part)) return flight;
    const { route, hours } = flight;
    const way = wayWith(flight, hours.onStationS);
    const isSilent = (circle) => hunters.some(({ target, hours: { onStationS } }) => target.x === circle.x && target.y === circle.y
      && entersAtS(way, circle) >= onStationS + SILENT_AFTER_S);
    const left = circles.filter((circle) => !isSilent(circle));
    if (left.length === circles.length) return flight;
    // an escort goes for nothing: all that it meets is on its way
    const seen = flight.part === 'escort' ? underWay(route, left) : safetyOf(route, left);
    return { ...flight, route: { ...route, ...seen, silencedM: route.underFireM - seen.underFireM } };
  });
}

function underWay(route, circles) {
  const { points } = route;
  const { underFireM } = underFire(points.slice(1).map((to, i) => ({ from: points[i], to })), circles, null);
  return { underFireM, avoidableM: ownFire(route, circles) };
}

/** Two flights that would be one inside the other: so much later, and so far to the side, one after the other. */
const NEXT = { afterS: 60, asideM: 1000 };

/**
 * Those who go over the objective together leave from the same place on the same way, or join on its last leg. Players keep their distances
 * themselves; each flight of the AI comes a minute after the one before it, a kilometre aside, and only finds it again over the objective.
 * @param {object[]} flights over the objective, with their routes
 * @param {{ circles: object[], terrain: object }} place
 * @returns {object[]} the flights, with `afterS` for those that come later
 */
export function oneAfterTheOther(flights, place) {
  const isSet = (f) => f.crew === 'players' || Boolean(f.fixed);
  // those who stay the shortest with the men whom they put down go first: on the way home too, each is then behind the one before it
  const staysS = ({ route }) => route.points.find((p) => p.name === 'OBJ')?.waitS ?? 0;
  const inTurn = flights.filter((f) => !isSet(f)).toSorted((a, b) => staysS(a) - staysS(b)).map(({ slot }) => slot);
  const first = flights.some(isSet) ? 1 : 0, taken = new Set();
  return flights.map((flight) => {
    if (isSet(flight)) return flight;
    const mine = first + inTurn.indexOf(flight.slot);
    if (!mine) return flight;
    const { right, route } = aside(flight, mine, place, taken);
    taken.add(right);
    return { ...flight, route, afterS: mine * NEXT.afterS };
  });
}

/**
 * The same way to the side, on the one where less reaches it, and where none of those before it goes; the same way when the map ends there,
 * or the coast begins: `right`, how far to the right, is 0 then.
 */
function aside(flight, rank, { circles, terrain }, taken) {
  const { route, category, kmh } = flight, { points } = route;
  const key = points.findIndex((p) => p.name === 'OBJ');
  const metres = Math.ceil(rank / 2) * NEXT.asideM * (rank % 2 ? 1 : -1);
  const isMoved = (i) => i > 0 && i < points.length - 1 && !points[i].waitS && i !== key;
  const isGood = (moved) => moved.every((p) => terrain.ground(p) !== 'outside')
    && (category === 'plane' || isBackToShip(flight) || terrain.ground(moved[key - 1]) !== 'water');
  const costOf = ({ ipSafe, exitSafe, avoidableM }) => (ipSafe ? 0 : 1) + (exitSafe ? 0 : 1) + avoidableM / CONCERNS_M;
  const movedBy = (right) => points.map((p, i) => (
    isMoved(i) ? { ...p, ...offset(p, headingTo(points[i - 1], points[i + 1]), 0, right) } : p));
  // where the other side is the sea, further out on the same one rather than on top of somebody
  const ways = [metres, -metres, 3 * metres, -3 * metres].map((right) => ({ right, moved: movedBy(right) }))
    .filter(({ moved }) => isGood(moved)).map(({ right, moved }) => {
      const waitedS = (some) => some.reduce((sum, p) => sum + (p.waitS ?? 0), 0);
      const minutesFor = (some) => pathLength(some) / 1000 / kmh * 60 + waitedS(some.slice(0, -1)) / 60, { x, y } = moved[key - 1];
      const measured = { lengthM: pathLength(moved), minutes: minutesFor(moved), minutesToObjective: minutesFor(moved.slice(0, key + 1)) };
      return { right, route: { ...route, points: moved, ip: { x, y }, arrivalDeg: headingTo(moved[key], moved[key - 1]), ...measured,
        ...safetyOf({ points: moved, key }, flight.lift ? keptOff(circles) : circles) } };
    });
  const isTaken = ({ right }) => Number(taken.has(right));
  const isFar = ({ right }) => Number(Math.abs(right) > Math.abs(metres));
  const isWorse = (a, b) => isTaken(a) - isTaken(b) || isFar(a) - isFar(b) || costOf(a.route) - costOf(b.route);
  return ways.sort(isWorse)[0] ?? { right: 0, route };
}

/** The key of a route over a place is that place; what leaves it is the next point. */
export const overPlace = (route) => {
  const key = route.points.findIndex((p) => p.name === 'OBJ');
  return { ...route, key, last: key + 1 };
};

const wayOf = (flight, { circles, world }) => {
  const { x, y } = flight.base.airfield || flight.base;
  return { base: { x, y }, circles, terrain: world.terrain, kmh: flight.kmh, category: flight.category };
};

/**
 * What a flight whose route is not ours goes for, when that is still there: what it was told, or what the last draw gave it. Whoever hides
 * the enemy from the players needs to know it: this route leads there. Without any, it is the objective, when it goes over it.
 * @returns {object|null}
 */
export function ownTarget(world, { fixed, group }, objective) {
  const target = toldTarget(world, { group });
  const isIt = target && [objective.groupId, objective.given?.groupId].includes(target.id);
  if (!target || target.side === group.side || isIt) return fixed.isOver || isIt ? objective : null;
  return { groupId: target.id, slot: target.meta?.slot, x: target.x, y: target.y };
}

/** A flight whose route is not ours is where its author sends it: the others keep away from it as from the rest. */
function asItFlies(flight, { world, scene, circles, targets, done, main }) {
  const own = withOwnWay(world, flight, scene.objective, circles);
  const target = flight.part === 'attack' ? ownTarget(world, own, targets.objective)
    : flight.part === 'sead' ? ownPrey(world, own, targets) : null;
  return { flight: { ...own, target, ...(flight.part === 'escort' && { leads: ledBy(flight, { done, main })?.slot }) } };
}

/** What a hunter that nobody moves goes for, with its reach when that counts for this draw; null when it is gone. */
function ownPrey(world, { group }, { radars }) {
  const prey = toldTarget(world, { group });
  if (!prey || prey.side === group.side) return null;
  return radars.find(({ groupId }) => groupId === prey.id) ?? { groupId: prey.id, slot: prey.meta?.slot, x: prey.x, y: prey.y };
}

/** Whom an escort goes with, the attack first. `readTeam` leaves it somebody of its pace, who may find nothing to strike later on. */
function ledBy(flight, { done, main }) {
  const led = [...done.filter((f) => f.part === 'attack'), ...main].filter((f) => canFollow(flight, f));
  return led.find((f) => f.slot === flight.serves) ?? led[flight.rank % led.length];
}

/** The flight that this one is there for, once it has its route: one that keeps the sky has none yet when the hunters take theirs. */
const servedBy = ({ serves }, { done, main }) => [...main, ...done].find((f) => f.slot === serves);
/** Where that one does its part, the objective of this draw or not: where its author sends it, what it strikes, or what it hunts. */
const goesFor = (served, objective) => (served && (elsewhere(served) ?? served.target)) || objective;
const placeOfIts = (flight, context) => goesFor(servedBy(flight, context), context.scene.objective);

/**
 * The radar that a hunter goes for: of those that threaten the way of the flight that it serves, the first one that nobody hunts yet, else
 * the worst of them all the same. When none does, or when it serves nobody, whatever is left to hunt; but nothing for one whose flight is
 * sent elsewhere: it goes there with it.
 */
function huntedBy(flight, { targets: { radars }, done, main }) {
  const taken = done.filter((f) => f.part === 'sead').map((f) => f.target);
  const isFree = (radar) => !taken.includes(radar);
  const served = servedBy(flight, { done, main });
  const theirs = served ? radars.filter((radar) => threatens(radar, served)) : [];
  const left = served && elsewhere(served) ? [] : radars;
  return theirs.find(isFree) ?? theirs[0] ?? left.find(isFree) ?? left[0] ?? null;
}

/** Does this site reach a flight on its way, or where it does its part? */
const threatens = (site, { route: { points }, target }) => (Boolean(target) && distance(site, target) < site.reachM)
  || points.slice(1).some((to, i) => lengthInCircle(points[i], to, site, site.reachM) > 0);

/** Do these two come to their target by the same leg? */
const isSameWay = (a, b) => a === b || [0, 1].every((back) => {
  const [one, other] = [a, b].map(({ route: { points, key } }) => points[key - back]);
  return distance(one, other) < SAME_WAY_M;
});

const ROUTES = {
  attack(random, flight, context) {
    const { world, scene, circles, targets, done, main } = context;
    const { category, base, kmh } = flight;
    const { sessionMin } = world.order;
    const taken = done.map((f) => f.target?.slot);
    const free = targets.opening.filter(({ slot }) => !taken.includes(slot))
      .slice(0, scene.objective.pickup ? ON_THE_WAY_TO_TRY : TARGETS_TO_TRY);
    // where our men get off, nobody strikes: two flights on the same guns, then, but no plane where a helicopter is; or nobody to strike
    const isOthers = ({ slot }) => done.some((f) => f.part === 'attack' && f.category !== category && f.target?.slot === slot);
    const last = scene.objective.pickup ? targets.opening.filter((one) => !isOthers(one)).slice(0, 1) : [targets.objective];
    // it waits with what it has, as those who keep the sky do
    const waits = () => {
      const waiting = asCover(flight, done.filter((f) => f.part === 'cap').length);
      return { ...ROUTES.cap(random, waiting, context), code: 'NOTHING_TO_OPEN', params: {} };
    };
    if (!free.length && !last.length) return waits();
    // a helicopter flies beside the others as it likes; a plane keeps away from those too that open the way for men
    const rotors = scene.objective.pickup ? (category === 'helicopter' ? [] : [...main, ...done]) : main;
    const hourOf = (rotor) => (rotor.part === 'attack' ? -beforeMin(rotor, sessionMin) * 60 : 0);
    const tracks = rotors.filter((f) => f.category === 'helicopter').flatMap((rotor) => trackOf(rotor, hourOf(rotor))
      .filter((p) => distance(p, rotor.base) > NEAR.exceptBaseM && distance(p, scene.objective) < NEAR.withinM));
    const { leavesS } = flight, overS = -beforeMin(flight, sessionMin) * 60, soonerS = scene.objective.pickup ? SOONER_S : 0;
    const isNear = nearTo(tracks);
    const closeTo = (wayIn, wayOut) => passesClose({ wayIn, wayOut, kmh, overS, leavesS, soonerS }, isNear);
    const inSessionM = longestWayM(flight, sessionMin);
    const wantedIn = (longestOf) => [...free, ...last].map((target) => {
      const place = { x: target.x, y: target.y, ...(scene.objective.friends && { friends: scene.objective.friends }) };
      const need = { ...needOf(world, place, circles, { base, category, kmh, longestM: longestOf(place) }), closeTo };
      return { target, need, axes: axesFor(place, flight, context) };
    });
    let best = null;
    // from a base at the end of what the session allows, there is but the straight way: one over the helicopters is worse than home late
    for (const longestOf of [() => inSessionM, (place) => Math.max(inSessionM, 2 * LOOP * distance(base, place))]) {
      const wanted = wantedIn(longestOf).filter(({ need }) => !best || need.longestM > inSessionM);
      for (let i = 0; i < (scene.objective.pickup ? 2 : 1) * AXES_TO_TRY; i++) {
        for (const { target, need, axes } of wanted.filter((one) => i < one.axes.length)) {
          const route = overPlace(planRoute(random, { ...need, arrivalDeg: axes[i] }));
          const isApart = angleBetween(route.arrivalDeg, context.axisDeg) >= APART_DEG.least;
          const { points, key } = route;
          const passes = closeTo(points.slice(0, key + 1), points.slice(key)), score = passes + (isApart ? 0 : 1);
          if (!best || score < best.score) best = { target, route, score, passes };
          if (!score) return attackOn(flight, best);
        }
      }
    }
    return scene.objective.pickup && best.passes ? waits() : attackOn(flight, best);
  },

  sead(random, flight, context) {
    const { targets, done, axisDeg } = context;
    const target = huntedBy(flight, context);
    const axesDeg = [axisDeg, ...done.map((f) => f.route.arrivalDeg)].filter(Number.isFinite);
    const place = target ?? { ...goesFor(servedBy(flight, context), targets.objective), reachM: 0 };
    const route = planSead(random, { ...wayOf(flight, context), target: place, axesDeg, hasTarget: Boolean(target) });
    if (target) return stationed(random, { ...flight, target }, route, context);
    const served = servedBy(flight, context), params = served && elsewhere(served) ? { what: 'elsewhere' } : {};
    return { ...stationed(random, { ...flight, target }, route, context, 'NO_RADAR_TO_HUNT'), params };
  },

  cap(random, flight, context) {
    const { scene, done } = context;
    const served = servedBy(flight, context), around = served && elsewhere(served);
    const enemyDeg = around ? headingTo(served.base.airfield || served.base, around) : headingTo(scene.base, scene.objective);
    const others = done.filter((f) => f.part === 'cap').map((f) => f.route.centre);
    const theirs = { ...flight, ...(around && { around }) };
    const route = planCap(random, { ...wayOf(flight, context), objective: placeOfIts(flight, context), enemyDeg, others,
      isServing: Boolean(flight.serves) });
    if (!route?.aside) return stationed(random, theirs, route, context);
    const { distanceM, isBehind } = route.aside;
    const code = isBehind ? 'SKY_BEHIND' : 'SKY_FURTHER';
    return { ...stationed(random, theirs, route, context, code), params: { distanceM: Math.round(distanceM) } };
  },

  escort(random, flight, context) {
    const one = ledBy(flight, context);
    // in a mission of transport, those whom it was to go with may have nothing to strike: it keeps the sky, as they do
    if (!one) return ROUTES.cap(random, asCover(flight, context.done.filter((f) => f.part === 'cap').length), context);
    // those who go over the objective together share a way: their escorts share its sides
    const known = [...context.main, ...context.done];
    const before = context.done.filter((f) => f.leads && isSameWay(known.find(({ slot }) => slot === f.leads), one)).length;
    return { flight: { ...flight, leads: one.slot, route: planEscort(wayOf(flight, context), one, before) } };
  },
};

/** Only what flies over the objective bears its name. */
const attackOn = (flight, { target, route }) => ({ flight: { ...flight, target, route: target.isObjective ? route
  : { ...route, points: route.points.map((p) => (p.name === 'OBJ' ? { ...p, name: 'TGT' } : p)) } } });

/** A flight that found no free sky waits on its way there, beside those who already do, and that is said. */
function stationed(random, flight, route, context, code = null) {
  if (route) return { flight: { ...flight, route }, code };
  const waiting = context.done.filter((f) => f.route.isHalfway).length;
  const place = placeOfIts(flight, context);
  return { flight: { ...flight, route: planHalfway(random, wayOf(flight, context), place, waiting) }, code: 'NO_FREE_SKY' };
}

// ---- whoever keeps his own route may no longer be there for the flight that he served

/** An escort beside its flight: this close to where that one does its part, and this many seconds before or after it. */
const BESIDE = { metres: 10000, seconds: 5 * 60 };

/**
 * The supports whose route is their author's stay where he put them: when their flight now goes somewhere else, or comes once they are
 * gone, they serve nobody. Nothing says any more that they do, but what tells it.
 * @param {object} world
 * @param {{ x: number, y: number }} objective
 * @param {object[]} flights with their hours
 * @returns {object[]} the flights; `leaves`: the slot of the one that such a support no longer serves
 */
export function withoutTheirFlight({ mission }, objective, flights) {
  const isSame = Boolean(mission.last.objective) && distance(mission.last.objective, objective) < SAME_WAY_M;
  return flights.map((flight) => {
    const served = flight.fixed && flights.find((f) => f.slot === flight.serves);
    if (!served) return flight;
    const place = goesFor(served, objective);
    // one that found its sky further away for this very place is still where it was asked to be
    const asBefore = isKept(served) || isSame;
    return STILL_SERVES[flight.part]?.(flight, served, place, asBefore) ? flight : { ...flight, serves: undefined, leaves: served.slot };
  });
}

const isThereInTime = ({ hours }, served) => hours.untilS > served.hours.onStationS;
const STILL_SERVES = {
  cap: (flight, served, place, asBefore) => isThereInTime(flight, served)
    && distance(flight.route.centre, place) <= TRACK.cap[flight.category][asBefore ? 'mostM' : 'usualM'],
  sead: ({ target, route, ...flight }, served, place) => isThereInTime(flight, served)
    && (target ? distance(target, place) < CONCERNS_M || threatens({ ...target, reachM: target.reachM ?? 0 }, served)
      : flight.crew === 'players' && distance(route.centre, place) <= TRACK.seadM),
  escort(flight, served, place) {
    const way = wayWith(flight, flight.hours.onStationS), near = way.toSorted((a, b) => distance(a, place) - distance(b, place))[0];
    return distance(near, place) <= BESIDE.metres && Math.abs(near.etaS - served.hours.onStationS) <= BESIDE.seconds;
  },
};

/** The axes that a plane may take to a place: the nearest to its way, first those that keep clear of everybody. */
function axesFor(place, { base }, { axisDeg, scene, done }) {
  const home = headingTo(place, base);
  const friendsDeg = scene.objective.friends && headingTo(place, scene.objective.friends);
  const others = done.filter((f) => f.part === 'attack').map((f) => f.route.arrivalDeg);
  const all = Array.from({ length: 360 / TURN_DEG }, (_, i) => home + Math.ceil(i / 2) * TURN_DEG * (i % 2 ? 1 : -1));
  const isApart = (deg, from, least) => from === undefined || angleBetween(deg, from) >= least;
  const free = all.filter((deg) => isApart(deg, axisDeg, APART_DEG.asked) && isApart(deg, friendsDeg, APART_DEG.friends));
  const alone = free.filter((deg) => others.every((other) => isApart(deg, other, APART_DEG.others)));
  return [alone, free, all].find((some) => some.length);
}

/** Every place of a broken line flown at a pace, or at that of each of its legs, with its second from H. */
function placesOn(points, startS, kmh) {
  const places = [];
  let s = startS;
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1], p = points[i], metres = distance(from, p), metresPerS = (p.kmh ?? kmh) / 3.6;
    const count = Math.max(1, Math.ceil(metres / NEAR.stepM));
    for (let k = 0; k < count; k++) {
      const [x, y] = [from.x + (p.x - from.x) * k / count, from.y + (p.y - from.y) * k / count];
      places.push({ x, y, s: s + metres * k / count / metresPerS });
    }
    s += metres / metresPerS + (p.waitS ?? 0);
  }
  return places;
}

/**
 * Where a flight is, from its take-off to its landing; `apartS`: so long after the hour that the others count on, once known; `overS`: when
 * it is over its place, from H.
 */
function trackOf({ route, kmh, afterS = 0, apartS = 0 }, overS = 0) {
  return placesOn(route.points, overS + afterS + apartS - flyingS({ route, kmh }, 0, route.key), kmh);
}

/**
 * Is one of these places that near, at that hour or so? They are sorted by squares once for a whole search: it asks thousands of times.
 * @param {{ x: number, y: number, s: number }[]} places
 * @returns {((p: { x: number, y: number, s: number }, seconds: number) => boolean) | null} null when there is no place at all
 */
function nearTo(places) {
  if (!places.length) return null;
  const squares = new Map(), squareOf = (value) => Math.floor(value / NEAR.metres), keyOf = (i, j) => i * 100003 + j;
  for (const q of places) {
    const key = keyOf(squareOf(q.x), squareOf(q.y));
    if (squares.has(key)) squares.get(key).push(q);
    else squares.set(key, [q]);
  }
  const isIn = (square, p, seconds) => {
    for (const q of square) {
      if (Math.abs(p.s - q.s) < seconds && Math.abs(p.x - q.x) < NEAR.metres && distance(p, q) < NEAR.metres) return true;
    }
    return false;
  };
  return (p, seconds) => {
    const [i, j] = [squareOf(p.x), squareOf(p.y)];
    for (let k = 0; k < 9; k++) {
      const square = squares.get(keyOf(i - 1 + k % 3, j - 1 + Math.floor(k / 3)));
      if (square && isIn(square, p, seconds)) return true;
    }
    return false;
  };
}

/**
 * How many times a plane that dives passes over these places, or a few minutes before or after somebody is there. It is over its target at
 * `overS` from H, or takes off at `leavesS` when it is not there in time. `soonerS`: somebody may be there so much before his hour.
 */
function passesClose({ wayIn, wayOut, kmh, overS, leavesS, soonerS }, isNear) {
  if (!isNear) return 0;
  const target = wayOut[0], over = wayIn.length - 1;
  // it climbs first, as its route will say
  const { route } = withClimb({ category: 'plane', part: 'attack', kmh, route: { points: wayIn, key: over } });
  const flownS = flyingS({ route, kmh }, 0, over), startS = leavesS ?? overS - flownS;
  let passes = 0;
  for (const p of placesOn(route.points, startS, kmh).concat(placesOn(wayOut, startS + flownS, kmh))) {
    const metres = distance(p, target);
    if (metres > NEAR.divesWithinM) continue;
    if (isNear(p, (metres < NEAR.targetM ? NEAR.onTargetSeconds : NEAR.seconds) + soonerS)) passes += 1;
  }
  return passes;
}

/** What a hunter of radars finds in a group: missiles before guns, guns before what only sees; 0 without any radar. */
export const huntedAs = (tables, units) => Math.max(0, ...units.map(({ type }) => (AIMED_BY_RADAR.test(type) ? HUNTED.guns
  : !hasRadar(tables, type) ? 0 : tables.vehicles.types[type].family === 'radar' ? HUNTED.watch : HUNTED.missiles)));

/** What there is to strike and to hunt, by the ways that are drawn: the groups of this draw, and those that were there. */
function targetsOf({ mission, tables }, scene, { groups, airfield }, ways) {
  const { objective } = scene;
  // it may be a place or a group, and may drive: what the AI is told of it depends on that
  const place = { ...objective, slot: 'objective', isObjective: true };
  const drawn = groups.filter((plan) => plan.slot !== 'friendly' && plan.template);
  const own = objective.group?.units ?? objective.units ?? [];
  const others = mission.threats.filter((t) => t.id !== objective.group?.id);
  const fromAxis = (plan) => angleBetween(headingTo(objective, plan), scene.approach.arrivalDeg);
  const sites = [
    { ...place, units: own, rangeM: rangeOf(own, tables) },
    ...(airfield ? [{ x: place.x, y: place.y, units: airfield.defence, isAirfield: true, radiusM: 0, rangeM: airfield.rangeM }] : []),
    ...drawn.map((plan) => ({ ...plan, rangeM: plan.template.rangeM })),
    ...others.map((t) => ({ ...t, units: mission.group(t.id).units, groupId: t.id })),
  ].map(({ x, y, slot, groupId, isObjective, isAirfield, radiusM, rangeM, units }) => (
    { x, y, slot, groupId, isObjective, isAirfield, units, rangeM, hunted: huntedAs(tables, units),
      reachM: isLongArm(rangeM) ? circleOf({ x, y, radiusM, rangeM }).reachM : 0 })).filter(({ hunted }) => hunted);
  const legs = ways.flatMap((points) => points.slice(1).map((to, i) => [points[i], to]));
  const covers = (site) => distance(site, objective) < site.reachM || legs.some(([a, b]) => lengthInCircle(a, b, site, site.reachM) > 0);
  // what fires at those who come before what only sees them; then what covers somebody, and what reaches furthest
  const radars = sites.filter((site) => covers(site) || distance(site, objective) < CONCERNS_M)
    .sort((a, b) => b.hunted - a.hunted || covers(b) - covers(a) || b.reachM - a.reachM);
  // to each his own: what the hunters go for is not for the others
  const hunted = radars.slice(0, scene.others.filter((f) => f.part === 'sead').length).map(({ slot }) => slot);
  return {
    objective: place, radars,
    opening: drawn.filter(({ slot }) => OPENS_THE_WAY.has(slot) && !hunted.includes(slot))
      .filter((plan) => distance(plan, objective) < (objective.pickup ? ON_THE_WAY_M : NEAR_OBJECTIVE_M))
      .sort((a, b) => fromAxis(a) - fromAxis(b))
      .map(({ x, y, slot, units }) => ({ x, y, slot, units, isObjective: false })),
  };
}
