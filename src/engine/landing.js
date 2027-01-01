/** Where men are taken to, where they wait, and who holds the place: a mission of transport, from one piece of open ground to another. */

import { centre, distance, headingTo, offset } from '../core/geo.js';
import { FAR_FROM_ASKED_M } from '../core/limits.js';
import { isNearRail } from '../core/rails.js';
import { circleOf, covers } from '../core/threats.js';
import { roundDeg, roundM, travel } from './geometry.js';
import { NOBODY } from './ground.js';
import { DEFENCES, FAMILY_OF } from './kinds.js';
import { MOST_GROUPS, STOP_S, inTrips } from './lift.js';
import { JUST_AHEAD_M, isBetween } from './line.js';
import { findSite } from './place.js';
import { between } from './random.js';
import { drawPoint, drawWithin, hasSide, isKnown, isPossible } from './search.js';
import { typesForSquad } from './squads.js';
import { findTemplate, inUse, resolverFor } from './templates.js';

/** Each aircraft has so much open ground around it, and stands so far from the next one; the ground is nearly flat. */
export const OPEN_GROUND_M = 60;
const ROOM = { clearM: OPEN_GROUND_M, apartM: 60, slopeDeg: 7 };
/** The side of a cell of the ground on most maps: none lies between two looks. */
const CELL_M = 100;
const LOOK = { ringsM: [30, 60], deg: Array.from({ length: 8 }, (_, i) => i * 45) };
/** Two flights do not land on the same mark: the circles around them do not touch. */
const MARKS_APART_M = 330;
/** Around the middle, where the mark of each flight is looked for. */
const MARKS = [0, ...[200, 340, 500, 700, 900].flatMap((metres) => LOOK.deg.map((deg) => ({ metres, deg })))];
/** What the sentence calls « there »: a circle of this radius around a mark. */
export const MARK_RADIUS_M = 150;
/** Where one lands for men who were there already: so far from the middle of them, and no further than this from any of them. */
const BESIDE_MEN = { around: [80, 110, 140, 170, 200].flatMap((metres) => (
  Array.from({ length: 12 }, (_, i) => ({ metres, deg: (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 30 })))), mostM: 240 };
/** Men wait this far from the aircraft that come for them, in squads side by side: two rows, so far from one another. */
const MEN = { behindM: 80, leastM: 50, squadsM: 28, stepM: 8, turns: [180, 90, -90, 135, -135, 0] };

const TRIES = { points: 6000, sites: 260, drops: 9, pickups: 260 };
const NEAREST_DROP_M = 12000;
/** Further than this, a helicopter flies for half an hour and sees nothing. */
const FARTHEST_DROP_M = 65000;
/** For each trip more, so much less far. */
const SHORTER = 0.7;
/** From where the players leave to where the men wait; in an easy mission, beside the airfield itself. */
const PICKUP_M = { usual: [5000, 15000], beside: [700, 2800], fromShip: [5000, 60000] };
const PICKUP_SPREAD_DEG = [60, 130];
const BESIDE_AIRFIELD_M = 4500;
/** Between the men and where they go, there is a flight. */
const ONWARD = { leastM: 8000, share: 0.35 };
/** How far behind a front line men are taken, and where they wait. */
const DROP_DEPTH_M = [-JUST_AHEAD_M, 9000];
const PICKUP_DEPTH_M = 2500;
const AT_LINE_M = 7000;
/** Nobody of the enemy who is there already reaches the place, and so much more. */
const QUIET_M = 1500;
const NO_TROOPS_M = 4000;
const TOWN_M = 700;
/** Of the troops who hold the place: how far from it, and around which side. */
const HOLDS = { minM: 260, maxM: 1100, spreadDeg: 150, offMarksM: 110 };
/** Troops who hold a place near a front line, all of them on our side of it. */
const AT_HOME_M = 250;
/** Beyond the place, as far as the base is on this side of it and a little more: that is where the enemy comes from. */
const FOE_FURTHER_M = 16000;
/** A way in, or a way home, is this much longer than the straight line. */
const DETOUR = 1.12;
/** Troops that somebody asked to reinforce: the men get off so far from them at most. */
const BESIDE_THEM_M = 1600;
const SAME_PLACE_M = 1500;

const marksOf = ({ count }, spot, axisDeg) => Array.from({ length: count }, (_, i) => (
  offset(spot, axisDeg, 0, (i - (count - 1) / 2) * ROOM.apartM)));

/** Can a helicopter come down here: open and nearly flat, no road, no railway, no house, no wood and nobody around? */
function isOpenAround({ terrain, ground }, place) {
  const isFree = (p) => terrain.ground(p) === 'free';
  return isFree(place) && terrain.slopeDeg(place) <= ROOM.slopeDeg
    && LOOK.ringsM.every((metres) => LOOK.deg.every((deg) => isFree(travel(place, deg, metres))))
    // a ground with finer cells has trees between two looks: all of them are read
    && !(terrain.groundCellM < CELL_M && terrain.freeShare(place, ROOM.clearM + terrain.groundCellM * 0.75) < 1)
    && ground.isClear(place, ROOM.clearM) && !isNearRail(terrain, place, ROOM.clearM)
    && !terrain.roads.nearest(place, ROOM.clearM);
}

/** Do all the aircraft of a flight have their place side by side around a mark? */
const hasRoomFor = (world, flight, spot, axisDeg) => world.terrain.slopeDeg(spot) <= ROOM.slopeDeg
  && marksOf(flight, spot, axisDeg).every((place) => isOpenAround(world, place));

/** A flight that keeps its way lands where it did; further than this from the place of this draw, it has its own. */
const ITS_OWN_M = 3000;
const isNamedBy = ({ mission }, flight, middle) => {
  const to = mission.liftOf(flight)?.to;
  return to && distance(to, middle) < ITS_OWN_M ? { x: to.x, y: to.y } : null;
};

/**
 * A mark for each flight, the first one in the middle, the others beside it. `heldAt`: where one lands that keeps its way, or null.
 * @returns {{ slot: string, x: number, y: number, isHeld?: boolean }[]|null}
 */
function marksAround(world, flights, middle, axisDeg, { isGood = () => true, around = MARKS, heldAt = () => null } = {}) {
  const taken = flights.flatMap((flight) => (heldAt(flight) ? [{ slot: flight.slot, ...heldAt(flight), isHeld: true }] : []));
  for (const flight of flights.filter(({ slot }) => !taken.some((mark) => mark.slot === slot))) {
    const wanted = around.map((at) => (at ? travel(middle, axisDeg + at.deg, at.metres) : middle))
      .map(({ x, y }) => ({ x: roundM(x), y: roundM(y) }));
    const spot = wanted.find((p) => taken.every((other) => distance(other, p) >= MARKS_APART_M) && isGood(p)
      && hasRoomFor(world, flight, p, axisDeg));
    if (!spot) return null;
    taken.push({ slot: flight.slot, ...spot });
  }
  return flights.map(({ slot }) => taken.find((mark) => mark.slot === slot));
}

/** Does nobody of the enemy who is there reach this place, nor stand near it? */
const isQuiet = ({ mission, enemy }, p) => !mission.threats.some((t) => covers(circleOf(t), p, QUIET_M))
  && !mission.groups.some((g) => g.side === enemy && g.category === 'vehicle' && !g.dead && distance(g, p) < NO_TROOPS_M);

/** Is it ours, or just in front? Around a base across the line, that somebody gave to the players, what is no further ahead than it is. */
function isOurEnd(world, p, base) {
  const { line, enemy, order: { side, objective: { near, behindM } }, mission } = world;
  if (line) {
    if (behindM) return isBetween(behindM, line.depthM(p, enemy));
    return line.depthM(p, side) >= Math.min(DROP_DEPTH_M[0], line.depthM(near ?? base, side));
  }
  if (near || !hasSide(mission, enemy) || !hasSide(mission, side)) return true;
  const nearestM = (of) => Math.min(...mission.airfields.filter((a) => a.side === of).map((a) => distance(a, p)));
  return nearestM(side) <= nearestM(enemy) + JUST_AHEAD_M;
}

/** Near what was asked; else just behind the line, as long as some of it is within reach; else anywhere that the players reach. */
function drawDrop(random, progress, world, base) {
  const { line, order, players: { reach, flights } } = world;
  if (order.objective.near) return drawPoint(random, progress, world, base);
  // whoever has to go several times goes less far, as long as there is such a place
  const trips = progress < 0.7 ? Math.max(...flights.map(({ lift }) => lift.trips)) : 1;
  const mostM = Math.min(FARTHEST_DROP_M, reach.maxM) / (1 + (trips - 1) * SHORTER), leastM = Math.min(reach.minM * 0.7, mostM / 2);
  // just behind the line, even when that is further: nobody of the enemy is anywhere else
  const near = line && progress < 0.6 ? line.fightsFrom(base).filter(({ awayM }) => awayM <= reach.maxM && awayM >= leastM) : [];
  const close = near.filter(({ awayM }) => awayM <= mostM), places = close.length ? close : near;
  if (places.length) return travel(places[Math.floor(random() * places.length)], random() * 360, random() * AT_LINE_M);
  return drawWithin(random, world.terrain, base, [leastM, world.isTooFar ? mostM * 2 : mostM]);
}

/** Where the enemy comes from, seen from the drop-off: across the line, or away from the base. */
function outwards({ line, order: { side } }, drop, base) {
  if (!line) return headingTo(base, drop);
  const nearest = line.nearestTo(drop);
  return distance(nearest, drop) < 1 ? headingTo(base, drop)
    : line.depthM(drop, side) >= 0 ? headingTo(drop, nearest) : headingTo(nearest, drop);
}

/**
 * The most trips that the session leaves each flight between these places, one at least; 0 when it does not leave even one, unless what
 * was asked is out of reach from everywhere: they go once, and the draw says that the session is short.
 */
function tripsIn({ isTooFar, players: { flights, kmh } }, base, pickup, drop) {
  const [there, onward, home] = [distance(base, pickup), DETOUR * distance(pickup, drop), DETOUR * distance(drop, base)];
  const againM = 2 * onward + 2 * STOP_S * (kmh / 3.6);
  return Math.min(...flights.map(({ longestM }) => (longestM < there + onward + home ? Number(Boolean(isTooFar))
    : 1 + Math.floor((longestM - there - onward - home) / againM))));
}

/** The men of a flight, squad beside squad, off the places of its aircraft; null where the ground does not hold them. */
function menBeside(world, flight, mark, axisDeg, type) {
  const { lift: { men, groups } } = flight, places = marksOf(flight, mark, axisDeg);
  for (const turn of MEN.turns) {
    const towards = axisDeg + turn, facing = roundDeg(towards + 180);
    const squads = Array.from({ length: groups }, (_, g) => {
      const middle = offset(mark, towards, MEN.behindM + (flight.count - 1) * (Math.abs(turn) === 90 ? ROOM.apartM / 2 : 0),
        (g - (groups - 1) / 2) * MEN.squadsM);
      return Array.from({ length: men }, (_, i) => {
        const { x, y } = offset(middle, towards, Math.floor(i / 2) * MEN.stepM, (i % 2 - 0.5) * MEN.stepM);
        return { type, category: 'vehicle', part: 'guard', x: roundM(x), y: roundM(y), headingDeg: facing };
      });
    });
    const isOff = (unit) => places.every((place) => distance(unit, place) >= MEN.leastM);
    if (squads.every((units) => units.every(isOff) && world.ground.holds(units))) return squads.map((units) => ({ units }));
  }
  return null;
}

/** Takes so many squads out of a list: the first one, and those that stand closest to it. */
function takeClosest(left, count) {
  const [first] = left, from = centre(first.units);
  const taken = left.toSorted((a, b) => distance(centre(a.units), from) - distance(centre(b.units), from)).slice(0, count);
  taken.forEach((one) => left.splice(left.indexOf(one), 1));
  return taken;
}

/**
 * The men who were there stay: each flight takes those of them who stand together, and lands beside them. Once there is nobody left, other
 * squads wait a little further for the flights that come after.
 */
function keptPickup(world, drop) {
  const { mission: { keptMen }, players: { flights } } = world, left = [...keptMen], zones = [];
  const middle = centre(keptMen.flatMap((g) => g.units));
  // those who keep their way have their men, where they come for them; the others take whom they leave
  const held = flights.map((flight) => world.mission.liftOf(flight));
  const isTaken = ({ id }) => held.some((lift) => lift?.troops.includes(id));
  for (const [i, lift] of held.entries()) {
    if (lift) zones.push({ slot: flights[i].slot, x: roundM(lift.from.x), y: roundM(lift.from.y),
      squads: keptMen.filter(({ id }) => lift.troops.includes(id)).map(({ id, units }) => ({ groupId: id, units })) });
  }
  for (const one of keptMen.filter(isTaken)) left.splice(left.indexOf(one), 1);
  const others = flights.filter((_, i) => !held[i]);
  for (const [i, flight] of others.entries()) {
    const kept = left.length ? takeClosest(left, i === others.length - 1 ? MOST_GROUPS : flight.lift.groups) : null;
    const at = kept ? centre(kept.flatMap((g) => g.units)) : middle, axisDeg = headingTo(at, drop);
    const isApart = (p) => zones.every((other) => distance(other, p) >= MARKS_APART_M);
    // their own places count as taken: an aircraft comes down beside them
    const isBeside = (p) => kept.every(({ units }) => units.every((u) => distance(u, p) <= BESIDE_MEN.mostM));
    const isGood = (p) => isApart(p) && (kept ? isBeside(p) : world.ground.apart(p, MARK_RADIUS_M));
    const [mark] = marksAround(world, [flight], at, axisDeg, { isGood, around: kept ? BESIDE_MEN.around : MARKS }) ?? [];
    const squads = mark && (kept?.map(({ id, units }) => ({ groupId: id, units }))
      ?? menBeside(world, flight, mark, axisDeg, typesForSquad(world)));
    if (!squads) return null;
    zones.push({ ...mark, squads });
  }
  return { ...middle, isKept: true, zones, trips: Infinity };
}

/** Is this place beside an airfield that is not the one where the players are? These men would take it, or be in the way there. */
const isBesideAnother = ({ mission, ground, order: { side } }, p, own) => (own
  ? mission.airfields.some((a) => a.id !== own.id && distance(a, p) < BESIDE_AIRFIELD_M)
  : ground.tooCloseToBase(p, side, { marginM: MARK_RADIUS_M }));

/** Where the men wait: on our side, between the base and the drop-off, or beside the airfield in an easy mission. */
function searchPickup(world, base, drop) {
  const { mission, order, line, terrain, ground, players: { flights } } = world;
  if (mission.keptMen.length) return keptPickup(world, drop);
  const random = world.randomOf('pickup'), type = typesForSquad(world);
  const isBeside = order.difficulty === 'easy' && !base.airfield?.isDeck, straight = distance(base, drop), axis = headingTo(base, drop);
  const ranges = base.airfield?.isDeck ? [PICKUP_M.fromShip] : isBeside ? [PICKUP_M.beside, PICKUP_M.usual] : [PICKUP_M.usual];
  for (const range of ranges) {
    const nearOwn = range === PICKUP_M.beside;
    for (let i = 0; i < TRIES.pickups; i++) {
      const spread = nearOwn ? 180 : PICKUP_SPREAD_DEG[i < TRIES.pickups / 2 ? 0 : 1];
      const headingDeg = axis + between(random, -spread, spread), furthest = Math.min(range[1], Math.max(range[0], straight * 0.6));
      const p = travel(base, headingDeg, between(random, range[0], furthest));
      if (terrain.ground(p) !== 'free' || distance(p, drop) < Math.max(ONWARD.leastM, ONWARD.share * straight)) continue;
      const isInFront = line ? line.depthM(p, order.side) < Math.min(PICKUP_DEPTH_M, line.depthM(base, order.side))
        : distance(p, base) > distance(p, drop);
      if (isInFront) continue;
      const trips = tripsIn(world, base, p, drop);
      if (!trips || !isQuiet(world, p) || isBesideAnother(world, p, nearOwn ? base.airfield : null)) continue;
      const axisDeg = headingTo(p, drop), isGood = (q) => ground.apart(q, MARK_RADIUS_M);
      const marks = marksAround(world, flights, p, axisDeg, { isGood });
      // the first mark may be a little beside the place that was drawn
      if (!marks || distance(base, marks[0]) < range[0] * 0.9 || distance(base, marks[0]) > range[1]) continue;
      const going = flights.map((f) => inTrips(f, trips));
      const zones = marks.map((mark, k) => ({ ...mark, squads: menBeside(world, going[k], mark, axisDeg, type) }));
      if (zones.every(({ squads }) => squads)) return { x: marks[0].x, y: marks[0].y, zones, trips, isBeside: nearOwn };
    }
  }
  return null;
}

/** A company of ours that holds the place, on the side of the enemy, off the marks where one lands. */
function searchHolder(random, world, drop, marks, outDeg) {
  const { means, order, tables, line } = world;
  const id = DEFENCES[FAMILY_OF[order.side]].line.find((one) => inUse(findTemplate(one, tables), means.year));
  if (!id) return null;
  const owner = { year: means.year, side: order.side, country: world.mission.countryOf(order.side) };
  const template = resolverFor(owner, tables)(id, 'easy');
  // at home, unless the men themselves are taken just in front
  const leastM = line ? Math.min(AT_HOME_M, line.depthM(drop, order.side)) : 0;
  const isHome = (p) => !line || line.depthM(p, order.side) >= leastM;
  const isOffBases = (p) => !world.ground.tooCloseToBase(p, NOBODY, { marginM: template.radiusM });
  const isOffMarks = (p) => marks.every((mark) => distance(p, mark) >= template.radiusM + HOLDS.offMarksM);
  const accept = (p) => isHome(p) && isOffBases(p) && isOffMarks(p) && isQuiet(world, p);
  const area = { centre: drop, minM: HOLDS.minM, maxM: HOLDS.maxM, headingDeg: outDeg, spreadDeg: HOLDS.spreadDeg };
  const site = findSite(random, world, template, area, { side: order.side, face: travel(drop, outDeg, 5000), nearOwn: true, accept });
  return site && { ...site, template };
}

/** All of it around a place where one could land: the marks, the men, and who holds it. @param {object} [given] troops that are there */
function complete(random, world, base, middle, given = null) {
  const { players: { flights } } = world, towards = headingTo(base, middle);
  const heldAt = (flight) => isNamedBy(world, flight, middle);
  const marks = marksAround(world, flights, middle, towards, { isGood: (p) => isQuiet(world, p), heldAt });
  const pickup = marks && searchPickup(world, base, marks[0]);
  // from where the men come, the aircraft stand side by side another way round
  if (!pickup || !marks.every((mark, i) => mark.isHeld || hasRoomFor(world, flights[i], mark, headingTo(pickup, mark)))) return null;
  const outDeg = outwards(world, middle, base);
  const holder = given ? null : searchHolder(random, world, marks[0], marks, outDeg);
  if (!given && !holder) return null;
  const [{ x, y }] = marks, radiusM = Math.max(...marks.map((m) => distance(m, marks[0]))) + MARK_RADIUS_M;
  const own = ({ units, radiusM: metres, ...at }) => ({ x: at.x, y: at.y, radiusM: metres, units, points: 0 });
  return {
    x, y, radiusM, units: [], outDeg, foe: travel({ x, y }, outDeg, distance(base, middle) + FOE_FURTHER_M),
    marks, pickup, holder,
    stands: [...(holder ? [own(holder)] : []),
      ...pickup.zones.map((zone) => own({ ...zone, radiusM: MARK_RADIUS_M, units: zone.squads.flatMap(({ units }) => units) }))],
  };
}

/** The search of the genre: a drop-off, with all that goes with it. */
export function searchLanding(world, random, kind, base) {
  const { terrain, ground, order: { objective: { near } } } = world;
  // men on the ground take the airfield that they are beside: only where somebody asked for that
  const isBesideField = (p) => ground.tooCloseToBase(p, NOBODY, { marginM: 2 * MARK_RADIUS_M });
  const isAnywhere = Boolean(near) && isBesideField(near);
  const found = [];
  let tried = 0;
  for (let i = 0; i < TRIES.points && tried < TRIES.sites && found.length < TRIES.drops; i++) {
    const p = drawDrop(random, Math.max(i / TRIES.points, tried / TRIES.sites), world, base);
    if (terrain.ground(p) !== 'free' || distance(p, base) < NEAREST_DROP_M || !isPossible(world, p, base)) continue;
    if (!isKnown(world, p) || !isOurEnd(world, p, base) || !tripsIn(world, base, base, p)) continue;
    tried++;
    if (!isQuiet(world, p) || (!isAnywhere && isBesideField(p))) continue;
    if (LOOK.deg.some((deg) => terrain.ground(travel(p, deg, TOWN_M)) === 'town')) continue;
    if (!marksAround(world, world.players.flights, p, headingTo(base, p))) continue;
    found.push({ p, score: near ? distance(p, near) / FAR_FROM_ASKED_M : random() });
  }
  for (const { p } of found.toSorted((a, b) => a.score - b.score)) {
    const site = complete(random, world, base, p);
    if (site) return site;
  }
  return { code: 'NO_PLACE' };
}

/** Men for troops of ours that are there: those that somebody chose, or those of the last draw that somebody holds. */
export function landingBeside(world, random, objective, base) {
  const { group, given } = objective, { last } = world.mission, { isKept } = world.order.objective;
  const before = isKept && last.drop && distance(last.drop, group) < SAME_PLACE_M ? [last.drop] : [];
  const around = [300, 500, 800, 1200, BESIDE_THEM_M]
    .flatMap((metres) => LOOK.deg.map((deg) => travel(group, headingTo(group, base) + deg, metres)));
  const isOff = (p) => group.units.every((u) => distance(u, p) >= HOLDS.offMarksM);
  for (const p of [...before, ...around]) {
    const heldAt = (flight) => isNamedBy(world, flight, p);
    if (!isOff(p) || !marksAround(world, world.players.flights, p, headingTo(base, p), { isGood: isOff, heldAt })) continue;
    const site = complete(random, world, base, p, group);
    if (site) return { ...site, given, group };
  }
  return { code: 'NO_PLACE' };
}

/** The flights with the trips that the places leave them. */
export const settledIn = (flights, { pickup }) => flights.map((f) => {
  const zone = pickup.zones.find(({ slot }) => slot === f.slot);
  if (!zone || !f.lift) return f;
  const going = inTrips(f, pickup.trips), groups = zone.squads.length;
  return { ...going, lift: { ...going.lift, groups, trips: Math.max(1, Math.ceil(groups / going.lift.come)) } };
});

