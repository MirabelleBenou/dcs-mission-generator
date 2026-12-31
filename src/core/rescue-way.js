/**
 * The way of the helicopter that guards a ship, pure geometry: behind its stern and off one side, never within 150 m of a hull, through
 * every turn. DCS turns a ship in some 200 m and leaves it outside its line for a while: the helicopter cuts the corner on the inside.
 *
 * @typedef {{ x: number, y: number, atS: number }} Place  where somebody is, and when
 * @typedef {{ aheadM: number, rightM: number, lengthM: number, widthM: number }} Hull  seen from the ship that is guarded, on its first
 *   heading; that ship is the first of a list, at 0 and 0
 */
import { distance, headingTo, normalDeg, offset } from './geo.js';
import { KMH } from './kinds.js';

/** No hull is ever nearer. What it aims at is a little more, for the hours are in whole seconds, then more when it has to. */
export const RESCUE_LEAST_M = 150;
const AIMS_M = [160, 230];
/** Under this, a turn is no corner. */
const STRAIGHT_DEG = 5;
/** Up to there it stays on its side when the ship turns towards it; past it, it is on the other one before the turn begins. */
const TOWARDS_DEG = 100;
/** A ship that turns back has no inside: the helicopter stays on the same side of the world. */
const BACK_DEG = 179;
/** Legs that are shorter than this are taken as one, when nothing else will do. */
const SHORTEST_M = [0, 300, 800, 2000, Infinity];
/** Two points of a turn that are nearer than this in time are one. */
const SAME_TIME_S = 2;
/** Further, or faster, it does not guard the ship any more. */
const MOST_M = 400;
const FASTEST_MS = 50;

const radians = (deg) => (deg * Math.PI) / 180;
/** From -180 to 180, over zero to starboard. */
const turnOf = (came, goes) => 180 - normalDeg(180 - (goes - came));

/** Its station beside a place of the ship, on a side: 1 to starboard, -1 to port. */
const stationAt = ({ behindM, besideM }, place, headingDeg, side) => offset(place, headingDeg, -behindM, side * besideM);

/** The side to be on when a turn begins: out of a sharp one, since the ship comes back that way. */
const sideFor = (turnDeg, side) => (
  turnDeg * side > 0 && Math.abs(turnDeg) > TOWARDS_DEG && Math.abs(turnDeg) < BACK_DEG ? -side : side);

/**
 * Where the line that it flies before a turn meets the one that it flies after: so many metres past the corner on the new heading. When the
 * ship turns away from it, it stays on its side, or crosses the wake as soon as the two lines meet behind the corner.
 * @returns {{ side: number, aheadM: number }}  `side`: the one that it is on afterwards
 */
function cornerOf(turnDeg, side, { behindM, besideM }) {
  const towards = side * Math.tan(radians(turnDeg / 2)),
    stays = towards > 0 ? Math.abs(turnDeg) <= TOWARDS_DEG : -towards * behindM < besideM;
  return stays ? { side, aheadM: besideM * towards } : { side: -side, aheadM: besideM / towards };
}

/**
 * Its points along those of the ship, from the first one to the last: at each, its station at the hour of the ship; at a turn, once more
 * where it takes the new heading, at the hour when its station comes there.
 * @param {Place[]} places  of the ship @param {number} side  the one that it begins on
 * @returns {(Place & { of: number, side: number })[]}  `of`: which place of the ship it is for
 */
function alongside(station, places, side) {
  const legs = places.slice(1).map((place, i) => headingTo(places[i], place)),
    points = [{ ...stationAt(station, places[0], legs[0], side), atS: places[0].atS, of: 0, side }];
  let now = side;
  for (let i = 1; i < places.length; i++) {
    const place = places[i],
      turnDeg = i < legs.length ? turnOf(legs[i - 1], legs[i]) : 0;
    now = sideFor(turnDeg, now);
    points.push({ ...stationAt(station, place, legs[i - 1], now), atS: place.atS, of: i, side: now });
    if (Math.abs(turnDeg) < STRAIGHT_DEG) continue;
    const next = places[i + 1],
      pace = distance(place, next) / (next.atS - place.atS),
      corner = cornerOf(turnDeg, now, station),
      atS = place.atS + (station.behindM + corner.aheadM) / pace;
    now = corner.side;
    if (atS < place.atS + SAME_TIME_S || atS > next.atS - SAME_TIME_S) continue;
    points.push({ ...offset(place, legs[i], corner.aheadM, now * station.besideM), atS, of: i, side: now });
  }
  return points;
}

/** The places that are far enough from the one before; the first and the last always are, and those that `kept` names. */
function withoutShortLegs(places, leastM, kept) {
  if (!leastM) return places;
  const all = [places[0]];
  places.slice(1).forEach((place, i) => {
    if (kept.includes(place) || i === places.length - 2 || distance(all.at(-1), place) >= leastM) all.push(place);
  });
  return all;
}

// ---------------------------------------------------------------- how near it comes

/** Where somebody is at an hour, on straight legs. */
function placeAt(places, atS) {
  const found = places.findIndex((place) => place.atS >= atS),
    i = found < 0 ? places.length - 1 : Math.max(1, found),
    [a, b] = [places[i - 1], places[i]],
    share = Math.min(1, Math.max(0, (atS - a.atS) / (b.atS - a.atS || 1)));
  return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
}

/** A place as it is seen from the ship. */
function seenFrom(ship, headingDeg, point) {
  const { x, y } = offset({ x: 0, y: 0 }, -headingDeg, point.x - ship.x, point.y - ship.y);
  return { aheadM: x, rightM: y };
}
const fromHull = ({ aheadM, rightM }, hull) => Math.hypot(
  Math.max(0, Math.abs(aheadM - hull.aheadM) - hull.lengthM / 2), Math.max(0, Math.abs(rightM - hull.rightM) - hull.widthM / 2));

/** The least distance to a hull on a straight way between two places seen from the ship: it falls, then rises, so a search by thirds. */
function leastBetween(from, to, hull) {
  const at = (share) => fromHull({ aheadM: from.aheadM + (to.aheadM - from.aheadM) * share,
    rightM: from.rightM + (to.rightM - from.rightM) * share }, hull);
  let [low, high] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const third = (high - low) / 3;
    if (at(low + third) < at(high - third)) high -= third;
    else low += third;
  }
  return at((low + high) / 2);
}

/** Nobody has seen in DCS whether the ships of a group turn with the first one, or keep their bearing: both count. */
const bothWays = (hull, turnedDeg) => {
  const { x, y } = offset({ x: 0, y: 0 }, -turnedDeg, hull.aheadM, hull.rightM);
  return [hull, { ...hull, aheadM: x, rightM: y }];
};

/**
 * How near its way comes to the hulls, and how far from the ship that it guards, by the hours of both.
 * @param {Place[]} places  of the ship @param {Hull[]} hulls  the one that it guards first @param {Place[]} points  its own
 * @returns {{ leastM: number, mostM: number }}
 */
export function rangeOf(places, [own, ...others], points) {
  const hours = [...new Set([...places, ...points].map(({ atS }) => atS))].filter((atS) => atS <= places.at(-1).atS).sort((a, b) => a - b),
    firstDeg = headingTo(places[0], places[1]);
  let [leastM, mostM] = [Infinity, 0];
  for (let i = 1; i < hours.length; i++) {
    const [from, to] = [hours[i - 1], hours[i]].map((atS) => [placeAt(places, atS), placeAt(points, atS)]),
      headingDeg = distance(from[0], to[0]) ? headingTo(from[0], to[0]) : firstDeg,
      [start, end] = [from, to].map(([ship, point]) => seenFrom(ship, headingDeg, point)),
      hulls = [own, ...others.flatMap((hull) => bothWays(hull, headingDeg - firstDeg))];
    leastM = Math.min(leastM, ...hulls.map((hull) => leastBetween(start, end, hull)));
    mostM = Math.max(mostM, fromHull(start, own), fromHull(end, own));
  }
  return { leastM, mostM };
}

/** Can a helicopter fly it, with hours in whole seconds? */
const canFly = (points) => points.slice(1).every((point, i) => {
  const tookS = point.atS - points[i].atS;
  return tookS >= SAME_TIME_S && distance(points[i], point) <= FASTEST_MS * tookS;
});
/** How good a way is that is not what one wants: near a hull is as bad as far from the ship. */
const worthOf = ({ flies, leastM, mostM }) => (flies ? 0 : -1e6) + Math.min(leastM, RESCUE_LEAST_M) - Math.max(0, mostM - MOST_M);

/**
 * The way beside a ship that sails: the first that keeps 150 m from every hull and stays near, else the one that comes the least near.
 * @param {Place[]} places  of the ship @param {Hull[]} hulls  the one that it guards first
 * @param {number | null} home  on a round: which place the last one goes back to; the places then have their `speedKmh`
 * @returns {{ points: (Place & { of: number, side: number })[], leastM: number, mostM: number, backTo: number | null }}  `of`: which of
 *   the `places`; on a round, those that follow the last are for the end of the lap, and `backTo` is the point where the next one goes on
 */
export function wayBeside(places, hulls, home = null) {
  const lap = home === null ? places : roundFrom(places, home);
  let best = null;
  for (const way of waysBeside(places, lap, hulls, home)) {
    const found = { ...way, ...rangeOf(lap, hulls, way.points) };
    if (!best || worthOf(found) > worthOf(best)) best = found;
    if (worthOf(best) >= RESCUE_LEAST_M) break;
  }
  const { points, leastM, mostM } = best;
  return { points, leastM, mostM, backTo: home === null ? null : points.findIndex(({ of }) => of === home + 1) };
}

/** What can be tried: from one side or from the other, near then further, along every leg then along the long ones. */
function* waysBeside(places, lap, hulls, home) {
  const [{ lengthM, widthM }] = hulls;
  for (const leastM of SHORTEST_M) {
    const kept = withoutShortLegs(lap, leastM, home === null ? [] : [places[home], places[home + 1], places.at(-1), ...lap.slice(-2)]);
    for (const aimM of AIMS_M) for (const side of [1, -1]) {
      const station = { behindM: lengthM / 2 + aimM, besideM: widthM / 2 + aimM },
        all = alongside(station, kept, side).map((point) => ({ ...point, of: lap.indexOf(kept[point.of]) })),
        // the last place of a lap is the second of the next one: it only gives the heading
        points = home === null ? all : all.filter(({ of }) => of < lap.length - 1);
      yield { points, flies: canFly(points) };
    }
  }
}

/** The places of a lap, then the first of the next one: the ship is back at `home`, then where it went from there. */
function roundFrom(places, home) {
  const last = places.at(-1),
    [start, next] = [places[home], places[home + 1]],
    // the speed of a point is that of the way to it
    pace = (start.speedKmh || places[1].speedKmh) / KMH,
    backS = last.atS + distance(last, start) / pace;
  return [...places, { ...start, atS: backS }, { ...next, atS: backS + next.atS - start.atS }];
}
