/** The players' flights: where they start and the way they go. */

import { distance, headingTo, pathLength } from '../core/geo.js';
import { assignment } from '../core/loadouts.js';
import { CARRIES } from '../core/roles.js';
import { roleOf } from '../core/tasks.js';
import { aircraftFacts } from '../core/budget.js';
import { airfieldsNearest, asBase, neighboursOf, roomAt } from './bases.js';
import { whereAt } from '../core/ship-return.js';
import { fieldById } from './decks.js';
import { PAD_PLACES, groundOf } from './farp.js';
import { GENRES } from './genres.js';
import { angleBetween } from './geometry.js';
import { elsewhere, isKept, withOwnWay } from './kept.js';
import { stopsOf } from './lift.js';
import { deeperThan } from './line.js';
import { rowFrom } from './pads.js';
import { planRoute, safetyOf } from './route.js';
import { SESSION } from '../core/limits.js';
import { comesInMin, paceKmh, startUpMinOf, wayLengthM } from '../core/session.js';

const ON_AIRFIELD_M = 5000;
/** A route read back from the mission may differ from what was written by a rounding. */
const SAME = { metres: 2, kmh: 1, seconds: 2 };

/**
 * The flights of the order, whether they are already in the mission or still to be placed. `serves`: the slot of the one that a flight is
 * the support of; without it, there is nobody to support.
 * @returns {{ flights: object[], refused: object[] }}
 */
export function readFlights(order, mission, tables) {
  const read = order.players.flights.map((asked, i) => {
    const isNew = asked.groupId === undefined;
    const flight = isNew ? newFlight(asked, order.side, mission, tables) : flightInMission(asked, mission, tables);
    if (flight.code) return { role: 'flight', ...flight };
    const { role = null, crew = null } = asked;
    const served = order.players.flights[asked.for];
    const serves = served && { serves: `flight${asked.for + 1}`, servesType: typeOf(served, mission) };
    const { lastRole, ...known } = flight;
    // who carried men in the last draw strikes as the others do when the mission is another one
    const isStill = lastRole && (lastRole !== CARRIES || order.genre === 'transport');
    return { slot: `flight${i + 1}`, ...known, ...(isStill && { lastRole }), ...serves, asked: { role, crew },
      role: roleIn(order, flight, tables) };
  });
  const { flights, refused } = withTheirs(read.filter((f) => !f.code));
  return { flights, refused: [...read.filter((f) => f.code), ...refused] };
}

const typeOf = ({ type, groupId }, mission) => type ?? mission.group(groupId)?.units[0]?.type;

/** Whoever was to serve a flight that is not there goes with it, and that is said. */
export function withTheirs(flights) {
  const isThere = ({ serves }) => !serves || flights.some(({ slot }) => slot === serves);
  return { flights: flights.filter(isThere), refused: flights.filter((f) => !isThere(f)).map(({ type, count, servesType }) => (
    { role: 'flight', code: 'SUPPORT_GONE', params: { type, count, served: servesType } })) };
}

/** What a flight is for in this mission. One that was there does what its author gave it to do. */
function roleIn({ genre, date }, { type, category, group }, tables) {
  const { roles } = GENRES[genre];
  const year = Number(date.slice(0, 4));
  const given = (role) => (group ? roleOf(group.task) : assignment(tables, { category, type, role, year }).role);
  return roles.find((role) => given(role) === role) ?? roles.at(-1);
}

function newFlight({ type, count, airfieldId, padId }, side, mission, tables) {
  if (!(type in tables.threatWeights.aircraft)) return { code: 'NOT_FLYABLE', params: { type } };
  const { category, cruiseKmh } = aircraftFacts(type, tables);
  const flight = { type, count, category, cruiseKmh, kmh: paceKmh({ category, cruiseKmh }), base: null };
  if (padId !== undefined) {
    const pad = category === 'helicopter' && mission.pads.find((one) => one.id === padId && one.side === side);
    return pad ? { ...flight, pad } : { code: 'NOT_FOUND', params: { padId } };
  }
  if (airfieldId === undefined) return flight;
  const airfield = fieldById(mission, airfieldId);
  if (!airfield) return { code: 'NOT_FOUND', params: { airfieldId } };
  if (airfield.side && airfield.side !== side && !airfield.isByLine) return { code: 'ENEMY_BASE', params: { base: airfield.name } };
  if (airfield.isUnseen) return { code: 'BASE_UNSEEN', params: { base: airfield.name } };
  return { ...flight, base: asBase(airfield) };
}

function flightInMission({ groupId, airfieldId, isRetuned, isChosen }, mission, tables) {
  const group = mission.groupBefore(groupId);
  if (!group || !group.units.length) return { code: 'NOT_FOUND', params: { groupId } };
  const deck = mission.decks.find(({ unitId }) => unitId === group.route[0]?.padUnitId);
  const airfield = deck ?? mission.airfields.reduce((best, a) => (!best || distance(a, group) < distance(best, group) ? a : best), null);
  const onField = airfield && distance(airfield, group) <= ON_AIRFIELD_M;
  const { type } = group.units[0];
  const { category } = group;
  const { cruiseKmh } = aircraftFacts(type, tables, category);
  const written = mission.last.routes.find((r) => r.groupId === groupId);
  const at = { x: group.x, y: group.y, airfield: onField ? airfield : null };
  const routable = isRouteOurs(group, written);
  // of a flight that we placed, only the route and the start hold it where it is: its weapons, its name and its paint go with it
  const isMovable = routable && group.meta?.source === 'generated' && isStartOurs(group, written);
  // it may be asked to stay on its airfield: nothing else tells whether it is there by its own choice
  const asked = isMovable && airfieldId !== undefined && fieldById(mission, airfieldId);
  const base = isMovable ? (asked ? asBase(asked) : null) : at;
  const startsS = Math.round(group.route[0]?.etaS ?? 0);
  return {
    group, type, count: group.units.length, category, cruiseKmh, kmh: paceKmh({ category, cruiseKmh }), base, at,
    routable, isMovable, ...(isRetuned && { isRetuned, isChosen }), startsS,
    opensS: group.lateActivation || isHourOurs(group, written, startsS) ? 0 : startsS,
    ...(written && { lastNote: written, ...(written.role && { lastRole: written.role }) }), isStartOurs: isStartOurs(group, written),
  };
}

/** We may draw the route of a flight that has none, or still has the one that the last draw wrote. Any other belongs to its author. */
export function isRouteOurs({ route, meta }, written) {
  if (meta && meta.locked) return false;
  const [start, ...points] = route;
  if (!points.length) return true;
  if (meta && meta.source === 'generated' && !meta.touched) return true;
  return written?.points.length === points.length && points.every((p, i) => isSamePoint(p, written.points[i], start));
}

/** The hour at which it starts is ours as long as it is the one that the draw gave; any other is that of who set it. */
const isHourOurs = ({ meta }, written, startsS) => (written?.start?.startS === undefined ? meta?.source === 'generated' && !meta.touched
  : Math.abs(startsS - written.start.startS) <= SAME.seconds);

/**
 * On the airfield or the deck that the draw gave it, whatever its stands, or beside the same pad. A flight that no draw placed stands where
 * its author put it, be it in a file of his or by hand here.
 */
export const isStartOurs = ({ route: [start], meta }, written) => {
  if (meta?.source !== 'generated') return false;
  if (!meta.touched) return true;
  const { airbaseId, padId } = written?.start ?? {};
  if (padId !== undefined) return start.padUnitId === padId;
  return airbaseId !== undefined ? start.airbaseId === airbaseId : Boolean(written?.start) && distance(start, written.start) < SAME.metres;
};

/** The core puts a landing at the height and in the middle of its airfield: only the airfield says whose it is. */
const isSamePoint = (p, ours, start) => (p.type === 'land' ? (isSameBase(p, ours) || isSameBase(p, homeOf(start))) && !isHourTheirs(p, ours)
  : distance(p, ours) < SAME.metres
  && Math.abs(p.altM - ours.altM) < SAME.metres && comesTheSame(p, ours));
/** A draw brings a flight home: one that somebody moved, and that comes back to its new base, still has the route of the draw. */
const homeOf = ({ airbaseId, padUnitId }) => ({ airbaseId: airbaseId ?? NaN, ...(padUnitId !== null && { padId: padUnitId }) });
const isSameBase = (p, ours) => (ours.padId === undefined ? p.airbaseId === ours.airbaseId : p.padUnitId === ours.padId);
/** An hour is fixed there, and it is not the one that we noted. */
const isHourTheirs = (p, ours) => p.timeLocked && !(Math.abs(p.etaS - ours.etaS) < SAME.seconds);
/** At a speed, or at an hour. */
const comesTheSame = (p, ours) => (ours.etaS === undefined ? Math.abs(p.speedKmh - ours.speedKmh) < SAME.kmh : p.timeLocked)
  && !isHourTheirs(p, ours);

/**
 * Gives each flight a base with room for it beside the others. The ones without any are refused. Those who go over the objective leave from
 * the same place; each of the others from where its sort of aircraft is the nearest.
 * @param {object} world with its ground: beside a pad, each flight takes its place
 * @returns {{ flights: object[], others: object[], refused: object[] }}
 */
export function settleFlights(world, scene) {
  const refused = [];
  const settled = [];
  const newPad = scene.base.pad?.isNew ? scene.base.pad : null;
  if (newPad) world.ground.occupy(groundOf(newPad));
  const settle = (flight, wanted, further) => {
    // the first ones have the pads, the others stand beside them
    if (newPad && wanted?.pad === newPad && flight.count <= PAD_PLACES && !settled.some((f) => f.base.isOnPad)) {
      settled.push({ ...flight, base: { ...wanted, isOnPad: true }, ...(flight.group && { isMoved: true }) });
      return;
    }
    const isThere = wanted && flight.at?.airfield && flight.at.airfield === wanted.airfield;
    if (flight.group && (!flight.isMovable || isThere)) {
      settled.push({ ...flight, base: isThere ? flight.at : wanted });
      return;
    }
    const isGuest = (f) => !f.group || f.isMoved;
    const guestsOf = (place) => [...settled.filter((f) => isGuest(f) && f.base.airfield === place), flight];
    const first = wanted && (wanted.airfield || wanted.pad);
    const isHis = (place) => Boolean(flight.base) && place === first;
    const roomIn = (place) => roomAt(world, place, place.runways ? guestsOf(place) : [flight], isHis(place) ? [] : [flight]);
    const place = [...(first ? [first] : []), ...further].find(roomIn);
    if (!place) {
      refused.push({ role: 'flight', code: 'NO_STAND', params: { type: flight.type, count: flight.count } });
      return;
    }
    // the base that its author chose has no room for it: he reads it at once, and not in the reasons alone
    if (flight.base && place !== first && first?.name && place.name) {
      const { type, count } = flight;
      refused.push({ role: 'flight', code: 'BASE_FULL', params: { type, count, wanted: first.name, base: place.name } });
    }
    const base = roomIn(place);
    if (base.pad) world.ground.occupy({ ...base, radiusM: 0, units: rowFrom(base, flight.count) });
    settled.push({ ...flight, base, ...(flight.group && { isMoved: true }), ...(first && place !== first && { wantedBase: wanted }) });
  };
  const { flights, others } = world.players;
  flights.forEach((flight) => {
    const wanted = flight.base || scene.base;
    settle(flight, wanted, neighboursOf(world, wanted, scene.objective, flight));
  });
  // whoever serves one of them comes after it: without it, there is nobody to serve
  const ownPlace = (flight) => settle(flight, flight.base, airfieldsNearest(world, sceneOf(flight), flight));
  /** Whoever serves a flight that its author sends elsewhere leaves from near there. */
  const sceneOf = ({ serves }) => {
    const served = settled.find(({ slot }) => slot === serves);
    const place = served && isKept(served) ? elsewhere(withOwnWay(world, served, scene.objective, [])) : null;
    return place ? { base: served.base, objective: { ...scene.objective, ...place } } : scene;
  };
  others.filter((flight) => !flight.serves).forEach(ownPlace);
  const serving = others.filter((flight) => flight.serves);
  const { flights: theirs, refused: gone } = withTheirs([...settled, ...serving]);
  const lost = settled.filter((flight) => !theirs.includes(flight));
  serving.filter((flight) => theirs.includes(flight)).forEach(ownPlace);
  const isOther = ({ slot }) => others.some((f) => f.slot === slot);
  const left = settled.filter((flight) => !lost.includes(flight));
  return { flights: left.filter((f) => !isOther(f)), others: left.filter(isOther), refused: [...refused, ...gone] };
}

/**
 * The axis of arrival, chosen before the defences are placed on it: the way that the first flight would take today.
 * @returns {ReturnType<typeof planRoute>}
 */
export function chooseApproach(random, world, { base, objective }, circles) {
  const { category, kmh, reach } = world.players;
  return planRoute(random, needOf(world, objective, circles, { base, category, kmh, longestM: reach.longestM,
    lift: world.players.flights[0]?.lift }));
}

/** How high the ground stands between a site of missiles and helicopters that come from there, in degrees; undefined for any other case. */
function hiddenDeg({ order, terrain }, objective, category, headingDeg) {
  if (order.genre !== 'airDefence' || category !== 'helicopter' || !terrain.horizonDeg) return undefined;
  return Math.max(0, terrain.horizonDeg(objective, headingDeg) ?? 0);
}

/** Nobody fires over his own troops. Helicopters come to a site of missiles from where the ground hides them best. */
const OVER_FRIENDS = { withinDeg: 40, costM: 60000 };
const IN_SIGHT = { hiddenFromDeg: 4, costPerDegM: 6000 };

/** Does an arrival from there fire over our own troops? A coast or a border may leave no other way. */
export const isOverFriends = (objective, headingDeg) => Boolean(objective.friends)
  && angleBetween(headingDeg, headingTo(objective, objective.friends)) < OVER_FRIENDS.withinDeg;

/** @returns {((headingDeg: number) => number)|undefined} what an arrival from there costs, in metres of detour */
function dislikesOf(world, objective, category) {
  if (objective.friends) return (headingDeg) => (isOverFriends(objective, headingDeg) ? OVER_FRIENDS.costM : 0);
  return (headingDeg) => IN_SIGHT.costPerDegM
    * Math.max(0, IN_SIGHT.hiddenFromDeg - (hiddenDeg(world, objective, category, headingDeg) ?? IN_SIGHT.hiddenFromDeg));
}

/** One route per base and speed: flights that leave together go together. */
export function routeFlights(random, world, scene, circles) {
  const known = new Map();
  return scene.flights.map((flight) => {
    const key = `${flight.base.x}|${flight.base.y}|${flight.category}|${flight.kmh}`;
    if (!known.has(key)) {
      const need = needOf(world, scene.objective, circles, flight);
      // nobody waits for those who take men somewhere on an axis of theirs: they come by the side where nothing fires
      known.set(key, planRoute(random(), flight.lift ? need : { ...need, arrivalDeg: scene.approach.arrivalDeg }));
    }
    const route = flight.lift ? byTheMen(known.get(key), flight, scene.objective, circles) : known.get(key);
    return { ...flight, route, hiddenDeg: hiddenDeg(world, scene.objective, flight.category, route.arrivalDeg) };
  });
}

/** The way is counted from the middle of the airfield, as the session counts it. */
export const needOf = (world, objective, circles, flight) => {
  const { base, category, kmh, longestM, lift } = flight, { x, y } = base.airfield || base;
  // who carries goes by where the men wait: his way to the place begins there
  const from = lift && objective.pickup, home = isBackToShip(flight) ? shipAt(flight, objective) : from ? { x, y } : null;
  return { base: from ? { x: from.x, y: from.y } : { x, y }, objective, circles: from ? keptOff(circles) : circles, category, kmh,
    terrain: world.terrain,
    longestM: from ? longestM - distance(base, from) - againM(flight, objective) : longestM,
    ...(home && { home }), ...(isBackToShip(flight) && { isFromShip: true }),
    dislikes: dislikesOf(world, objective, category), ...(category === 'helicopter' && { tooDeepM: deeperThan(world, objective) }) };
};

/** With men aboard, one does not brush past what fires: the circles as such a flight sees them. */
export const keptOff = (circles) => circles.map((circle) => ({ ...circle, reachM: circle.reachM + OFF_THEIR_REACH_M }));
const OFF_THEIR_REACH_M = 600;

/** What a flight that goes several times flies besides the first one, straight there and back. */
const againM = ({ lift: { trips } }, { pickup, x, y }) => (trips - 1) * 2 * AGAIN * distance(pickup, { x, y });
/** On those trips, as on the first one, the way is not a straight line. */
const AGAIN = 1.25;

/**
 * The way of a flight that carries: from its base to its men, and on to where they get off, each at its own mark. `waitS`: how long it
 * stays at a point; the other trips are part of what it stays at the last one, and `againM` is what it flies meanwhile.
 */
function byTheMen(route, flight, objective, circles) {
  const { base, kmh, lift: { trips }, slot } = flight, { x, y } = base.airfield || base;
  const [pickup, drop] = [objective.pickup.zones, objective.marks].map((marks) => marks.find((mark) => mark.slot === slot));
  const secondsFor = (metres) => metres / 1000 / kmh * 3600;
  const there = route.points.findIndex((p) => p.name === 'OBJ');
  const onwardM = pathLength([pickup, ...route.points.slice(1, there), drop]), moreM = (trips - 1) * 2 * onwardM;
  const stops = stopsOf(flight), waits = { ...stops, OBJ: stops.OBJ + (trips - 1) * (stops.PICK + stops.OBJ) + secondsFor(moreM) };
  const place = ({ name, ...p }) => ({ PICK: pickup, OBJ: drop })[name] ?? p;
  const points = [{ name: 'BASE', x, y }, { ...route.points[0], name: 'PICK' }, ...route.points.slice(1)].map((p, i) => {
    const at = place(p), name = /^WP/.test(p.name) ? `WP${i}` : p.name;
    return { name, x: at.x, y: at.y, ...(waits[name] && { waitS: Math.round(waits[name]) }) };
  });
  const key = points.findIndex((p) => p.name === 'OBJ'), lengthM = pathLength(points);
  return { ...route, points, ...safetyOf({ points, key }, circles), lengthM, againM: moreM,
    minutes: (secondsFor(lengthM) + waits.PICK + waits.OBJ) / 60,
    minutesToObjective: (secondsFor(pathLength(points.slice(0, key + 1))) + waits.PICK) / 60 };
}

/** Helicopters come back to their ship where it is by then: a deck goes 20 to 50 km in an hour. */
export const isBackToShip = ({ base, category }) => Boolean(base.airfield?.isDeck) && category === 'helicopter';

/** About where the ship is when they come back from there, before anybody has a route. */
function shipAt(flight, objective) {
  const { base: { airfield: deck }, kmh, category } = flight, startUpMin = startUpMinOf(flight, deck);
  const thereMin = comesInMin({ startUpMin, kmh, category }, deck, objective);
  return whereAt(deck, (2 * thereMin - startUpMin + SESSION[category].overMin) * 60);
}

/** What a flight will really fly: the route that we drew, or its own when we leave it as it is. */
export const flownM = ({ group, routable, route }) => (group && !routable ? wayLengthM(group.route)
  : Math.round(route.lengthM + (route.againM ?? 0)));
