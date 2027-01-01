/** What the players should know of a draw, and should know before they fly it. */

import { aircraftFacts } from '../core/budget.js';
import { distance } from '../core/geo.js';
import { BRUSH_M, FAR_FROM_ASKED_M } from '../core/limits.js';
import { circleOf, covers, isLongArm } from '../core/threats.js';
import { isOverFriends } from './flights.js';
import { FORCE_SIZES, fightersIn } from './force_size.js';
import { acrossLine } from './line.js';
import { isInPeriod } from './order.js';
import { firstOver } from './story.js';
import { crushedBy, timesAsStrong } from './strength.js';
import { ARMED_CLEARANCE_M, armedPlaces, placesNear } from './troops.js';

/** Below, a helicopter has nothing that reaches a site without flying over it: see `weight` in threat_weights.json. */
const ATTACK_HELICOPTER = 2;
/** At its usual pace, a column is then further than one looks around a waypoint. */
const COLUMN_PASSED_MIN = 4;
/** So long after the first shot, the weaker force is gone. */
const GONE_MIN = 2;

/** How close the road of a column comes to the troops of a side, in metres; infinite when it stays well clear. */
const nearestToRoad = (mission, side, road, tables) => Math.min(Infinity,
  ...placesNear(road, armedPlaces(mission, side, tables), ARMED_CLEARANCE_M).map(({ metres }) => metres));

/**
 * The sizes that were asked for two forces, and what came of them: there may have been no room for one, or not the points; one that was
 * already there keeps its own. Nobody refuses a force that the other crushes: it is said, before anybody flies for nothing.
 */
function ofTheForces({ order: { forces = {} }, tables }, { objective, isTooDear }, contact) {
  const friends = objective.friends ?? {}, [theirs, ours] = [objective, friends].map((one) => (one.group ?? one).units ?? []);
  const isOther = (size, n) => Boolean(size) && !(FORCE_SIZES[size][0] <= n && n <= FORCE_SIZES[size][1]);
  const other = (who, units, isThere) => {
    const n = fightersIn(units, tables);
    const params = { what: `${who}${isThere ? 'There' : isTooDear && who === 'enemy' ? 'Cost' : ''}`, count: n };
    return isOther(forces[who], n) ? [{ role: 'objective', code: 'FORCE_OF_OTHER_SIZE', params }] : [];
  };
  const crushed = (forces.enemy || forces.friends) && crushedBy(contact.ratio);
  return [...other('enemy', theirs, Boolean(objective.given)), ...other('friends', ours, Boolean(friends.group)),
    ...(crushed ? [{ role: 'objective', code: 'FORCE_CRUSHED', params: { what: crushed, ratio: timesAsStrong(contact.ratio) } }] : [])];
}

/** The minutes that were asked for, and that the flights leave no room for; or two forces that the mission had, with their own hour. */
function ofTheHour({ order: { fight } }, { waits }, flights) {
  if (fight?.starts !== 'before') return [];
  if (!waits) return [{ role: 'objective', code: 'FIGHT_KEEPS_ITS_HOUR' }];
  const minutes = Math.round(-waits.shotsAfterS / 60);
  return !flights.length || minutes === fight.minutes ? [] : [{ role: 'flight', code: 'FIGHT_NOT_SO_SOON',
    params: { ...(minutes < 1 ? { what: 'none' } : { minutes }), asked: fight.minutes, rangeM: waits.distanceM } }];
}

/** What the players should know: said once per cause, whatever the number of flights. */
export function warnings(world, { bases, objective, isAnywhere, isTooDear, story: { contact, meeting } }, flights) {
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
    ...(contact ? [...ofTheForces(world, { objective, isTooDear }, contact), ...ofTheHour(world, contact, flights)] : []),
    ...said(contact && world.terrain.heightsWithinM, 'objective', 'MAY_NOT_SEE', { withinM: world.terrain.heightsWithinM }),
    ...said(contact && !contact.waits && lateMin >= GONE_MIN, 'flight', 'FRIENDS_GONE', { minutes: lateMin }),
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
