/** What the map shows of a mission: its groups, and the targets that were already on the map of DCS. Pure: the tests run it in Node. */
import { groups } from '../../core/views.js';

const THREAT_M = 1500; // under it, a circle says nothing
const RANKS = { plane: 40, helicopter: 40, ship: 35, vehicle: 30, static: 10 };
const OBJECTIVE_RANK = 1000, PLAYERS_RANK = 900, TARGET_RANK = 500;

/**
 * @typedef {Object} Thing
 * @property {string} key       'group 12' or 'target 3': also the grip of its mark
 * @property {'group'|'target'} kind
 * @property {number} id
 * @property {string|null} side  a target has none
 * @property {Object} view      GroupView of src/core, or the target as `state.meta.targets` keeps it
 * @property {boolean} objective
 * @property {number} rangeM    of its longest weapon; 0 when it is no threat
 * @property {number} rank      among things that fold together, the highest stays in sight
 */

/** @param {import('../../core/state.js').State} state @param {Object} tables @returns {Thing[]} */
export function thingsOf(state, tables) {
  const { objective, targets } = state.meta;
  return [
    ...groups(state).map(group => thingOfGroup(group, tables, objective?.group === group.id)),
    ...targets.map(target => thingOfTarget(target, objective?.target === target.id)),
  ];
}

const known = new WeakMap();

/** The thing of a view that did not change is the same object: what is drawn from it is kept too. */
function keep(view, objective, make) {
  const last = known.get(view);
  if (last?.objective === objective) return last;
  const thing = Object.freeze({ ...make(), id: view.id, view, objective });
  known.set(view, thing);
  return thing;
}

const thingOfGroup = (group, tables, objective) => keep(group, objective, () => {
  const rangeM = threatRange(group, tables);
  const rank = objective ? OBJECTIVE_RANK : group.players ? PLAYERS_RANK : RANKS[group.category] + rangeM / 1000;
  return { key: `group ${group.id}`, kind: 'group', side: group.side, rangeM, rank };
});

const thingOfTarget = (target, objective) => keep(target, objective, () => (
  { key: `target ${target.id}`, kind: 'target', side: null, rangeM: 0, rank: objective ? OBJECTIVE_RANK : TARGET_RANK }));

/** The range of the longest weapon of a group on the ground or at sea, when it is worth a circle. */
export function threatRange({ category, units }, tables) {
  if (category !== 'vehicle' && category !== 'ship') return 0;
  const range = Math.max(0, ...units.map(({ type }) => tables.threatWeights.units[type]?.rangeM ?? 0));
  return range > THREAT_M ? range : 0;
}

/**
 * Things that would cover each other fold under the one with the highest rank. Two sides never fold together.
 * @param {{ thing: Thing, x: number, y: number }[]} placed  with their places in pixels
 * @param {number} distancePx  closer than that, two things cover each other
 * @param {Set<string>} alone   keys of the things that never fold
 * @returns {{ thing: Thing, x: number, y: number, under: Thing[] }[]}  those that stay in sight, each with the ones under it
 */
export function fold(placed, distancePx, alone) {
  const cells = new Map(), leads = [];
  const cellOf = value => Math.floor(value / distancePx);
  for (const { thing, x, y } of [...placed].sort((a, b) => b.thing.rank - a.thing.rank)) {
    const column = cellOf(x), row = cellOf(y), free = !alone.has(thing.key) && distancePx > 0;
    const lead = free && nearestLead(cells, { side: thing.side, column, row, x, y }, distancePx);
    if (lead) {
      lead.under.push(thing);
      continue;
    }
    const own = { thing, x, y, under: [] };
    leads.push(own);
    if (!free) continue;
    const cell = `${thing.side} ${column} ${row}`;
    cells.set(cell, [...(cells.get(cell) ?? []), own]);
  }
  return leads;
}

function nearestLead(cells, { side, column, row, x, y }, distancePx) {
  let best = null, closest = distancePx;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const lead of cells.get(`${side} ${column + i} ${row + j}`) ?? []) {
        const distance = Math.hypot(lead.x - x, lead.y - y);
        if (distance < closest) [best, closest] = [lead, distance];
      }
    }
  }
  return best;
}
