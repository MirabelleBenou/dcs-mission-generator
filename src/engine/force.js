/** What the enemy may field: groups and levels, inside the threat budget. */

import { DEFENCES, OBJECTIVES, forPeriod } from './kinds.js';
import { LEVELS, findTemplate, inUse } from './templates.js';

const OBJECTIVE_SHARE = 0.4;
const SAM_OBJECTIVE_SHARE = 0.75;
const AIRFIELD_SHARE = 0.5;
const FIGHTERS_SHARE = 0.35;
const PATROL_SHARE = 1 / 2;
const CONVOY_SHARE = 1 / 3;
const MEDIUM_FROM_POINTS = 12;
const FIGHTER_POINTS = 2;
/** Groups of air defence around an objective whose ranges may cross. */
const MAX_COVERING = { easy: 2, normal: 3, hard: 3 };
/** Past this range a site is of medium range at least, and a mission holds one at most. */
const MEDIUM_RANGE_M = 13000;

/**
 * @typedef {object} Means the year, the period, the difficulty and the family the enemy draws from
 * @property {number} year
 * @property {'coldWar'|'modern'} period
 * @property {'easy'|'normal'|'hard'} difficulty
 * @property {'east'|'nato'} family
 * @property {string} side
 * @property {string} country
 * @property {(id: string, level: string, layout?: string) => object} resolve its templates, at the origin
 * @property {object} tables
 */

/** The best level of a template that costs no more than `most`, or null. */
export function bestLevel(templateId, most, means, highest = LEVELS.indexOf(means.difficulty)) {
  for (let i = Math.min(highest, LEVELS.length - 1); i >= 0; i--) {
    const { threatPoints } = means.resolve(templateId, LEVELS[i]);
    if (threatPoints <= most) return { templateId, level: LEVELS[i], points: threatPoints };
  }
  return null;
}

/** The templates of a list that were in use that year, best first. */
const available = (list, means) => forPeriod(list, means.period).filter((id) => inUse(findTemplate(id, means.tables), means.year));

/**
 * The groups that can make an objective, likeliest first; none when the players cannot bear any.
 * One that would eat most of the budget comes after the others, at its easiest level.
 * @param {number} budget what is left before the objective
 */
export function objectiveGroups(kind, budget, means) {
  const list = available(OBJECTIVES[kind][means.family], means);
  const share = kind === 'samSite' ? SAM_OBJECTIVE_SHARE : OBJECTIVE_SHARE;
  const within = list.map((id) => bestLevel(id, budget * share, means)).filter(Boolean);
  const dear = list.filter((id) => !within.some((g) => g.templateId === id)).map((id) => bestLevel(id, budget, means, 0)).filter(Boolean);
  return [...within, ...dear];
}

/** Level of the defence of an airfield: half the budget at most. `costOf(level)` gives the points of a level. */
export function chooseAirfieldLevel(costOf, budget, difficulty) {
  for (let i = LEVELS.indexOf(difficulty); i >= 0; i--) {
    if (costOf(LEVELS[i]) <= budget * (i ? AIRFIELD_SHARE : 1)) return LEVELS[i];
  }
  return null;
}

/**
 * Spends what is left of the budget, most useful first, and stops before going over it.
 *
 * @param {() => number} random
 * @param {{ kind: string, left: number, canSuppress: boolean, extras: object, covering: number[] }} need
 *   covering: the ranges that already reach the objective
 * @param {Means} means
 * @returns {{ groups: { slot: string, templateId: string, level: string, points: number }[], fighters: number,
 *             refused: { role: string, code: string }[] }}
 */
export function chooseForce(random, need, means) {
  const lists = DEFENCES[means.family];
  const rank = LEVELS.indexOf(means.difficulty);
  const groups = [];
  const refused = [];
  let left = need.left;
  let covering = need.covering.length;

  const add = (slot, listName, highest, most = left) => {
    for (const id of available(lists[listName], means)) {
      const choice = bestLevel(id, Math.min(most, left), means, highest);
      if (!choice) continue;
      groups.push({ slot, ...choice });
      left -= choice.points;
      return true;
    }
    return false;
  };
  const cover = (slot, listName, highest) => {
    if (covering < MAX_COVERING[means.difficulty] && add(slot, listName, highest)) covering++;
  };

  let fighters = 0;
  if (need.extras.fighters) {
    fighters = [2, 1].find((n) => n * FIGHTER_POINTS <= left * FIGHTERS_SHARE) || 0;
    left -= fighters * FIGHTER_POINTS;
    if (!fighters) refused.push({ role: 'fighters', code: 'BUDGET_SPENT' });
  }
  if (need.extras.patrols) {
    if (!add('patrol', 'patrol', 0, left * PATROL_SHARE)) refused.push({ role: 'patrol', code: 'BUDGET_SPENT' });
    if (!add('convoy', 'convoy', 0, left * CONVOY_SHARE)) refused.push({ role: 'convoy', code: 'BUDGET_SPENT' });
  }
  const onAirfield = need.kind === 'runway';
  if (!onAirfield && need.kind !== 'samSite') add('close', 'close', 0);
  const hasMedium = need.kind === 'samSite' || need.covering.some((rangeM) => rangeM > MEDIUM_RANGE_M);
  if (rank === 2 && !hasMedium && need.canSuppress && left >= MEDIUM_FROM_POINTS) cover('medium', 'medium', 1);
  const missilesFirst = rank > 0 && random() < 0.5;
  if (missilesFirst) cover('short', 'short', rank - 1);
  if (!onAirfield) cover('guns', 'guns', rank);
  if (rank > 0 && !missilesFirst) cover('short', 'short', rank);
  if (rank > 0 && need.kind !== 'earlyWarning' && groups.some((g) => g.slot === 'medium' || g.slot === 'short')) {
    add('earlyWarning', 'earlyWarning', 0);
  }
  if (!onAirfield) cover('light', 'light', rank > 0 ? 1 : 0);
  return { groups, fighters, refused };
}

/** Points of the fighters the budget has set aside. */
export const fighterPoints = (count) => count * FIGHTER_POINTS;
