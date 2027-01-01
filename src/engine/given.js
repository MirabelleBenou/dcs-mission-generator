/** The mission built around what the user chose, or what stays of the last draw: a group already there, or a target on the map. */

import { distance } from '../core/geo.js';
import { runwayOf } from './airfield.js';
import { candidateBases, isInSession } from './bases.js';
import { rangeOf } from '../core/budget.js';
import { compared, friendsFacing, lineBetween } from './contact.js';
import { driveOf, firstHour } from './drive.js';
import { landingBeside } from './landing.js';
import { SESSION } from '../core/limits.js';
import { comesInMin } from '../core/session.js';
import { runwayObjective } from './objective.js';
import { strengthOf } from './strength.js';
import { isLongArm, levelOf } from '../core/threats.js';

const POINT_RADIUS_M = 20;
const FLIES = ['plane', 'helicopter'];
/** Friends of the user this close to the enemy, and no closer, are those to help. */
const FACING_M = [1000, 4000];
const SAME_PLACE_M = 500;
const LOOK_EVERY_S = 20;
/** With less than this before the end of its way, nobody stops a column: it is found where it goes. */
const STOPPABLE_S = 5 * 60;

/** What a genre asks of a group that was there: `(world, random, objective, base) => objective`, with a `base` of its own; or a refusal. */
const OF_GENRE = { support: givenContact, interdiction: givenMarch, airDefence: givenDefence, transport: landingBeside };

/** @returns {import('./objective.js').Scene|{ code: string, params?: object }} */
export function givenScene(world, random) {
  const { genre, objective: { groupId, targetId } } = world.order;
  const complete = OF_GENRE[genre];
  if (complete && groupId === undefined) return { code: 'NOT_FOR_GENRE' };
  const found = groupId === undefined ? givenTarget(world, targetId) : givenGroup(world, groupId);
  if (found.code) return found;
  const [likeliest] = candidateBases(world, random, found);
  if (!likeliest) return { code: 'NO_BASE' };
  const { base = likeliest, ...objective } = complete ? complete(world, random, found, likeliest) : found;
  if (objective.code) return objective;
  return { kind: objective.airfield ? 'runway' : objective.kind || 'given', base, objective };
}

function givenGroup({ mission, order }, id) {
  const group = mission.group(id);
  if (!group) return { code: 'NOT_FOUND', params: { groupId: id } };
  const isOurs = group.side === order.side;
  // men are taken to troops of ours; everything else goes for the enemy
  if (order.genre === 'transport') {
    if (!isOurs || group.category !== 'vehicle') return { code: 'NOT_FOR_GENRE', params: { groupId: id } };
  } else if (isOurs) return { code: 'TARGET_FRIENDLY', params: { groupId: id } };
  if (FLIES.includes(group.category)) return { code: 'OBJECTIVE_FLIES', params: { groupId: id } };
  const radiusM = Math.max(POINT_RADIUS_M, ...group.units.map((u) => distance(u, group)));
  return { x: group.x, y: group.y, radiusM, given: { groupId: id }, group, isNeutral: group.side !== 'blue' && group.side !== 'red' };
}

/** A runway of our side, or that one of our flights leaves from, is no target. */
function givenTarget(world, id) {
  const { state, mission, order, players } = world;
  const target = state.meta.targets.find((t) => t.id === id);
  if (!target) return { code: 'NOT_FOUND', params: { targetId: id } };
  const given = { targetId: id };
  const airfield = target.kind === 'runway' && mission.airfields.find((a) => a.id === target.airfieldId && a.runways.length);
  if (!airfield) return { x: target.x, y: target.y, radiusM: Math.max(POINT_RADIUS_M, (target.lengthM || 0) / 2), given };
  const isHome = players.flights.some(({ base }) => base && base.airfield && base.airfield.id === airfield.id);
  const isOurs = airfield.side === order.side && !airfield.isByLine;
  if (isOurs || isHome) return { code: 'TARGET_FRIENDLY', params: { airfieldId: airfield.id } };
  return { ...runwayObjective(world, airfield, runwayOf(airfield, target)), given };
}

const notForGenre = ({ given: { groupId } }) => ({ code: 'NOT_FOR_GENRE', params: { groupId } });

/** Where a group fights: the end of its route, with its units there. */
function lastPlaceOf(group) {
  const { x, y } = group.route.at(-1) ?? group;
  return { x, y, units: group.units.map((u) => ({ ...u, x: u.x + x - group.x, y: u.y + y - group.y })) };
}

/** Close support needs a force that fights on the ground. Ours that already faces it is the one to help; otherwise one is placed. */
function givenContact(world, random, objective, base) {
  const { group } = objective;
  const { tables } = world.means;
  if (group.category !== 'vehicle' || !strengthOf(group.units, 'easy', tables)) return notForGenre(objective);
  const level = levelOf(group, tables);
  const fights = { ...lastPlaceOf(group), level, isMoving: distance(lastPlaceOf(group), group) > 1 };
  const place = { ...objective, x: fights.x, y: fights.y };
  const facing = world.mission.groups.filter((g) => g.side === world.order.side && g.category === 'vehicle'
    && strengthOf(g.units, 'easy', tables)).map((g) => ({ ...lastPlaceOf(g), group: g }))
    .filter((g) => distance(g, fights) >= FACING_M[0] && distance(g, fights) <= FACING_M[1])
    .sort((a, b) => distance(a, fights) - distance(b, fights))[0];
  if (facing) {
    const isComing = distance(facing, facing.group) > 1;
    const advance = isComing ? { by: 'friends' } : fights.isMoving ? { by: 'enemy' } : null;
    const friends = { ...facing, line: lineBetween(world.terrain, fights, facing) };
    // two forces of an earlier draw that stay still wait for the players; those of the user have their own hour
    const { waits: waiting, atOnce } = world.mission.last, pair = [group.id, facing.group.id];
    const isOurs = [...waiting.map(({ waits }) => waits), atOnce].some((ids) => pair.every((id) => ids.includes(id)));
    return { ...place, isThere: true, hasOwnHour: !isOurs, friends, advance, strength: compared(world, facing.units, group.units, level) };
  }
  const placed = friendsFacing(world, random, fights, base);
  return placed ? { ...place, hasOwnHour: fights.isMoving, ...placed } : { code: 'NO_PLACE' };
}

/**
 * An interdiction needs a group that is on its way. The players meet it where it will be when they can be there, the soonest that they can:
 * of the bases that they may leave from, the first that leaves them the time to stop it, or else the one that leaves them the most.
 */
function givenMarch(world, random, objective) {
  const { group, given } = objective;
  const drive = driveOf(world.terrain, group, world.tables);
  if (group.category !== 'vehicle' || !drive) return notForGenre(objective);
  const metAt = (meeting, base) => (
    { ...metOnTheWay({ radiusM: objective.radiusM, given, group, road: drive.points }, drive, meeting), base });
  const asBefore = lastMeeting(world, random, objective, drive);
  if (asBefore) return metAt(world.mission.last.meeting, asBefore);
  const bases = candidateBases(world, random, objective).concat(candidateBases(world, random, { ...objective, ...drive.end }));
  if (!bases.length) return { code: 'NO_BASE' };
  const chances = bases.map((base) => {
    const meeting = meetSoonest(world, drive, base);
    return { base, meeting, leftS: drive.end.atS - meeting.atS };
  }).filter(({ base, meeting }, i, all) => all.length === 1 || isInSession(world, meeting, base) || i === 0);
  const { base, meeting } = chances.find(({ leftS }) => leftS >= SESSION.helicopter.overMin * 60)
    || chances.reduce((most, one) => (one.leftS > most.leftS ? one : most));
  return metAt(meeting, base);
}

/**
 * The players keep the hour and the base of the last draw, as long as nobody gave the column another way or another pace, and as the
 * session allows that base: from where they met it, for it may have started from much further.
 * @returns {object|null} that base
 */
function lastMeeting(world, random, objective, drive) {
  const { mission: { last }, order } = world;
  if (!order.objective.isKept || !last.meeting || distance(drive.at(last.meeting.atS), last.meeting) >= SAME_PLACE_M) return null;
  const { x, y } = last.meeting, [base] = candidateBases(world, random, { ...objective, x, y });
  return base && base.airfield?.id === last.baseId ? base : null;
}

/** The objective where the players meet it: on its way, or at the end of it when they have no time to stop it before. */
export function metOnTheWay(objective, { end }, { x, y, atS }) {
  const isStopped = end.atS - atS < STOPPABLE_S;
  const meeting = isStopped ? { x: end.x, y: end.y, atS: Math.max(atS, Math.round(end.atS)) } : { x, y, atS };
  return { ...objective, x: meeting.x, y: meeting.y, march: { meeting, end, isStopped } };
}

/** The first hour at which the players can be where the group is; the end of its way when it gets there first. */
function meetSoonest({ players }, drive, base) {
  const pace = { ...players, startUpMin: players.leavingFrom(base) }, comesS = (place) => comesInMin(pace, base, place) * 60;
  const atS = Math.round(firstHour(drive, LOOK_EVERY_S, (hour) => comesS(drive.at(hour)) <= hour) ?? comesS(drive.end));
  return { ...drive.at(atS), atS };
}

/** A site of missiles, guns that reach far, or a radar. */
function givenDefence(world, random, objective) {
  const { units } = objective.group;
  const { threatWeights } = world.tables;
  const hasRadar = units.some((u) => (threatWeights.units[u.type]?.radarM ?? 0) > 0);
  if (!isLongArm(rangeOf(units, world.tables)) && !hasRadar) return notForGenre(objective);
  return { ...objective, kind: isLongArm(rangeOf(units, world.tables)) ? 'samSite' : 'earlyWarning' };
}
