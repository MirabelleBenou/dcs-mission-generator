/**
 * The years before the first one of the generator, when the catalogue has nothing, or too little to spend the budget on: that is the one
 * reason that is said.
 */

import { DEFENCES, FAMILY_OF, OBJECTIVES } from './kinds.js';
import { FIRST_YEAR } from './order.js';
import { findTemplate, inUse } from './templates.js';
import { PATROL_TYPES } from '../core/patrols.js';

/** Has this family of equipment anything at all that year, on the ground or to keep its sky? */
export function hasNothing(family, { year, tables }) {
  const lists = [DEFENCES[family], ...Object.values(OBJECTIVES).map((kind) => kind[family] ?? [])].flatMap((list) => Object.values(list));
  // a list of templates, one for each period, or a template by itself
  const templates = lists.flatMap((one) => (Array.isArray(one) || typeof one === 'string' ? one : Object.values(one).flat()));
  const fighters = Object.values(PATROL_TYPES[family]).flat();
  return !templates.some((id) => inUse(findTemplate(id, tables), year))
    && !fighters.some((type) => tables.serviceYears.aircraft[type][0] <= year);
}

/** What cannot be there when a family has nothing: the enemy, and our troops when ours has nothing either. */
const OF_THE_ENEMY = ['objective', 'close', 'medium', 'short', 'guns', 'light', 'airDefence', 'earlyWarning', 'fighters', 'patrol',
  'convoy', 'decoy', 'escort', 'second'];
const LACKING = ['BUDGET_SPENT', 'NOT_IN_SERVICE', 'NO_PLACE', 'NO_ROAD'];

const isNothing = ({ means }) => hasNothing(means.family, means);
const inCatalogue = (code, { means }) => ({ code, params: { year: means.year } });

/** Why an objective was not found, when the year is the reason; null otherwise. */
export function whyNoObjective(code, world) {
  if (world.means.year >= FIRST_YEAR) return null;
  if (isNothing(world)) return code === 'NOT_IN_SERVICE' ? inCatalogue('NOTHING_IN_CATALOGUE', world) : null;
  // « not in service that year » is true as it is
  return code === 'BUDGET_SPENT' ? inCatalogue('LITTLE_IN_CATALOGUE', world) : null;
}

/**
 * The reasons of a draw, and the points that are said to be left. Before the first year, what the year explains is said once, and no
 * points are left over for ranges that cross.
 * @returns {{ refused: object[], unspent: { points: number, code: string } }}
 */
export function ofItsYear(refused, unspent, world) {
  const isVoid = isNothing(world);
  const isShort = world.means.year < FIRST_YEAR && unspent.points > 0 && unspent.code !== 'ENOUGH_UNITS';
  if (!isVoid && !isShort) return { refused, unspent };
  const ours = isVoid && hasNothing(FAMILY_OF[world.order.side], world.means) ? ['friendly', 'friends'] : [];
  const isOfIt = ({ role, code }) => (isVoid ? LACKING.includes(code) : code === 'BUDGET_SPENT')
    && (OF_THE_ENEMY.includes(role) || ours.includes(role));
  const why = inCatalogue(isVoid ? 'NOTHING_IN_CATALOGUE' : 'LITTLE_IN_CATALOGUE', world);
  return { refused: [{ role: 'order', ...why }, ...refused.filter((one) => !isOfIt(one))], unspent: { ...unspent, points: 0 } };
}
