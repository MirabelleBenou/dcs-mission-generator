/** Where the players fly from, and how far they can go. */

import { distance } from '../core/geo.js';
import { BASE_MARGIN_M, LOOP, SESSION } from '../core/limits.js';
import { longestWayM } from '../core/session.js';
import { circleOf, covers } from '../core/threats.js';
import { canUse, fieldsFor, isNearEnough, placesFor } from './decks.js';
import { forwardPad } from './farp.js';
import { readyMin } from './hours.js';
import { isNearLine, reachesBeyond } from './line.js';
import { besidePad } from './pads.js';

/** At the very most, the way there and the way back still part, a few kilometres on each side of the straight line. */
const TIGHT_LOOP = 1.07;
/** The map is not larger. */
const FARTHEST_M = 200000;
const NEAREST_SHARE = 0.5;
const NEAREST_MAX_M = { helicopter: 45000, plane: 80000 };
/** Closer to the place that was asked, an airfield is on the front line, and the flight is over before it began. */
export const NEAREST_BASE_M = { helicopter: 15000, plane: 40000 };
const BASES_TO_TRY = 12;
/** What the map alone has, and only somewhere: when one of these is asked, a base with one within reach is looked for among all. */
const ONLY_SOMEWHERE = new Set(['building', 'bridge']);
/** With fewer airfields than this that have the front line in reach, helicopters leave from their own fields as well. */
const FEW_BASES = 3;
/** Closer to the line, a field is within range of the guns across it: another goes before it. */
const UNDER_GUNS_M = 5000;
const BASES_NEAR_A_PLACE = 3;
const COVERED_WITHIN_M = 40000;
const NEIGHBOUR_M = 60000;

/** How far an objective may be from its base, at the very most, for a way of this length. */
export const farthestM = (longestM) => longestM / 2 / TIGHT_LOOP;

/**
 * Nearest and farthest objective for flights that go together: the one that goes the least far in the session decides.
 * @param {import('../core/session.js').Pace[]} paces
 * @param {number} [waitsUntilMin] see `longestWayM`
 * @returns {{ minM: number, maxM: number, mostM: number, longestM: number }} maxM: with room for a way back that is another one; mostM: the
 *   furthest that the session allows at all; longestM: the whole way
 */
export function reachOf(paces, sessionMin, category, waitsUntilMin) {
  const longestM = Math.min(...paces.map((pace) => longestWayM(pace, sessionMin, waitsUntilMin)));
  const maxM = Math.min(longestM / 2 / LOOP, FARTHEST_M);
  const minM = Math.min(maxM * NEAREST_SHARE, NEAREST_MAX_M[category]);
  return { minM, maxM, mostM: farthestM(longestM), longestM };
}

/** Does a mission to this place fit in the session, from this base, and from those that some flights have already? */
export const isInSession = ({ players: { reach, flights } }, point, base) => (flights.length
  ? flights.every((f) => distance(point, f.base ?? base) <= f.farthestM) : distance(point, base) <= reach.mostM);

/**
 * Has this airfield room for all these flights at once, whichever stands the first ones take? On a ship, planes and helicopters have places
 * of their own, as `roomOnPad` counts them: DCS had two F-14 and two UH-1H together on a Forrestal.
 */
export function hasRoom(world, airfield, flights) {
  const taken = {};
  return flights.every((f) => {
    const sort = airfield.isDeck ? f.category : 'any';
    taken[sort] = (taken[sort] ?? 0) + f.count;
    return placesFor(world, airfield, f) >= taken[sort];
  });
}

const isAttacked = (airfield, objective) => Boolean(objective && objective.airfield) && objective.airfield.id === airfield.id;

/**
 * The bases to try, likeliest first. When flights have theirs, that of the one that goes the least far; otherwise the friendly airfields
 * that have room for all of them, or for the first one when there is none: the others then go to the next airfields. For a place that is
 * already chosen, the nearest that will do, helicopter fields and pads included when nobody flies a plane; then the others, by `tier`, for
 * the places where nothing can be done from those; and a new pad instead of these, when the order wants one.
 * @param {object} [given] an objective that is already chosen
 * @returns {{ x: number, y: number, airfield: object|null, tier?: number }[]}
 */
export function candidateBases(world, random, given) {
  const { order, players: { flights } } = world;
  const [placed] = flights.filter((f) => f.base).toSorted((a, b) => a.farthestM - b.farthestM);
  if (placed) return [placed.base];
  // a pad that somebody chose: they start on the ground beside it, when there is room
  const chosen = flights.find((f) => f.pad), beside = chosen ? roomAt(world, chosen.pad, flights) : null;
  if (beside) return [beside];
  const target = given || order.objective.near;
  if (!target && world.line) return basesAtLine(world, random);
  const ranked = target ? nearestFirst(world, target, given) : anyOf(world, random);
  const most = target ? BASES_NEAR_A_PLACE : ONLY_SOMEWHERE.has(order.objective.kind) ? Infinity : BASES_TO_TRY;
  const usableBy = (guests) => {
    const usable = [];
    for (const { place, tier } of ranked) {
      const isEnough = usable.filter((b) => b.tier === tier).length === most || (!target && usable.length && usable[0].tier !== tier);
      const base = isEnough ? null : roomAt(world, place, guests);
      if (base) usable.push({ ...base, tier });
    }
    return usable;
  };
  const forAll = usableBy(flights);
  const bases = forAll.length || flights.length < 2 ? forAll : usableBy(flights.slice(0, 1));
  const pad = target && order.players.farp && isForRotors(flights) && bases.every(({ tier }) => tier >= TIER.tooFar)
    ? forwardPad(world, target, bases[0] ?? ranked[0]?.place) : null;
  return pad ? [pad] : bases;
}

/**
 * With a front line, when nothing was asked: the airfields that have it within reach and room for everybody, and then what is worth less,
 * by `tier`: room for the first flight only, the others being next door; then those that are too close to the line, or from
 * which the session hardly goes across; and the others, the nearest first, when there is nothing else.
 */
function basesAtLine(world, random) {
  const { flights } = world.players;
  const rooms = [flights, ...(flights.length > 1 ? [flights.slice(0, 1)] : [])], ranked = anyOf(world, random), bases = [];
  const isLikely = ({ place, tier }) => tier < TIER.tooFar && world.line.landM(place) >= UNDER_GUNS_M;
  const rankOf = (one) => (isLikely(one) ? 0 : reachesBeyond(world, one.place) ? 1 : 2);
  const ranks = ranked.map(rankOf);
  for (const rank of [0, 1, 2]) {
    // from the others the session never goes across: they are for whoever has nothing else
    if (rank === 2 && bases.length) break;
    rooms.forEach((guests, i) => {
      const tier = rank * rooms.length + i;
      for (const { place } of ranked.filter((_, k) => ranks[k] === rank)) {
        if (bases.filter((base) => base.tier === tier).length === BASES_TO_TRY) break;
        const base = bases.some(({ airfield }) => airfield === place) ? null : roomAt(world, place, guests);
        if (base) bases.push({ ...base, tier });
      }
    });
  }
  return bases;
}

/** As far as this from men who wait, a helicopter still leaves from home. */
const HOME_OF_MEN_M = 20000;

/**
 * The bases for men who wait somewhere already, since somebody holds them there: that of the last draw, then the nearest ones. The usual
 * ones when there is none, or when somebody chose one.
 */
export function basesForMen(world, random, place) {
  const { mission, order, players: { flights } } = world;
  const near = flights.some((f) => f.base || f.pad) ? []
    : [...fieldsFor(world, flights), ...mission.pads.filter((p) => p.side === order.side)]
    .filter((a) => (a.side === order.side || a.side === null) && distance(a, place) <= HOME_OF_MEN_M && isSafe(world, a));
  const isLast = ({ id }) => id !== undefined && id === mission.last.baseId;
  const bases = near.toSorted((a, b) => isLast(b) - isLast(a) || distance(a, place) - distance(b, place))
    .map((a) => roomAt(world, a, flights)).filter(Boolean);
  return bases.length ? bases : candidateBases(world, random);
}

const isForRotors = (flights) => flights.length > 0 && flights.every((f) => f.category === 'helicopter');

/**
 * As a base for all these flights, or null: an airfield with the stands and a runway that is long enough, or open ground beside a pad.
 * @param {object[]} [landing] those of them that need this runway: a base that the user chose for a flight is his
 */
export function roomAt(world, place, flights, landing = flights.length ? flights : [{ category: world.players.category }]) {
  if (place.runways) {
    return landing.every((f) => canUse(place, f, world.tables)) && hasRoom(world, place, flights) ? asBase(place) : null;
  }
  return besidePad(world.ground, place, flights.reduce((sum, f) => sum + f.count, 0));
}

const isSafe = ({ mission }, a) => !mission.threats.some((t) => t.rangeM > 0 && covers(circleOf(t), a, BASE_MARGIN_M));

/**
 * Any airfield will do; first the deck of a carrier for those that it takes, since its author put it there for them, then those where the
 * map is known best. A better tier goes before all the others.
 */
function anyOf(world, random) {
  const { order, terrain, players: { flights } } = world;
  const fields = fieldsFor(world, flights).filter((a) => isOpenTo(order.side, a) && isSafe(world, a));
  const airfields = fields.filter((a) => a.runways.length || a.isDeck);
  const areFew = world.line && isForRotors(flights)
    && airfields.filter((a) => isNearLine(world, a) && roomAt(world, a, flights)).length < FEW_BASES;
  return (areFew ? fields : airfields).map((place) => {
    const score = random() - (place.isDeck ? 2 : isCovered(terrain, place) ? 1 : 0);
    // with a front line, those that have it within reach; for a session that is too short for any, the nearest to it
    return isNearLine(world, place) ? { place, tier: tierOf(place), score }
      : { place, tier: tierOf(place) + TIER.tooFar, score: world.line.landM(place) };
  })
    .sort((a, b) => a.tier - b.tier || a.score - b.score);
}

/**
 * The nearest to a place, of those that the session allows. The objective of the last draw keeps the base that it was flown from, as long
 * as that one is still allowed.
 */
function nearestFirst(world, target, given) {
  const { mission, order, players: { reach, flights, category } } = world;
  const areRotors = isForRotors(flights);
  const leastM = Math.min(reach.minM, NEAREST_BASE_M[category]);
  const airfields = fieldsFor(world, flights).filter((a) => (a.runways.length || a.isDeck || areRotors) && isOpenTo(order.side, a)
    && !isAttacked(a, given) && isNearEnough(a, { category }, target));
  const pads = areRotors ? mission.pads.filter((p) => p.side === order.side) : [];
  return [...airfields, ...pads].filter((a) => isSafe(world, a)).map((place) => {
    const metres = distance(place, target);
    const isLast = order.objective.isKept && place.id !== undefined && place.id === mission.last.baseId && metres <= reach.mostM;
    const [isTooNear, isTooFar] = [metres < leastM, metres > reach.mostM];
    const tier = tierOf(place) + (isTooNear ? TIER.tooNear : isTooFar ? TIER.tooFar : 0);
    // of those that are too near, the least so
    return { place, tier: isLast ? -1 : tier, score: isTooNear ? -metres : metres };
  }).sort((a, b) => a.tier - b.tier || a.score - b.score);
}

/** A side flies from its own airfields; from a neutral one only when none of them will do. */
const isOpenTo = (side, airfield) => airfield.side === side || airfield.side === null;
/** What a base is worth: ours before a neutral one, and before both, one that suits the place that was asked. */
const TIER = { tooNear: 2, tooFar: 4 };
const tierOf = ({ side }) => Number(side === null);
const ownFirst = (a, b) => tierOf(a) - tierOf(b);

export const asBase = (airfield) => ({ x: airfield.x, y: airfield.y, airfield });

/** The other friendly airfields a short flight away, nearest first, from which a flight still does its mission in the session. */
export function neighboursOf(world, base, objective, flight) {
  const { order } = world;
  // when even this base is too far, the user wants it so, and it is said: no further, then
  const mostM = Math.max(flight.farthestM, distance(base, objective));
  // nor does it go next door to the objective: no nearer than a base that is asked for a place, unless the base itself is nearer
  const leastM = Math.min(NEAREST_BASE_M[flight.category], distance(base, objective));
  const isFar = (a) => distance(a, objective) >= leastM && distance(a, objective) <= mostM;
  return fieldsFor(world, [flight]).filter((a) => isOpenTo(order.side, a) && a !== base.airfield && distance(a, base) <= NEIGHBOUR_M
    && isFar(a) && !isAttacked(a, objective) && isNearEnough(a, flight, objective))
    .sort((a, b) => ownFirst(a, b) || distance(a, base) - distance(b, base));
}

/** Those who keep the sky or hunt radars stay after the others were over the objective, and turn once more before they go home. */
const STAYS_AFTER_MIN = 9;

/**
 * Where a flight of another part than the main one may leave from: the airfields on our side of the front, out of fire, first the nearest
 * that its sort of aircraft may have. One that is too near goes before one from which the session is not enough for everybody.
 */
export const airfieldsNearest = (world, goal, flight) => rankedFor(world, goal, flight, usableFor(world, flight)).map(({ place }) => place);

/** Those that this flight may leave from, wherever it goes. */
const usableFor = (world, flight) => fieldsFor(world, [flight]).filter((a) => canUse(a, flight, world.tables)
  && isOpenTo(world.order.side, a) && isSafe(world, a));

function rankedFor(world, { base, objective }, flight, fields) {
  const { side, sessionMin } = world.order;
  const isOnOurSide = (a) => a.side === side || distance(a, base) < distance(a, objective);
  const mainHomeMin = Math.max(0, ...world.players.flights.map((f) => SESSION[f.category].overMin + awayMin(f, base, objective)));
  // the others wait for whoever comes from far; the players among those have to be home as well, and nobody waits for the AI
  const isInTime = (place) => readyMin(flight, place, objective, sessionMin) + Math.max(mainHomeMin,
    flight.crew === 'players' ? STAYS_AFTER_MIN + awayMin(flight, place, objective) : 0) <= sessionMin;
  // no further than those who go over the objective, whatever the session
  const isEnough = (place) => distance(place, objective) <= FARTHEST_M && isInTime(place);
  const isOpen = (a) => isOnOurSide(a) && !isAttacked(a, objective) && isNearEnough(a, flight, objective);
  return fields.filter(isOpen).map((place) => {
    const metres = distance(place, objective);
    const isTooNear = metres < NEAREST_BASE_M[flight.category];
    // where none is enough, a late hour that somebody gave for one, they are worth what they usually are
    const tier = tierOf(place) + (isTooNear ? TIER.tooNear : 0) + (isEnough(place) ? 0 : TIER.tooFar);
    return { place, tier, score: isTooNear ? -metres : metres };
  }).sort((a, b) => a.tier - b.tier || a.score - b.score);
}

const awayMin = ({ kmh }, from, to) => distance(from, to) * LOOP / 1000 / kmh * 60;

/**
 * Where the others of a team leave from, for an objective at some place, before any of them is settled: each where the ones before it left
 * room, in the order of `settleFlights`. One whose base somebody chose has it.
 * @returns {(base: object, objective: object) => { flight: object, place: object|null, tier: number }[]} place: null when none has a stand
 */
export function teamPlacer(world) {
  const { flights, others } = world.players;
  const guests = [...others.filter((f) => !f.serves), ...others.filter((f) => f.serves)]
    .map((flight) => ({ flight, fields: flight.base ? [] : usableFor(world, flight), free: new Map() }));
  const freeAt = ({ flight, free }, place) => {
    if (!free.has(place.id)) free.set(place.id, placesFor(world, place, flight));
    return free.get(place.id);
  };
  const main = flights.filter((f) => !f.base).reduce((sum, f) => sum + f.count, 0);
  return (base, objective) => {
    const taken = new Map([[base.airfield, main]]), takenAt = (place) => taken.get(place) ?? 0;
    return guests.map((guest) => {
      const { flight, fields } = guest;
      if (flight.base) return { flight, place: flight.base, tier: 0 };
      const found = rankedFor(world, { base, objective }, flight, fields)
        .find(({ place }) => freeAt(guest, place) >= takenAt(place) + flight.count);
      if (!found) return { flight, place: null, tier: TIER.tooFar };
      taken.set(found.place, takenAt(found.place) + flight.count);
      return { flight, ...found };
    });
  };
}

/** So many places without an airfield for each of a team: the next one will do, wherever the others come from. */
const PLACES_FOR_A_TEAM = 400;

/**
 * Has each of the others of a team, for an objective at some place, an airfield that suits it and brings everybody home in time? An hour
 * that somebody gave to one of them is no matter of place, and does not count. It is a wish: after so many places, any will do.
 */
export function teamAtHand(world) {
  const others = world.players.others.map((f) => ({ ...f, opensS: 0 }));
  const placed = teamPlacer({ ...world, players: { ...world.players, others } });
  let refused = 0;
  const refuse = () => {
    refused += 1;
    return false;
  };
  return (base, objective) => refused >= PLACES_FOR_A_TEAM || placed(base, objective).every(({ tier }) => tier < TIER.tooNear)
    || refuse();
}

/** The base nearest to the objective from which this flight would do its mission in the session, or null. */
export function baseInSession(world, flight, objective) {
  const { players, order } = world;
  const alone = { ...players, flights: [{ ...flight, base: null }], category: flight.category, reach: reachOf([flight], order.sessionMin,
    flight.category) };
  const fits = nearestFirst({ ...world, players: alone }, objective, objective).filter(({ tier }) => tier < TIER.tooFar);
  return fits.map(({ place }) => place).find((place) => roomAt(world, place, [flight])) ?? null;
}

/** Are the small roads known somewhere within a flight of here? */
function isCovered(terrain, airfield) {
  const steps = [-COVERED_WITHIN_M, 0, COVERED_WITHIN_M];
  return steps.some((dx) => steps.some((dy) => terrain.roads.coverage({ x: airfield.x + dx, y: airfield.y + dy }) === 'fine'));
}
