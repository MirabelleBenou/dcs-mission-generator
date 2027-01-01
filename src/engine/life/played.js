/**
 * The mission that the life of the sky goes around: who plays and when, where the enemy is known to be, and what a trigger watches. It is
 * read here once, and never changed.
 */
import { get, list } from '../../core/lua.js';
import { distance, lengthInCircle } from '../../core/geo.js';
import { isAircraft } from '../../core/kinds.js';
import { endsAt } from '../../core/landing-stands.js';
import { LONG_WAY_FROM_ENEMY_M } from '../../core/limits.js';
import { hotStartMinOf, startUpMinOf, timesOf } from '../../core/session.js';
import { leftFrom } from '../../core/starts.js';
import { rulesOf } from '../../core/triggers/lists.js';
import { airbaseSides, groups, zones } from '../../core/views.js';
import { distanceToPath, samplesOf } from '../geometry.js';

export const OTHER_SIDE = { blue: 'red', red: 'blue' };
/** How long one plays when neither a draw nor a route says it. */
const USUAL_SESSION_S = 90 * 60;
const LONGEST_SESSION_S = 4 * 3600;
/** Nothing moves on the base of the players so long before the first of them leaves. */
export const BEFORE_PLAYERS_S = 10 * 60;
/** Nor so near in time to any of theirs that leaves or comes back, where there is more than one runway. */
const BESIDE_PLAYERS_S = 4 * 60;
/** After the last of them is down, he still has to leave the runway. */
const AFTER_PLAYERS_S = 5 * 60;
/** Two that use one airfield, whoever they are: what is reckoned is not what DCS does, to a minute and a half or so. */
export const APART_S = 210;
/** Around an airfield that both use, the hours keep them apart; further, the ground or the height does. */
export const TERMINAL_M = 12000;
export const BESIDE_M = 5000, ABOVE_M = 1500;
/** A shorter runway is a strip beside the real one. */
const REAL_RUNWAY_M = 900;
/** From one place where somebody is to the next, when there are many of them: more would say the same. */
const GRAIN_M = 1000;
const ZONE_MARGIN_M = 1000;

/** What the conditions that look at a whole side ask, and the kinds of units that they look at. */
const WATCHES = { near: ['c_part_of_coalition_in_zone', 'c_all_of_coalition_out_zone'],
  anywhere: ['c_all_of_coalition_in_zone', 'c_part_of_coalition_out_zone'] };
const LOOKS_AT = { ALL: ['plane', 'helicopter', 'vehicle', 'static'], AIRPLANE: ['plane'], HELICOPTER: ['helicopter'],
  GROUND: ['vehicle', 'static'] };

/**
 * @typedef {{ airbaseId: number|null, atS: number, way: 'leaves'|'lands', players: boolean }} Move  a flight of the mission that leaves an
 *   airfield, or comes down on it
 * @typedef {object} Played
 * @property {number} endS when the session ends, from the start of the mission
 * @property {Move[]} moves
 * @property {{ x: number, y: number, altM: number }[][]} ways those of the players, with the height above the sea of each point
 * @property {(route: { x: number, y: number }[]) => boolean} isFarFromEnemy
 * @property {(side: string, category: string, route: { x: number, y: number }[], radiusM?: number) => boolean} isWatched
 */

/** @returns {Played} */
export function playedIn({ state, terrain }, side) {
  const all = groups(state), flights = all.filter(({ category }) => isAircraft(category)), ctx = { state, terrain };
  const timed = flights.map((flight) => ({ flight, ...hoursOf(ctx, flight) })), seats = timed.filter(({ flight }) => flight.players > 0);
  const { order } = state.meta.generator ?? {}, drawnS = (order?.sessionMin ?? 0) * 60;
  const backS = Math.max(0, ...seats.map(({ landsS, leavesS }) => landsS ?? leavesS));
  const endS = Math.min(LONGEST_SESSION_S, Math.max(drawnS || USUAL_SESSION_S, backS));
  return {
    endS, ...{ isFarFromEnemy: farFrom(all, side), isWatched: watchedIn(state) },
    moves: timed.flatMap(({ flight, leavesS, landsS }) => movesOf(flight, { leavesS, landsS, endS })),
    ways: seats.map(({ flight }) => wayOf(terrain, flight)),
  };
}

/** When a flight is off the ground, and when it is down again: null when its route does not say. */
function hoursOf(ctx, { route, category, units }) {
  const [start] = route, { flownMin, groundMin, airMin } = route.length > 1 ? timesOf(route) : { flownMin: 0, groundMin: 0, airMin: 0 };
  const isUp = start.type === 'turningPoint', who = { category, type: units[0].type, count: units.length };
  const readyMin = isUp ? 0 : hotStartMinOf(who, start.type) ?? startUpMinOf(who, leftFrom(ctx, start));
  const leavesS = start.etaS + 60 * Math.max(readyMin, groundMin), ends = endsAt({ category, route });
  return { leavesS, landsS: ends === null && route.at(-1).padUnitId === null ? null : leavesS + 60 * (flownMin + airMin) };
}

function movesOf(flight, { leavesS, landsS, endS }) {
  const [start] = flight.route, players = flight.players > 0, home = endsAt(flight), moves = [];
  if (start.type !== 'turningPoint' && start.airbaseId !== null) {
    moves.push({ airbaseId: start.airbaseId, atS: leavesS, way: 'leaves', players });
    // one whose route does not say it comes back to where it left, and nobody knows when
    if (players && home === null) moves.push({ airbaseId: start.airbaseId, atS: endS, way: 'lands', players });
  }
  if (home !== null) moves.push({ airbaseId: home, atS: landsS ?? endS, way: 'lands', players });
  return moves;
}

const wayOf = (terrain, { route }) => route.map(({ x, y, altM, altRef }) => ({ x, y,
  altM: altRef === 'AGL' ? altM + (terrain?.altitudeM?.({ x, y }) ?? 0) : altM }));

/** Is a way further than the limit from everybody of the other side, where he stands and where he goes? */
function farFrom(all, side) {
  const ways = all.filter((group) => group.side === OTHER_SIDE[side] && !group.dead && group.category !== 'static')
    .map(({ x, y, route }) => [{ x, y }, ...route.slice(1).map((point) => ({ x: point.x, y: point.y }))]);
  const places = new Map(), moving = ways.filter((way) => way.length > 1);
  for (const [{ x, y }] of ways) places.set(`${Math.round(x / GRAIN_M)} ${Math.round(y / GRAIN_M)}`, { x, y });
  const standing = [...places.values()], marginM = LONG_WAY_FROM_ENEMY_M + GRAIN_M;
  return (route) => standing.every((p) => (route.length > 1 ? distanceToPath(p, route) : distance(p, route[0])) > marginM)
    && moving.every((way) => samplesOf(route.length > 1 ? route : [route[0], route[0]], GRAIN_M * 2)
      .every((p) => distanceToPath(p, way) > marginM));
}

/** Would somebody there, or who goes that way, answer a condition of the mission that looks at his whole side? */
function watchedIn(state) {
  const places = new Map(zones(state).map((zone) => [zone.id, zone]));
  const asked = rulesOf(state).flatMap((rule) => list(get(rule, 'rules'))).map((one) => ({ what: get(one, 'predicate'),
    side: get(one, 'coalitionlist'), zone: places.get(Number(get(one, 'zone'))), types: LOOKS_AT[get(one, 'unitType') ?? 'ALL'] }));
  const radiusOf = ({ corners, radiusM, ...middle }) => (corners ? Math.max(...corners.map((one) => distance(one, middle))) : radiusM);
  return (side, category, route, radiusM = 0) => asked.some((one) => {
    if (one.side !== side || (one.types && !one.types.includes(category))) return false;
    if (WATCHES.anywhere.includes(one.what)) return true;
    if (!WATCHES.near.includes(one.what) || !one.zone) return false;
    const { linkedTo } = one.zone, reachM = radiusOf(one.zone) + radiusM + ZONE_MARGIN_M;
    // one that goes with a unit may be anywhere on the way of that unit
    const ways = linkedTo === null ? [one.zone] : wayOfUnit(state, linkedTo) ?? [one.zone];
    return ways.some((centre) => (route.length > 1 ? distanceToPath(centre, route) : distance(centre, route[0])) < reachM);
  });
}

function wayOfUnit(state, unitId) {
  const group = groups(state).find(({ units }) => units.some(({ id }) => id === unitId));
  const way = group && [{ x: group.x, y: group.y }, ...group.route.slice(1)];
  return way && (way.length > 1 ? samplesOf(way, 2 * GRAIN_M) : way);
}

/** The runways that count as so many: two strips of one name side by side are two. */
const realRunways = ({ runways }) => runways.filter(({ lengthM }) => lengthM >= REAL_RUNWAY_M).length;

/**
 * May somebody who is there for the eye alone leave an airfield, or come down on it, at that hour? Never in the minutes before the first of
 * the players leaves; where there is one runway, not before the last of them is back; elsewhere, not beside one of theirs.
 * @param {object} field @param {Move[]} moves those of the mission @param {boolean} isOpen players may come there at any time
 */
export function isQuietAt(field, moves, isOpen) {
  const here = moves.filter(({ airbaseId }) => airbaseId === field.id), theirs = here.filter(({ players }) => players);
  const firstS = Math.min(Infinity, ...theirs.filter(({ way }) => way === 'leaves').map(({ atS }) => atS));
  const lastS = Math.max(-Infinity, ...theirs.map(({ atS }) => atS)), hasOne = realRunways(field) < 2;
  return (atS) => {
    if (here.some((move) => Math.abs(move.atS - atS) < (move.players ? BESIDE_PLAYERS_S : APART_S))) return false;
    if (isOpen && hasOne) return false;
    // a player who is back was away: one who only comes down there has no first hour
    const fromS = Math.min(firstS, ...(hasOne && theirs.length ? [Math.min(...theirs.map((move) => move.atS))] : [])) - BEFORE_PLAYERS_S;
    return atS < fromS || atS > (hasOne ? lastS + AFTER_PLAYERS_S : firstS);
  };
}

/**
 * Does a way keep away from those of the players: beside them, or well above? Around the airfields that it uses, the hours do it.
 * @param {{ x: number, y: number, altM: number }[]} route  `altM`: the least that it has on the leg that leads there
 * @param {{ x: number, y: number }[]} bases
 */
export function isClearOf(ways, route, bases) {
  const isInTerminal = (p) => bases.some((base) => distance(p, base) < TERMINAL_M);
  const legs = route.slice(1).map((to, i) => ({ from: route[i], to, altM: to.leastM }));
  return legs.every(({ from, to, altM }) => ways.every((way) => {
    const points = samplesOf([from, to], GRAIN_M).filter((p) => !isInTerminal(p));
    const highestM = Math.max(...way.map((point) => point.altM)) + ABOVE_M;
    return altM >= highestM || points.every((p) => (way.length > 1 ? distanceToPath(p, way) : distance(p, way[0])) > BESIDE_M);
  }));
}

/** Which airfields are of a side as the mission starts: nobody changes that for the eye alone. */
export const fieldsOf = ({ state, terrain }, side) => {
  const sides = airbaseSides(state);
  return (terrain?.airfields ?? []).filter(({ id, stands }) => sides[id] === side && stands.length);
};

/** Is a place within so much of the circle of anybody? @param {{ x: number, y: number, reachM: number }[]} circles */
export const isCrossed = (circles, route) => route.slice(1).some((to, i) => circles.some((circle) => (
  lengthInCircle(route[i], to, circle, circle.reachM) > 0)));
