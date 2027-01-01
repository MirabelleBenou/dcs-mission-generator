/** A year that the catalogue has nothing for: nothing is put against anybody, and that is the one reason that is said. */

import { DEFENCES, FAMILY_OF, OBJECTIVES } from './kinds.js';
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

export const nothingIn = ({ means }) => ({ code: 'NOTHING_IN_CATALOGUE', params: { year: means.year } });

/** The reasons of such a draw: this one, and those that it does not explain. */
export function onlyWhy(refused, world) {
  const ours = hasNothing(FAMILY_OF[world.order.side], world.means) ? ['friendly', 'friends'] : [];
  const isOfIt = ({ role, code }) => LACKING.includes(code) && (OF_THE_ENEMY.includes(role) || ours.includes(role));
  return [{ role: 'order', ...nothingIn(world) }, ...refused.filter((one) => !isOfIt(one))];
}
