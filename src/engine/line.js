/**
 * The front line, on a map that has one (`front` in theatres.json): it goes from one edge of the map to the other, and each side has its
 * ground behind it. What the user asked for goes before it: a place, or an airfield that he gave to a side.
 */

import { distance } from '../core/geo.js';
import { travel } from './geometry.js';

/** Between the line and the objective; further only for a base that is itself deep in the ground of the enemy. */
export const BEYOND_M = { least: 2000, most: 80000 };
/** A close support is fought on the line: the middle of each force is this far behind it, that of the enemy no further than the second. */
export const CONTACT_M = [200, 2200];
/** Below 10 km, 30, 80, or beyond: what a training keeps of how far behind the line the real objective is. */
const DEPTHS_M = [10000, 30000, BEYOND_M.most, Infinity];
/** How much ground of the enemy a mission of each genre wants within reach of its base: a column needs a road that comes closer. */
const NEEDS_M = { strike: 5000, support: 0, interdiction: 15000, airDefence: 5000, transport: 0 };
/** A base from which the furthest place would only just do is not a likely one. */
const SHARE_OF_REACH = 0.85;
const SAMPLE_M = 2000;
const SQUARE_M = 8000;
/** From a base that is too far, the objective is where the line is about the nearest. */
const NEAREST_STRETCH_M = 20000;
const INLAND_M = 40000;
const DEEPER_M = 10000;

/**
 * @param {{ front?: [number, number][], bullseyes: object }} theatre
 * @param {object} terrain
 * @returns {{ depthM: (p: object, side: string) => number, nearestTo: (p: object) => { x: number, y: number }, places: object[],
 *             placesFrom: (base: object) => object[], fightsFrom: (base: object) => object[] }|null}
 */
export function lineOf({ front, bullseyes }, terrain) {
  if (!front) return null;
  if (!known.has(terrain)) known.set(terrain, readLine(front, bullseyes.red, terrain));
  return known.get(terrain);
}

/** A terrain is opened once, and so is its line. */
const known = new WeakMap();

function readLine(front, red, terrain) {
  const legs = front.slice(1).map(([bx, by], i) => {
    const [ax, ay] = front[i], dx = bx - ax, dy = by - ay;
    return { ax, ay, dx, dy, square: dx * dx + dy * dy, isRedLeft: dx * (red.y - ay) - dy * (red.x - ax) > 0 };
  });
  /** The nearest place of these legs. */
  const nearestOf = (some, { x, y }) => {
    let nearestX = 0, nearestY = 0, least = Infinity;
    for (const { ax, ay, dx, dy, square } of some) {
      const px = x - ax, py = y - ay;
      const share = Math.min(1, Math.max(0, (px * dx + py * dy) / square));
      const offX = px - dx * share, offY = py - dy * share, away = offX * offX + offY * offY;
      if (away < least) {
        nearestX = x - offX;
        nearestY = y - offY;
        least = away;
      }
    }
    return { x: nearestX, y: nearestY, metres: Math.sqrt(least) };
  };
  /** Does the straight way from here to the red bullseye cross the line an even number of times? A corner belongs to one of its legs. */
  const isRedAt = ({ x, y }) => {
    const wx = red.x - x, wy = red.y - y;
    let isEven = true;
    // thousands of times for one draw: no list is made
    for (const { ax, ay, dx, dy, isRedLeft } of legs) {
      const px = x - ax, py = y - ay, turn = wy * px - wx * py;
      if (turn > 0 !== turn - wy * dx + wx * dy > 0 && dx * py - dy * px > 0 !== isRedLeft) isEven = !isEven;
    }
    return isEven;
  };
  /** A search asks for thousands of places: each square of the map knows the legs that may be the nearest there, and whose ground it is. */
  const squares = new Map();
  const squareOf = ({ x, y }) => {
    const [i, j] = [Math.floor(x / SQUARE_M), Math.floor(y / SQUARE_M)], key = i * 10000 + j;
    if (!squares.has(key)) {
      const middle = { x: (i + 0.5) * SQUARE_M, y: (j + 0.5) * SQUARE_M }, cornerM = SQUARE_M * 0.71;
      const { metres } = nearestOf(legs, middle);
      squares.set(key, { legs: legs.filter((leg) => nearestOf([leg], middle).metres <= metres + 2 * cornerM),
        isRed: metres > cornerM ? isRedAt(middle) : null });
    }
    return squares.get(key);
  };
  const lookFrom = (p) => {
    const square = squareOf(p);
    return { ...nearestOf(square.legs, p), isRed: square.isRed ?? isRedAt(p) };
  };
  // the front of the Baltic counts far out, where the tiles of the map stop: Bornholm, or a carrier, have the coast behind it within reach
  const isAshore = (p) => !['water', 'outside'].includes(terrain.ground(p));
  const places = legs.flatMap(({ ax, ay, dx, dy }) => {
    const count = Math.max(1, Math.round(Math.hypot(dx, dy) / SAMPLE_M));
    return Array.from({ length: count }, (_, k) => ({ x: ax + dx * k / count, y: ay + dy * k / count }));
  }).map((p) => ({ ...p, isAshore: isAshore(p) })).filter((p) => p.isAshore || terrain.isSeaBeyond?.(p));
  // the line of another country than this terrain
  if (!places.length) return null;
  const byBase = new Map();
  /** The same places, the nearest to a base first, with `awayM`: sorted once for each base, and asked thousands of times. */
  const placesFrom = (base) => {
    const key = `${base.x}|${base.y}`;
    if (!byBase.has(key)) byBase.set(key, places.map((p) => ({ ...p, awayM: distance(p, base) })).sort((a, b) => a.awayM - b.awayM));
    return byBase.get(key);
  };
  const ashore = new Map();
  const fightsFrom = (base) => {
    const all = placesFrom(base);
    if (!ashore.has(all)) ashore.set(all, all.filter((p) => p.isAshore));
    return ashore.get(all);
  };
  return {
    /** How far a place is behind the line, on the ground of a side; less than nothing on the ground of the other. */
    depthM(p, side) {
      const { metres, isRed } = lookFrom(p);
      return isRed === (side === 'red') ? metres : -metres;
    },
    nearestTo: lookFrom,
    /** All along it, but at sea and off the map; and yet far out at sea, where the tiles of the map stop. */
    places,
    /** From a base to the nearest of these places. */
    landM: (base) => placesFrom(base)[0].awayM,
    placesFrom,
    /** Those of them where two forces may meet: nobody fights on the ground far out at sea, however near it is to a ship. */
    fightsFrom,
  };
}

/**
 * How far behind the line the objective of a training may be, for a real one that is so far: on the same side, and of the same order. The
 * same few answers for every mission, so that no number of trainings says more of the real one.
 * @returns {{ behindM: [number, number], sameSideM: [number, number] }} `behindM` of an order, and what will do on that side when nothing
 *   is found there: a line in the hills has few places for a fight
 */
export function depthsLike(genre, depthM) {
  if (genre === 'support' && depthM >= 0 && depthM <= CONTACT_M[1]) return { behindM: CONTACT_M, sameSideM: [CONTACT_M[0], DEPTHS_M[0]] };
  if (genre === 'transport' && depthM >= 0 && depthM <= JUST_AHEAD_M) return { behindM: [0, JUST_AHEAD_M], sameSideM: [0, JUST_AHEAD_M] };
  const i = DEPTHS_M.findIndex((most) => Math.abs(depthM) <= most), least = DEPTHS_M[i - 1] ?? 0;
  return depthM < 0 ? { behindM: [-DEPTHS_M[i], -least], sameSideM: [-Infinity, 0] }
    : { behindM: [Math.max(BEYOND_M.least, least), DEPTHS_M[i]], sameSideM: [BEYOND_M.least, Infinity] };
}

export const isBetween = ([least, most], metres) => metres >= least && metres <= most;

/** Did the user ask for a place on our own side of the line? That is his wish. */
const isAskedOnOurs = ({ line, enemy, order: { objective: { near } } }) => Boolean(near) && line.depthM(near, enemy) < 0;

/** May an objective stand here, as far as the line is concerned? */
export function isBeyondLine(world, point, base) {
  const { line, enemy, order } = world;
  const { near, behindM } = order.objective, depthM = line.depthM(point, enemy);
  if (behindM) return isBetween(behindM, depthM);
  if (isAskedOnOurs(world)) return true;
  if (near) return depthM >= Math.min(BEYOND_M.least, line.depthM(near, enemy));
  if (order.genre === 'support') return isBetween(CONTACT_M, depthM);
  return depthM >= BEYOND_M.least && depthM <= mostBeyondM(world, base);
}

/** For a base on the ground of the enemy, that somebody chose: as far behind the line as it is. */
const mostBeyondM = ({ line, enemy }, base) => Math.max(BEYOND_M.most, line.depthM(base, enemy));

/** How far a base of ours is from the line, 0 beyond it; and from where it runs on land. */
const behindM = ({ line, order }, base) => Math.max(0, line.depthM(base, order.side));
const fromLandM = ({ line, order }, base) => (line.depthM(base, order.side) > 0 ? line.landM(base) : 0);

/** Does the session reach from this base what this genre strikes? */
export const isNearLine = (world, base) => !world.line
  || fromLandM(world, base) + NEEDS_M[world.order.genre] <= world.players.reach.maxM * SHARE_OF_REACH;

/** How much further than the session one has to look from a base that somebody chose, to find ground of the enemy. */
export const furtherToLineM = (world, base) => (world.line ? behindM(world, base) + INLAND_M : 0);

/**
 * Around the line rather than around the base: for the fights that are on it, and from a base that is too far from it.
 * @returns {{ x: number, y: number }|null} null when the line has nothing to do with this search
 */
export function drawPointAtLine(random, progress, { line, order, players: { reach }, isTooFar }, base) {
  const isFight = order.genre === 'support';
  if (!line || !(isFight || isTooFar)) return null;
  const places = isFight ? line.fightsFrom(base) : line.placesFrom(base);
  if (!places.length) return null;
  const [leastM, mostM] = isTooFar ? [0, Math.max(reach.maxM, places[0].awayM) + NEAREST_STRETCH_M * (1 + 4 * progress)]
    : [reach.minM * 0.7, reach.maxM];
  const [from, to] = [leastM, mostM].map((metres) => countCloser(places, metres));
  if (to === from) return null;
  const place = places[from + Math.floor(random() * (to - from))];
  return travel(place, random() * 360, random() * (isFight ? CONTACT_M[1] : INLAND_M));
}

/** Where a fight on the line may be, that close to a place that is on it. */
export function drawPointOfFight(random, { line }, near, withinM) {
  const places = line.fightsFrom(near);
  const place = places[Math.floor(random() * Math.max(1, countCloser(places, withinM)))];
  return travel(place, random() * 360, random() * CONTACT_M[1]);
}

/** How many of these places, the nearest first, are closer than this. */
function countCloser(places, metres) {
  let [least, most] = [0, places.length];
  while (least < most) {
    const middle = (least + most) >> 1;
    if (places[middle].awayM < metres) least = middle + 1;
    else most = middle;
  }
  return least;
}

/**
 * Where the enemy of an objective may stand and drive: on his side of the line, no closer to it than the objective or than what is
 * usual. Anywhere, when the objective itself is on our side: the user wants the enemy there.
 */
export function enemyGround({ line, enemy }, objective) {
  // men are taken to our side: the enemy is across the line all the same
  if (line && objective.pickup) return (p) => line.depthM(p, enemy) >= ACROSS_M;
  const leastM = line ? Math.min(BEYOND_M.least, line.depthM(objective, enemy)) : -1;
  return leastM < 0 ? () => true : (p) => line.depthM(p, enemy) >= leastM;
}

/** Helicopters do not go round by the rear of the enemy: how much further than what they go for a place is behind the line. */
export function deeperThan({ line, enemy }, objective) {
  if (!line) return undefined;
  const mostM = Math.max(0, line.depthM(objective, enemy)) + DEEPER_M;
  return (p) => Math.max(0, line.depthM(p, enemy) - mostM);
}

/** Is the fight one that the draw places, and so on the line? In front of what somebody asked for, both sides stand anywhere. */
export const isFoughtOnLine = ({ line, order: { objective: { near, behindM, groupId } } }) => Boolean(line) && groupId === undefined
  && (behindM ? behindM[1] === CONTACT_M[1] : !near);

/** Where a side stands in such a fight: at home. */
export const homeGround = (world, side) => (isFoughtOnLine(world) ? (p) => world.line.depthM(p, side) >= CONTACT_M[0] : () => true);

/** Can a mission from this base go beyond the line in the session, be it a little? */
export const reachesBeyond = (world, base) => !world.line || Boolean(world.order.objective.near)
  || behindM(world, base) + (['support', 'transport'].includes(world.order.genre) ? 0 : BEYOND_M.least) <= world.players.reach.mostM;

/** Our own ground, whatever was asked. */
export const ourGround = ({ line, order }) => (line ? (p) => line.depthM(p, order.side) >= 0 : () => true);

/** The place of the line that is the nearest to a point, among those that one passes on the way to another. */
export function placeOnWay({ line }, from, to) {
  const detourM = (p) => distance(from, p) + distance(p, to);
  return line.places.reduce((best, p) => (detourM(p) < detourM(best) ? p : best));
}

/** Whoever fires on those who come behind the line is across it by so much at least. */
export const ACROSS_M = 500;
/** Men may be taken this far beyond the line: « just in front ». */
export const JUST_AHEAD_M = 1500;

/** More names than this say nothing. */
const NAMES = 6;

/**
 * What the user wanted, and that the line would have put elsewhere: the objective, the troops that we place in front of it, a base, the
 * airfields that he gave to a side. A training is where the real mission is, and not where somebody asked for it: `what`.
 */
export function acrossLine({ line, order, enemy, mission }, { bases, objective }) {
  if (!line) return [];
  const isAcross = (p, side) => line.depthM(p, side) < 0;
  // men are taken to our own side: what is said then is a drop-off on the other one
  const isHome = order.genre === 'transport';
  const homes = [...new Set(bases.filter((b) => isAcross(b, order.side)).map((b) => (b.airfield ?? b.pad)?.name).filter(Boolean))];
  const others = mission.airfields.filter((a) => a.side && !a.isByLine && isAcross(a, a.side) && !homes.includes(a.name)
    && a.id !== objective.airfield?.id).sort((a, b) => distance(a, objective) - distance(b, objective)).map(({ name }) => name);
  const names = [...others.slice(0, NAMES), ...(others.length > NAMES ? ['…'] : [])].join(', ');
  const objectiveM = Math.round(-line.depthM(objective, enemy));
  const { friends, advance, isThere } = objective;
  const troops = friends && !isThere ? [friends, ...(advance?.by === 'friends' && advance.from ? [advance.from] : [])] : [];
  const troopsM = Math.round(Math.max(0, ...troops.map((p) => -line.depthM(p, order.side))));
  const like = order.objective.behindM && { what: 'training' };
  const across = (code, distanceM) => (distanceM > 0 ? [{ role: 'objective', code, params: { distanceM, ...like } }] : []);
  return [
    ...(isHome ? across('DROP_ACROSS_THE_LINE', -objectiveM - JUST_AHEAD_M) : across('OBJECTIVE_ON_OUR_SIDE', objectiveM)),
    ...across('FRIENDS_ACROSS_THE_LINE', troopsM),
    ...homes.map((base) => ({ role: 'flight', code: 'BASE_ACROSS_THE_LINE', params: { base } })),
    ...(others.length ? [{ role: 'objective', code: 'AIRFIELDS_ACROSS_THE_LINE', params: { names } }] : []),
  ];
}
