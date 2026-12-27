/**
 * What an earlier draw left in the mission. The next one is worked out on the mission without it, as if it had never been there: that is
 * what makes the same order give the same mission again.
 */

import { runOperation } from '../core/ops/registry.js';
import { airbaseSides, groups, startsFrom } from '../core/views.js';

const isDrawn = ({ meta }) => Boolean(meta) && meta.source === 'generated';
/** A site is one thing, whatever the number of its groups. A mission saved before sites had a name has one per group. */
export const siteOf = ({ id, meta }) => meta.site || `#${id}`;

/**
 * A group of an earlier draw goes away unless somebody touched it, locked it, or names it in the order; its whole site stays with it.
 *
 * @param {object} state
 * @param {object} order a read order
 * @param {{ terrain: object, tables: object }} context
 * @returns {{ state: object, removal: object|null, kept: object[], objective: object, last: object, heldSides: object[] }}
 *   state: the mission without what goes away; removal: the refs to delete, null when there are none; kept: the groups of earlier draws
 *   that stay; objective: that of the order, or the last one when its site stays; last: what the last draw noted;
 *   heldSides: of the airfields that it gave to a side, those that stay as they are: somebody changed them, or a flight stays there
 */
export function clearLastDraw(state, order, { terrain, tables }) {
  const all = groups(state);
  const last = notesOf(state);
  const isNamed = ({ id }) => id === order.objective.groupId || order.players.flights.some((f) => f.groupId === id);
  const drawn = all.filter(isDrawn);
  const keptSites = new Set(drawn.filter((g) => g.meta.touched || g.meta.locked || isNamed(g)).map(siteOf));
  const kept = drawn.filter((g) => keptSites.has(siteOf(g)));
  const objective = objectiveOf(state, order, kept);

  const refs = [
    ...drawn.filter((g) => !keptSites.has(siteOf(g))).map(({ id }) => ({ kind: 'group', id })),
    ...state.meta.targets.filter((t) => t.source === 'generated' && t.id !== objective.targetId).map(({ id }) => ({ kind: 'target', id })),
  ];
  const run = (from, op, input) => runOperation({ state: from, terrain, tables }, op, input).state;
  const without = refs.length ? run(state, 'delete_objects', { refs, evenIfReferenced: true }) : state;
  const sides = airbaseSides(state);
  const bases = new Set(groups(without).map(startsFrom));
  const lent = last.airbases.filter(({ airbaseId, side }) => sides[airbaseId] === side && !bases.has(airbaseId));
  return {
    state: lent.reduce((from, { airbaseId }) => run(from, 'set_airbase', { airbaseId, side: 'neutrals' }), without),
    removal: refs.length ? refs : null,
    kept, objective, last,
    heldSides: last.airbases.filter((a) => sides[a.airbaseId] !== undefined && !lent.includes(a)),
  };
}

/** What the mission strikes stays as long as its site does, unless the order now wants another sort of objective, or one elsewhere. */
function objectiveOf(state, { objective, side }, kept) {
  const { objective: held, targets, generator } = state.meta;
  const isNamed = objective.groupId !== undefined || objective.targetId !== undefined;
  if (!held || isNamed || !isSameWish(objective, generator?.order?.objective)) return objective;
  const stays = kept.filter((g) => g.meta.slot === 'objective' && g.side !== side);
  if (stays.some((g) => g.id === held.group)) return { ...objective, groupId: held.group, isKept: true };
  const isOurs = targets.some((t) => t.id === held.target && t.source === 'generated');
  return isOurs && stays.length ? { ...objective, targetId: held.target, isKept: true } : objective;
}

const isSameWish = (now, then) => !then || then.groupId !== undefined || then.targetId !== undefined
  || (now.kind === (then.kind ?? 'any') && now.near?.x === then.near?.x && now.near?.y === then.near?.y);

/** The notes of the last draw. They come from the file, so anything may be in them. */
function notesOf(state) {
  const { summary } = state.meta.generator || {};
  const listOf = (name, isGood) => (summary && Array.isArray(summary[name]) ? summary[name].filter((v) => v && isGood(v)) : []);
  const { base, objective } = summary || {};
  return {
    airbases: listOf('airbases', (a) => Number.isInteger(a.airbaseId) && (a.side === 'blue' || a.side === 'red')),
    routes: listOf('routes', (r) => Number.isInteger(r.groupId) && Array.isArray(r.points) && r.points.every(Boolean)),
    baseId: base && Number.isInteger(base.airfieldId) ? base.airfieldId : null,
    objective: objective && Number.isFinite(objective.x) && Number.isFinite(objective.y) ? { x: objective.x, y: objective.y } : null,
  };
}
