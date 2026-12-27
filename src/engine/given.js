/** The mission built around what the user chose, or what stays of the last draw: a group already there, or a target on the map. */

import { distance } from '../core/geo.js';
import { runwayOf } from './airfield.js';
import { candidateBases } from './bases.js';
import { rangeOf } from './budget.js';
import { compared, friendsFacing, lineBetween } from './contact.js';
import { START_UP_MIN } from './limits.js';
import { followRoute } from './march.js';
import { levelOf } from './mission.js';
import { runwayObjective } from './objective.js';
import { strengthOf } from './strength.js';
import { isLongArm } from './threats.js';

const POINT_RADIUS_M = 20;
const FLIES = ['plane', 'helicopter'];
/** Friends of the user this close to the enemy, and no closer, are those to help. */
const FACING_M = [1000, 4000];
const DETOUR = 1.15;
const SAME_PLACE_M = 500;

/** What a genre asks of a group that was there: `(world, random, objective, base) => objective`, or a refusal. */
const OF_GENRE = { support: givenContact, interdiction: givenMarch, airDefence: givenDefence };

/** @returns {import('./objective.js').Scene|{ code: string, params?: object }} */
export function givenScene(world, random) {
  const { genre, objective: { groupId, targetId } } = world.order;
  const complete = OF_GENRE[genre];
  if (complete && groupId === undefined) return { code: 'NOT_FOR_GENRE' };
  const found = groupId === undefined ? givenTarget(world, targetId) : givenGroup(world, groupId);
  if (found.code) return found;
  const [base] = candidateBases(world, random, found);
  if (!base) return { code: 'NO_BASE' };
  const objective = complete ? complete(world, random, found, base) : found;
  if (objective.code) return objective;
  return { kind: objective.airfield ? 'runway' : objective.kind || 'given', base, objective };
}

function givenGroup({ mission, order }, id) {
  const group = mission.group(id);
  if (!group) return { code: 'NOT_FOUND', params: { groupId: id } };
  if (group.side === order.side) return { code: 'TARGET_FRIENDLY', params: { groupId: id } };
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
  if (airfield.side === order.side || isHome) return { code: 'TARGET_FRIENDLY', params: { airfieldId: airfield.id } };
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
    return { ...place, isThere: true, friends, advance, strength: compared(world, facing.units, group.units, level) };
  }
  const placed = friendsFacing(world, random, fights, base);
  return placed ? { ...place, ...placed } : { code: 'NO_PLACE' };
}

/** An interdiction needs a group that is on its way. The players meet it where it will be when they can be there. */
function givenMarch(world, random, objective, base) {
  const { group, given } = objective;
  const { last } = world.mission;
  const atS = Math.round((START_UP_MIN + distance(base, objective) * DETOUR / 1000 / world.players.cruiseKmh * 60) * 60);
  const route = followRoute(world.terrain, group, atS);
  if (group.category !== 'vehicle' || !route) return notForGenre(objective);
  // the players keep the hour of the last draw, as long as nobody gave the column another way or another pace
  const passes = last.meeting && followRoute(world.terrain, group, last.meeting.atS)?.at;
  const isSame = world.order.objective.isKept && passes && distance(passes, last.meeting) < SAME_PLACE_M;
  const meeting = isSame ? last.meeting : { ...route.at, atS };
  return { x: meeting.x, y: meeting.y, radiusM: objective.radiusM, given, group, march: { meeting, end: route.end } };
}

/** A site of missiles, guns that reach far, or a radar. */
function givenDefence(world, random, objective) {
  const { units } = objective.group;
  const { threatWeights } = world.tables;
  const hasRadar = units.some((u) => (threatWeights.units[u.type]?.radarM ?? 0) > 0);
  if (!isLongArm(rangeOf(units, world.tables)) && !hasRadar) return notForGenre(objective);
  return { ...objective, kind: isLongArm(rangeOf(units, world.tables)) ? 'samSite' : 'earlyWarning' };
}
