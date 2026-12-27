/** The mission built around what the user chose, or what stays of the last draw: a group already there, or a target on the map. */

import { distance } from '../core/geo.js';
import { runwayOf } from './airfield.js';
import { candidateBases } from './bases.js';
import { runwayObjective } from './objective.js';

const POINT_RADIUS_M = 20;
const FLIES = ['plane', 'helicopter'];

/** @returns {import('./objective.js').Scene|{ code: string, params?: object }} */
export function givenScene(world, random) {
  const { groupId, targetId } = world.order.objective;
  const objective = groupId === undefined ? givenTarget(world, targetId) : givenGroup(world, groupId);
  if (objective.code) return objective;
  const [base] = candidateBases(world, random, objective);
  if (!base) return { code: 'NO_BASE' };
  return { kind: objective.airfield ? 'runway' : 'given', base, objective };
}

function givenGroup({ mission, order }, id) {
  const group = mission.group(id);
  if (!group) return { code: 'NOT_FOUND', params: { groupId: id } };
  if (group.side === order.side) return { code: 'TARGET_FRIENDLY', params: { groupId: id } };
  if (FLIES.includes(group.category)) return { code: 'OBJECTIVE_FLIES', params: { groupId: id } };
  const radiusM = Math.max(POINT_RADIUS_M, ...group.units.map((u) => distance(u, group)));
  return { x: group.x, y: group.y, radiusM, given: { groupId: id }, isNeutral: group.side !== 'blue' && group.side !== 'red' };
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
