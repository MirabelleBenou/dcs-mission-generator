/** Where a flight that does not strike has its place: a racetrack in the sky, or the side of those that it escorts. */

import { distance, headingTo, lengthInCircle, offset, pathLength } from '../core/geo.js';
import { angleBetween, travel } from './geometry.js';
import { SAFE_MARGIN_M } from '../core/limits.js';
import { underFire } from '../core/threats.js';
import { between } from './random.js';

const TRIES = 80;
const PLACES_TO_COMPARE = 12;
/** One point on a way of transit, this share of it to the side, when the straight line goes through a range. */
const ASIDE = [0, 0.12, -0.12, 0.25, -0.25, 0.4, -0.4, 0.6, -0.6];
const PER_METRE_UNDER_FIRE = 6;
/**
 * Between the enemy and the objective, across the way that his fighters would come; further on that side when there is no free sky;
 * anywhere around as a last resort. Two flights do not keep the same sky: `apartM`.
 */
const CAP = {
  plane: {
    places: [{ awayM: [20000, 40000], spreadDeg: 60 }, { awayM: [14000, 70000], spreadDeg: 85 }, { awayM: [14000, 70000], spreadDeg: 180 }],
    legM: [30000, 50000], apartM: 25000,
  },
  // with missiles against aircraft, one stays close to the others
  helicopter: {
    places: [{ awayM: [5000, 12000], spreadDeg: 180 }, { awayM: [5000, 30000], spreadDeg: 180 }], legM: [8000, 12000], apartM: 6000,
  },
};
/**
 * Over a flight that it serves, a patrol stays near: when the sky between the enemy and the objective is taken, it comes closer to the
 * others, at a height of its own, rather than go further.
 */
const CLOSER = [1, 0.3, 0];
/** Further than this from the objective, or behind it, a patrol does not stand between it and the enemy. */
const COVERS = { withinM: { plane: 42000, helicopter: 15000 }, withinDeg: { plane: 90, helicopter: 180 } };
/** Beyond the reach of what it hunts, and within that of its missiles. */
const SEAD = { beyondM: [6000, 14000], leastM: 12000, withoutTargetM: [22000, 32000], spreadDeg: 95, legM: [20000, 28000], offAxisDeg: 45,
  widerBy: [1, 1.8] };
const HALFWAY_APART_M = 6000;
/** An escort flies beside the others: helicopters keep in sight of one another. */
const BESIDE_M = { plane: 4000, helicopter: 800 };

/**
 * @typedef {object} StationNeed
 * @property {object} base { x, y }
 * @property {{ x: number, y: number, reachM: number }[]} circles every range that a flight keeps out of
 * @property {object} terrain
 * @property {number} kmh
 * @property {'plane'|'helicopter'} category
 */

/**
 * The racetrack of those who keep the sky: on the side of the enemy, out of every range.
 * @param {StationNeed & { objective: object, enemyDeg: number, others: object[], isServing: boolean }} need enemyDeg: from the objective,
 *   the heading of the enemy; others: the middles of the racetracks of the same sort; isServing: it is there for one flight, whose place
 *   `objective` is
 * @returns {object|null} the route; `aside`: { distanceM, isBehind } when it is not between the enemy and the objective
 */
export function planCap(random, need) {
  const { objective, enemyDeg, others, category, isServing } = need;
  const { places: [first, ...further], legM, apartM } = CAP[category];
  const stages = [...(isServing ? CLOSER : [1]).map((share) => ({ ...first, apartM: share * apartM })), ...further];
  const route = bestTrack(need, stages.length, (stage) => {
    const { awayM, spreadDeg, apartM: leastM = 0 } = stages[stage];
    const centre = travel(objective, enemyDeg + between(random, -spreadDeg, spreadDeg), between(random, ...awayM));
    if (others.some((other) => distance(other, centre) < leastM)) return null;
    return { centre, acrossDeg: headingTo(objective, centre) + 90, legM: between(random, ...legM) };
  });
  if (!route) return null;
  const distanceM = distance(objective, route.centre);
  const isBehind = angleBetween(headingTo(objective, route.centre), enemyDeg) > COVERS.withinDeg[category];
  return { ...route, ...((isBehind || distanceM > COVERS.withinM[category]) && { aside: { distanceM, isBehind } }) };
}

/**
 * The racetrack of those who hunt radars, from a side of their own: neither that of the helicopters, nor that of the attack.
 * @param {StationNeed & { target: { x: number, y: number, reachM: number }, axesDeg: number[], hasTarget: boolean }} need
 */
export function planSead(random, need) {
  const { base, target, axesDeg, hasTarget } = need;
  const home = headingTo(target, base);
  return bestTrack(need, SEAD.widerBy.length, (stage) => {
    const heading = home + between(random, -SEAD.spreadDeg, SEAD.spreadDeg) * SEAD.widerBy[stage];
    if (!stage && axesDeg.some((deg) => angleBetween(heading, deg) < SEAD.offAxisDeg)) return null;
    const metres = hasTarget ? Math.max(SEAD.leastM, target.reachM) + between(random, ...SEAD.beyondM)
      : between(random, ...SEAD.withoutTargetM);
    return { centre: travel(target, heading, metres), acrossDeg: heading + 90, legM: between(random, ...SEAD.legM) };
  });
}

/**
 * The best of a few racetracks that nothing reaches: the nearest to the base. A stage only counts when those before it gave nothing.
 * @param {(stage: number) => object|null} drawTrack
 * @returns {object|null} a route, with `key` and `last`
 */
function bestTrack(need, stages, drawTrack) {
  for (let stage = 0; stage < stages; stage++) {
    let best = null;
    let seen = 0;
    for (let i = 0; i < TRIES && seen < PLACES_TO_COMPARE; i++) {
      const track = drawTrack(stage);
      const ends = track && [0, 180].map((side) => travel(track.centre, track.acrossDeg + side, track.legM / 2));
      if (!ends || !isFree(need, ends)) continue;
      seen++;
      const isInOrder = distance(ends[0], need.base) < distance(ends[1], need.base);
      const route = routeBy(need, isInOrder ? ends : [ends[1], ends[0]]);
      if (!best || route.score < best.score) best = { ...route, centre: track.centre };
    }
    if (best) return best;
  }
  return null;
}

/** On the map, and out of every range from one end to the other. */
const isFree = ({ circles, terrain }, [a, b]) => [a, b].every((p) => terrain.ground(p) !== 'outside')
  && circles.every((c) => !lengthInCircle(a, b, c, c.reachM + SAFE_MARGIN_M));

/**
 * The way of an escort: with the others from their first point to the one after the objective, at their side. What they attack is theirs:
 * none of its points bears the name of an attack.
 * @param {StationNeed} need
 * @param {{ route: { points: object[], last: number }, kmh: number }} led those that it goes with; `last`: where they leave the objective
 * @param {number} before how many escorts they have already: the second one takes the other side, the third one stands further out
 */
export function planEscort(need, { route: { points, last }, kmh }, before = 0) {
  const along = points.slice(1, last + 1);
  const metres = BESIDE_M[need.category] * (1 + Math.floor(before / 2) / 2);
  const ways = [metres, -metres].map((right) => routeBy(need, along.map((p, i) => {
    const [a, b] = i ? [along[i - 1], p] : [p, along[1]];
    return offset(p, headingTo(a, b), 0, right);
  }))).sort((a, b) => a.score - b.score);
  const best = ways[before % 2];
  const isBeside = (i) => i > best.key && i <= best.last;
  const paceAt = (i) => along[i - best.key].kmh ?? kmh;
  const paced = best.points.map((p, i) => (isBeside(i) ? { ...p, kmh: paceAt(i) } : p));
  return { ...best, avoidableM: ownFire(best, need.circles), points: paced };
}

/** What an escort meets on its own, before it joins the others and after it leaves them: between the two, the way is theirs. */
export function ownFire({ points, key, last }, circles) {
  const legs = points.slice(1).map((to, i) => ({ from: points[i], to })).filter((_, i) => i < key || i >= last);
  return underFire(legs, circles, null).underFireM;
}

/**
 * Back and forth on the first half of the way to a place, for those who have no free sky any closer.
 * @param {number} before how many are there already: each one is a little further to the side
 */
export function planHalfway(need, place, before = 0) {
  const right = Math.ceil(before / 2) * HALFWAY_APART_M * (before % 2 ? 1 : -1);
  const [a, centre, b] = [0.3, 0.4, 0.5].map((share) => offset({ x: need.base.x + (place.x - need.base.x) * share,
    y: need.base.y + (place.y - need.base.y) * share }, headingTo(need.base, place), 0, right));
  return { ...routeBy(need, [a, b]), centre, isHalfway: true };
}

/** From the base to these places and back, round what can be gone round. `key`, `last`: the first and the last of them in the route. */
function routeBy(need, stops) {
  const { base, circles, kmh } = need;
  const [there, back] = [transit(need, base, stops[0]), transit(need, stops.at(-1), base)];
  const places = [base, ...there, ...stops, ...back, base];
  const underFireM = places.slice(1).reduce((sum, p, i) => sum + Math.max(0, ...circles.map((c) => (
    lengthInCircle(places[i], p, c, c.reachM)))), 0);
  const lengthM = pathLength(places);
  const key = there.length + 1;
  return {
    points: places.map(({ x, y }, i) => ({ name: i && i < places.length - 1 ? `WP${i}` : 'BASE', x, y })),
    key, last: key + stops.length - 1,
    lengthM, minutes: lengthM / 1000 / kmh * 60, underFireM, avoidableM: underFireM, ipSafe: true, exitSafe: true,
    score: lengthM + underFireM * PER_METRE_UNDER_FIRE,
  };
}

/** The points between two places: none when the straight line will do. */
function transit({ circles, terrain }, from, to) {
  const metres = distance(from, to);
  const costOf = (way) => {
    const stops = [from, ...way, to];
    const fireM = stops.slice(1).reduce((sum, p, i) => sum
      + circles.reduce((all, c) => all + lengthInCircle(stops[i], p, c, c.reachM), 0), 0);
    return pathLength(stops) + fireM * PER_METRE_UNDER_FIRE;
  };
  return ASIDE.map((share) => (share ? [offset(from, headingTo(from, to), metres / 2, share * metres)] : []))
    .filter((way) => way.every((p) => terrain.ground(p) !== 'outside'))
    .map((way) => ({ way, cost: costOf(way) })).reduce((a, b) => (b.cost < a.cost ? b : a)).way;
}
