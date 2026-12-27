/** The mission built around what the user chose: a group already there, or a target on the map. It is never moved. */

import { distance } from '../core/geo.js';
import { airfieldDefencePoints } from './airfield.js';
import { candidateBases } from './bases.js';
import { rangeOf } from './budget.js';
import { chooseAirfieldLevel } from './force.js';

const POINT_RADIUS_M = 20;

/** @returns {import('./objective.js').Scene|{ code: string, params?: object }} */
export function givenScene(world, random) {
  const { groupId, targetId } = world.order.objective;
  const objective = groupId === undefined ? givenTarget(world, targetId) : givenGroup(world, groupId);
  if (objective.code) return objective;
  const [base] = candidateBases(world, random, objective);
  if (!base) return { code: 'NO_BASE' };
  if (!objective.airfield) return { kind: 'given', base, objective };
  const costOf = (level) => airfieldDefencePoints(level, world.means);
  const level = chooseAirfieldLevel(costOf, world.budgetAt(objective), world.means.difficulty);
  return { kind: 'runway', base, objective: { ...objective, level } };
}

function givenGroup({ mission, order, tables }, id) {
  const group = mission.group(id);
  if (!group) return { code: 'NOT_FOUND', params: { groupId: id } };
  if (group.side === order.side) return { code: 'TARGET_FRIENDLY', params: { groupId: id } };
  const radiusM = Math.max(POINT_RADIUS_M, ...group.units.map((u) => distance(u, group)));
  return { x: group.x, y: group.y, radiusM, rangeM: rangeOf(group.units, tables), given: { groupId: id } };
}

function givenTarget({ state, mission }, id) {
  const target = state.meta.targets.find((t) => t.id === id);
  if (!target) return { code: 'NOT_FOUND', params: { targetId: id } };
  const airfield = target.kind === 'runway' && target.airfieldId ? mission.airfields.find((a) => a.id === target.airfieldId) : null;
  return {
    x: target.x, y: target.y, radiusM: Math.max(POINT_RADIUS_M, (target.lengthM || 0) / 2), given: { targetId: id },
    ...(airfield && { airfield }),
  };
}
