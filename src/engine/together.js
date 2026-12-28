/** What the others of a team go for, where each has its place and by which way: around the main flights, never on their axis. */

import { distance, headingTo, pathLength } from '../core/geo.js';
import { rangeOf } from '../core/budget.js';
import { SILENT_AFTER_S, circleOf, entersAtS, isLongArm, underFire } from '../core/threats.js';
import { angleBetween } from './geometry.js';
import { needOf } from './flights.js';
import { COME_AFTER, beforeMin, wayWith } from './hours.js';
import { longestWayM } from '../core/session.js';
import { planCap, planEscort, planHalfway, planSead } from './stations.js';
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
/** What opens the way: it can reach the helicopters, and stands near the objective. */
const OPENS_THE_WAY = new Set(['guns', 'short', 'light']);
const NEAR_OBJECTIVE_M = 6000;
/** A radar this far from the objective still counts for those who go there. */
const CONCERNS_M = 40000;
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
  const context = { world, scene, circles, axisDeg, main, done: [], targets: targetsOf(world, scene, forces) };
  const refused = [];
  PARTS.forEach((part) => scene.others.filter((f) => f.part === part).forEach((flight) => {
    const planned = ROUTES[part](random(`route.${flight.slot}`), flight, context);
    context.done.push(planned.flight);
    if (planned.code) refused.push({ role: 'flight', code: planned.code, params: { type: flight.type } });
  }));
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

function underWay({ points }, circles) {
  const { underFireM } = underFire(points.slice(1).map((to, i) => ({ from: points[i], to })), circles, null);
  return { underFireM, avoidableM: underFireM };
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

const ROUTES = {
  attack(random, flight, context) {
    const { world, scene, circles, targets, done, main } = context;
    const { category, base, kmh } = flight;
    const { sessionMin } = world.order;
    const taken = done.map((f) => f.target?.slot);
    const free = targets.opening.filter(({ slot }) => !taken.includes(slot)).slice(0, TARGETS_TO_TRY);
    const tracks = main.filter((f) => f.category === 'helicopter').flatMap((rotor) => trackOf(rotor)
      .filter((p) => distance(p, rotor.base) > NEAR.exceptBaseM && distance(p, scene.objective) < NEAR.withinM));
    const closeTo = (wayIn, wayOut) => passesClose({ wayIn, wayOut, kmh, overS: -beforeMin(flight, sessionMin) * 60 }, tracks);
    const wanted = [...free, targets.objective].map((target) => {
      const place = { x: target.x, y: target.y, ...(scene.objective.friends && { friends: scene.objective.friends }) };
      const need = { ...needOf(world, place, circles, { base, category, kmh, longestM: longestWayM(flight, sessionMin) }), closeTo };
      return { target, need, axes: axesFor(place, flight, context) };
    });
    let best = null;
    for (let i = 0; i < AXES_TO_TRY; i++) {
      for (const { target, need, axes } of wanted.filter((one) => i < one.axes.length)) {
        const route = overPlace(planRoute(random, { ...need, arrivalDeg: axes[i] }));
        const isApart = angleBetween(route.arrivalDeg, context.axisDeg) >= APART_DEG.least;
        const { points, key } = route;
        const score = closeTo(points.slice(0, key + 1), points.slice(key)) + (isApart ? 0 : 1);
        if (!best || score < best.score) best = { target, route, score };
        if (!score) return attackOn(flight, best);
      }
    }
    return attackOn(flight, best);
  },

  sead(random, flight, context) {
    const { targets, done, axisDeg } = context;
    const taken = done.filter((f) => f.part === 'sead').map((f) => f.target);
    const target = targets.radars.find((radar) => !taken.includes(radar)) ?? targets.radars[0] ?? null;
    const axesDeg = [axisDeg, ...done.map((f) => f.route.arrivalDeg)].filter(Number.isFinite);
    const place = target ?? { ...targets.objective, reachM: 0 };
    const route = planSead(random, { ...wayOf(flight, context), target: place, axesDeg, hasTarget: Boolean(target) });
    return stationed({ ...flight, target }, route, context, target ? null : 'NO_RADAR_TO_HUNT');
  },

  cap(random, flight, context) {
    const { scene, done } = context;
    const enemyDeg = headingTo(scene.base, scene.objective);
    const others = done.filter((f) => f.part === 'cap').map((f) => f.route.centre);
    return stationed(flight, planCap(random, { ...wayOf(flight, context), objective: scene.objective, enemyDeg, others }), context);
  },

  /** With those of its own kind, the attack first: `readTeam` leaves no escort without them. */
  escort(random, flight, context) {
    const led = [...context.done.filter((f) => f.part === 'attack'), ...context.main].filter((f) => f.category === flight.category);
    const one = led[flight.rank % led.length];
    return { flight: { ...flight, leads: one.slot, route: planEscort(wayOf(flight, context), one) } };
  },
};

/** Only what flies over the objective bears its name. */
const attackOn = (flight, { target, route }) => ({ flight: { ...flight, target, route: target.isObjective ? route
  : { ...route, points: route.points.map((p) => (p.name === 'OBJ' ? { ...p, name: 'TGT' } : p)) } } });

/** A flight that found no free sky waits on its way there, and that is said. */
const stationed = (flight, route, context, code = null) => (route ? { flight: { ...flight, route }, code }
  : { flight: { ...flight, route: planHalfway(wayOf(flight, context), context.scene.objective) }, code: 'NO_FREE_SKY' });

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

/** Every place of a broken line flown at a pace, with its second from H. */
function placesOn(points, startS, metresPerS) {
  let s = startS;
  return points.slice(1).flatMap((p, i) => {
    const from = points[i];
    const metres = distance(from, p);
    const count = Math.max(1, Math.ceil(metres / NEAR.stepM));
    const places = Array.from({ length: count }, (_, k) => (
      { x: from.x + (p.x - from.x) * k / count, y: from.y + (p.y - from.y) * k / count, s: s + metres * k / count / metresPerS }));
    s += metres / metresPerS;
    return places;
  });
}

/** Where a main flight is, from its take-off to its landing. */
function trackOf({ route: { points, key }, kmh }) {
  const metresPerS = kmh / 3.6;
  return placesOn(points, -pathLength(points.slice(0, key + 1)) / metresPerS, metresPerS);
}

/** How many times a plane that dives passes over these places, or a few minutes before or after somebody is there. */
function passesClose({ wayIn, wayOut, kmh, overS }, places) {
  if (!places.length) return 0;
  const metresPerS = kmh / 3.6;
  const target = wayOut[0];
  const track = [...placesOn(wayIn, overS - pathLength(wayIn) / metresPerS, metresPerS), ...placesOn(wayOut, overS, metresPerS)];
  return track.reduce((sum, p) => {
    const metres = distance(p, target);
    if (metres > NEAR.divesWithinM) return sum;
    const seconds = metres < NEAR.targetM ? NEAR.onTargetSeconds : NEAR.seconds;
    return sum + (places.some((q) => Math.abs(p.s - q.s) < seconds && distance(p, q) < NEAR.metres) ? 1 : 0);
  }, 0);
}

/** What there is to strike and to hunt: the groups that were drawn, and those that were there. */
function targetsOf({ mission, tables }, scene, { groups, airfield }) {
  const { objective } = scene;
  const place = { x: objective.x, y: objective.y, slot: 'objective', isObjective: true };
  const radarM = (units) => Math.max(0, ...units.map((u) => tables.threatWeights.units[u.type]?.radarM ?? 0));
  const drawn = groups.filter((plan) => plan.slot !== 'friendly' && plan.template);
  const own = objective.group?.units ?? objective.units ?? [];
  const others = mission.threats.filter((t) => t.id !== objective.group?.id);
  const fromAxis = (plan) => angleBetween(headingTo(objective, plan), scene.approach.arrivalDeg);
  const sites = [
    ...(radarM(own) ? [{ ...place, radiusM: objective.radiusM, rangeM: rangeOf(own, tables) }] : []),
    ...(airfield && radarM(airfield.defence) ? [{ x: place.x, y: place.y, isAirfield: true, radiusM: 0, rangeM: airfield.rangeM }] : []),
    ...drawn.filter((plan) => radarM(plan.units)).map((plan) => ({ ...plan, rangeM: plan.template.rangeM })),
    ...others.filter((t) => radarM(mission.group(t.id).units)).map((t) => ({ ...t, groupId: t.id })),
  ].map(({ x, y, slot, groupId, isObjective, isAirfield, radiusM, rangeM }) => (
    { x, y, slot, groupId, isObjective, isAirfield, rangeM, reachM: isLongArm(rangeM) ? circleOf({ x, y, radiusM, rangeM }).reachM : 0 }));
  const covers = (site) => distance(site, objective) < site.reachM;
  const radars = sites.filter((site) => covers(site) || distance(site, objective) < CONCERNS_M)
    .sort((a, b) => covers(b) - covers(a) || b.reachM - a.reachM);
  // to each his own: what the hunters go for is not for the others
  const hunted = radars.slice(0, scene.others.filter((f) => f.part === 'sead').length).map(({ slot }) => slot);
  return {
    objective: place, radars,
    opening: drawn.filter(({ slot }) => OPENS_THE_WAY.has(slot) && !hunted.includes(slot))
      .filter((plan) => distance(plan, objective) < NEAR_OBJECTIVE_M).sort((a, b) => fromAxis(a) - fromAxis(b))
      .map(({ x, y, slot }) => ({ x, y, slot, isObjective: false })),
  };
}
