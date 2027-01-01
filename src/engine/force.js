/** What the enemy may field: groups and levels, inside the threat budget. The more the players, the more there is to meet. */

import { DEFENCES, OBJECTIVES, forPeriod } from './kinds.js';
import { CLEAR_OF_MEDIUM_M, MAX_GROUND_UNITS, MEDIUM_RANGE_M } from '../core/limits.js';
import { kindOfSlot } from './names.js';
import { LEVELS, findTemplate, inUse } from './templates.js';
import { isLongArm } from '../core/threats.js';

const OBJECTIVE_SHARE = 0.4;
const SAM_OBJECTIVE_SHARE = 0.75;
const AIRFIELD_SHARE = 0.5;
const FIGHTERS_SHARE = 0.35;
/** In air defence the site is dear: what the players ticked has this much of the budget before the rest is shared out. */
const ASKED_SHARE = 0.25;
const PATROL_SHARE = 1 / 2;
const CONVOY_SHARE = 1 / 3;
const SECOND_SHARE = 0.6;
const MEDIUM_FROM_POINTS = 12;
const FIGHTER_POINTS = 2;
/** Against each of our own that keeps the sky, never more than one when the mission is normal. */
const FIGHTERS_PER_AIRCRAFT = { easy: 0.5, normal: 1, hard: 1.5 };
const MOST_FIGHTERS = 4;
/** The reach of an SA-8: in an easy mission, no launcher of the draw goes further. */
const EASY_RANGE_M = 10500;
/** Groups of air defence around an objective whose ranges may cross, for two flights of four. */
const MAX_COVERING = { easy: 2, normal: 3, hard: 3 };
/** Two flights make a mission of one objective. One more flight is one more group of each sort; one more objective comes every eight. */
const SMALL_PARTY = 8;
const FLIGHT = 4;
const MOST = { covering: 3, rounds: 2, seconds: 2 };
const FRIENDS_UNITS = 8;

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
 *
 * @typedef {{ templateId: string, level: string, points: number, units: number }} Choice
 */

/**
 * The best level of a template that costs no more than `most` and has no more than `room` units, or null.
 * @returns {Choice|null}
 */
export function bestLevel(templateId, most, means, highest = LEVELS.indexOf(means.difficulty), room = Infinity) {
  for (let i = Math.min(highest, LEVELS.length - 1); i >= 0; i--) {
    const { threatPoints, units } = means.resolve(templateId, LEVELS[i]);
    if (threatPoints <= most && units.length <= room) return { templateId, level: LEVELS[i], points: threatPoints, units: units.length };
  }
  return null;
}

/** The templates of a list that were in use that year, best first. */
const available = (list, means) => forPeriod(list, means.period).filter((id) => inUse(findTemplate(id, means.tables), means.year));

/** The air defence that rolls with a column, or null. @returns {Choice|null} */
export function escortFor(means, most) {
  const [id] = available(DEFENCES[means.family].escort, means);
  return id ? bestLevel(id, most, means) : null;
}

/** What the lightest escort of that year costs; 0 when there is none. */
export function leastEscort(means) {
  const [id] = available(DEFENCES[means.family].escort, means);
  return id ? means.resolve(id, LEVELS[0]).threatPoints : 0;
}

/**
 * The groups that can make an objective, likeliest first. One that would eat most of the budget comes after the others, at its easiest
 * level.
 * @param {number} budget what is left before the objective
 * @param {{ canSuppress: boolean, sam?: 'short'|'medium' }} players sam: the range that the user asked for, if he did
 * @returns {{ groups: Choice[], code: string|null }} code: why there is none
 */
export function objectiveGroups(kind, budget, means, players) {
  const list = available(OBJECTIVES[kind][means.family], means).filter((id) => kind !== 'samSite' || isBearable(id, means, players));
  if (!list.length) return { groups: [], code: 'NOT_IN_SERVICE' };
  const share = kind === 'samSite' ? SAM_OBJECTIVE_SHARE : OBJECTIVE_SHARE;
  const within = list.map((id) => bestLevel(id, budget * share, means)).filter(Boolean);
  const dear = list.filter((id) => !within.some((g) => g.templateId === id)).map((id) => bestLevel(id, budget, means, 0)).filter(Boolean);
  const groups = [...within, ...dear];
  return { groups, code: groups.length ? null : 'BUDGET_SPENT' };
}

/** A battery of medium range needs somebody to hunt its radar, and is no easy mission, unless that is what was asked. */
function isBearable(templateId, means, { canSuppress, sam }) {
  const { rangeM } = means.resolve(templateId, 'easy');
  if (sam) return (rangeM > MEDIUM_RANGE_M) === (sam === 'medium');
  if (means.difficulty === 'easy') return rangeM <= EASY_RANGE_M;
  return canSuppress || rangeM <= MEDIUM_RANGE_M;
}

/** Level of the defence of an airfield: half the budget at most. `costOf(level)` gives the points of a level. */
export function chooseAirfieldLevel(costOf, budget, difficulty) {
  for (let i = LEVELS.indexOf(difficulty); i >= 0; i--) {
    if (costOf(LEVELS[i]) <= budget * (i ? AIRFIELD_SHARE : 1)) return LEVELS[i];
  }
  return null;
}

/** Points of the fighters the budget has set aside. */
export const fighterPoints = (count) => count * FIGHTER_POINTS;

/** How many fighters come for those who keep the sky, besides what the others meet: they are why these are there. */
export const fightersFor = (aircraft, difficulty) => (aircraft
  ? Math.min(MOST_FIGHTERS, Math.max(1, Math.floor(aircraft * FIGHTERS_PER_AIRCRAFT[difficulty]))) : 0);

/** What more players bring: ranges that may cross, rounds of groups, second objectives. */
function scaleOf(aircraft) {
  const more = Math.ceil(Math.max(0, aircraft - SMALL_PARTY) / FLIGHT);
  return {
    covering: Math.min(MOST.covering, more), rounds: Math.min(MOST.rounds, more), seconds: Math.min(MOST.seconds, Math.ceil(more / 2)),
    fighters: aircraft > SMALL_PARTY ? FLIGHT : 2,
  };
}

/**
 * Spends what is left of the budget, most useful first, and stops before going over it: what the players asked for, the guard of the
 * objective, then, as long as they are many, more of it and second objectives. What found no point left is said, with what took them.
 *
 * @param {() => number} random
 * @param {{ kind: string, defends: import('./genres.js').Defends, template?: string, left: number, units: number, aircraft: number,
 *           canSuppress: boolean, isHunted?: boolean, extras: object, covering: number[], filled: Set<string>, baseM: number,
 *           budget: number, spent: number }} need template: that of the objective; budget: all of it, `spent` on the objective, `left`
 *   after it; isHunted: somebody of the players hunts radars and does nothing else; units: those already there; covering: the ranges that
 *   already reach the objective; filled: the slots that need nothing, since a site of an earlier draw stays in them; baseM: from the
 *   objective to the nearest base
 * @param {Means} means
 * @returns {{ groups: (Choice & { slot: string, guard?: Choice[] })[], fighters: number, refused: object[], unspentCode: string }}
 */
export function chooseForce(random, need, means) {
  const purse = openPurse(need, means);
  const rank = LEVELS.indexOf(means.difficulty);
  const scale = scaleOf(need.aircraft);
  const hasMissiles = need.kind === 'samSite' || need.covering.some((rangeM) => rangeM > MEDIUM_RANGE_M);
  const onAirfield = need.kind === 'runway';
  const { defends = {} } = need;
  const { close = need.kind !== 'samSite' } = defends;
  const refused = [];
  const siteFirst = { code: 'SITE_FIRST', params: { points: need.spent, budget: need.budget } };
  const noneLeft = defends.askedFirst && need.spent ? siteFirst : { code: 'BUDGET_SPENT' };
  const orRefuse = (role, isDone) => { if (!isDone) refused.push({ role, ...noneLeft }); };

  // what makes the genre comes before what the players may ask besides, but for a share that is theirs when the site is dear
  const asked = defends.askedFirst ? payAsked(purse, need, scale) : { fighters: 0, points: 0 };
  // whoever hunts radars has one to hunt, that matters for the others
  if (need.isHunted && need.kind !== 'samSite' && !need.covering.some(isLongArm)) {
    const mayBeMedium = rank > 0 && defends.medium !== false && purse.left() >= MEDIUM_FROM_POINTS;
    if (mayBeMedium && random() < 0.5) purse.cover('medium', rank - 1);
    if (!purse.has('medium')) purse.cover('short', rank);
    const why = purse.isInService('short') ? noneLeft : { code: 'NOT_IN_SERVICE', params: { year: means.year } };
    if (!purse.has('medium') && !purse.has('short')) refused.push({ role: 'short', ...why });
  }
  const isCovered = rank === 2 && defends.covered;
  if (isCovered) purse.cover('guns', 0, purse.left() - purse.leastOf('short'));
  if (defends.guns) purse.cover('guns', isCovered ? 0 : rank);
  if (isCovered) purse.cover('short', rank);
  if (rank === 2 && defends.decoy) orRefuse('decoy', purse.add('decoy', 0));
  const upTo = (share) => purse.left() * (defends.askedFirst ? 1 : share);
  let { fighters } = asked;
  if (need.extras.fighters && !need.filled.has('fighters')) {
    fighters = fighters || purse.payFighters(scale.fighters, upTo(FIGHTERS_SHARE));
    orRefuse('fighters', fighters);
  }
  if (need.extras.patrols) {
    orRefuse('patrol', purse.add('patrol', 0, upTo(PATROL_SHARE)));
    if (defends.convoy !== false) orRefuse('convoy', purse.add('convoy', 0, upTo(CONVOY_SHARE)));
  }
  if (!onAirfield && close) purse.add('close', 0);
  const canBeMedium = rank === 2 && !hasMissiles && need.canSuppress && defends.medium !== false;
  if (canBeMedium && purse.left() >= MEDIUM_FROM_POINTS) purse.cover('medium', 1);
  const missilesFirst = rank > 0 && random() < 0.5;
  if (missilesFirst) purse.cover('short', rank - 1);
  if (!onAirfield) purse.cover('guns', rank);
  if (rank > 0 && !missilesFirst) purse.cover('short', rank);
  if (rank > 0 && need.kind !== 'earlyWarning' && purse.hasMissiles()) purse.add('earlyWarning', 0);
  if (!onAirfield) purse.cover('light', rank > 0 ? 1 : 0);
  refused.push(...missingDefence(purse, need, means, asked.points));

  // the units are counted too: what brings few points for many trucks comes light
  for (let round = 2; round < 2 + scale.rounds; round++) {
    if (close) purse.add(`close${round}`, 0);
    purse.cover(`guns${round}`, rank);
    if (rank > 0) purse.cover(`short${round}`, rank);
    purse.cover(`light${round}`, rank);
    if (need.extras.patrols) purse.add(`patrol${round}`, 0);
  }
  if (defends.second !== false) for (let i = 1; i <= scale.seconds; i++) purse.addSecond(`second${i}`, need.kind, rank);
  return { groups: purse.groups, fighters, refused, unspentCode: purse.isFull() ? 'ENOUGH_UNITS' : 'ENOUGH_COVER' };
}

/**
 * What the players ticked, as far as its share of the budget goes: one of each, then more fighters.
 * @returns {{ fighters: number, points: number }} how many fighters, and what all of it cost
 */
function payAsked(purse, { extras, filled, budget, defends }, scale) {
  const before = purse.left();
  const inShare = () => ASKED_SHARE * budget - (before - purse.left());
  const first = extras.fighters && !filled.has('fighters') ? purse.payFighters(1, inShare()) : 0;
  if (extras.patrols) purse.add('patrol', 0, inShare());
  if (extras.patrols && defends.convoy !== false) purse.add('convoy', 0, inShare());
  const more = first ? purse.payFighters(scale.fighters - 1, inShare()) : 0;
  return { fighters: first + more, points: before - purse.left() };
}

/** The air defence that a mission of this sort has, and that this one has not. `askedPoints`: what the players ticked took them. */
function missingDefence(purse, { covering, defends = {} }, { year, difficulty }, askedPoints) {
  const noneLeft = askedPoints ? { code: 'GAVE_WAY', params: { points: askedPoints } } : { code: 'BUDGET_SPENT' };
  const why = (...slots) => (purse.isInService(...slots) ? noneLeft : { code: 'NOT_IN_SERVICE', params: { year } });
  const isBare = !purse.hasAirDefence() && !covering.length;
  if (isBare && !purse.isInService('guns', 'light', 'short')) return [{ role: 'airDefence', ...why('guns', 'light', 'short') }];
  const isUncovered = defends.covered && difficulty === 'hard' && !purse.has('short') && !purse.has('medium');
  return [
    ...(defends.guns && !purse.has('guns') ? [{ role: 'guns', ...why('guns') }] : []),
    ...(isUncovered ? [{ role: 'short', ...why('short') }] : []),
  ];
}

/** What may still be bought: points of threat, units, and ranges over the objective. */
function openPurse(need, means) {
  const lists = DEFENCES[means.family];
  const groups = [];
  let { left } = need;
  let room = MAX_GROUND_UNITS - need.units - (need.extras.friendly ? FRIENDS_UNITS : 0);
  let covering = need.covering.length;
  let wasShort = false;
  const mostCovering = MAX_COVERING[means.difficulty] + scaleOf(need.aircraft).covering;

  const choose = (ids, highest, most) => {
    for (const id of ids) {
      const choice = bestLevel(id, Math.min(most, left), means, highest, room);
      if (choice) return pay(choice);
      wasShort = wasShort || Boolean(bestLevel(id, Math.min(most, left), means, highest));
    }
    return null;
  };
  const pay = (choice) => {
    left -= choice.points;
    room -= choice.units;
    return choice;
  };
  const leavesWay = (id) => means.resolve(id, 'easy').rangeM + CLEAR_OF_MEDIUM_M < need.baseM;
  const isTooFar = (slot, id) => means.difficulty === 'easy' && slot === 'short' && means.resolve(id, 'easy').rangeM > EASY_RANGE_M;
  // the system that covers a site is another one as long as there is one: the same would fall to the same weapon
  const isTwin = (id) => Boolean(need.defends?.covered) && id === need.template;
  const isFit = (slot, id) => (slot !== 'medium' || leavesWay(id)) && !isTooFar(slot, id);
  const listOf = (slot) => available(lists[kindOfSlot(slot)], means).filter((id) => isFit(slot, id))
    .sort((a, b) => isTwin(a) - isTwin(b));
  const add = (slot, highest, most = left) => {
    if (need.filled.has(slot) || groups.some((g) => g.slot === slot)) return true;
    const choice = choose(listOf(slot), highest, most);
    if (choice) groups.push({ slot, ...choice });
    return Boolean(choice);
  };
  const standsStill = (kind) => !findTemplate(OBJECTIVES[kind][means.family][0], means.tables).layouts[0].moving;
  const isPlaced = (...slots) => groups.some((g) => slots.includes(g.slot));
  return {
    groups, add,
    left: () => left,
    isFull: () => wasShort,
    /** Air defence, as long as the ranges that cross stay few. */
    cover: (slot, highest, most) => {
      if (!need.filled.has(slot) && !isPlaced(slot) && covering < mostCovering && add(slot, highest, most)) covering++;
    },
    /** The points of the cheapest group of a sort; Infinity when none was in service. */
    leastOf: (slot) => Math.min(...listOf(slot).map((id) => means.resolve(id, 'easy').threatPoints)),
    has: (slot) => need.filled.has(slot) || isPlaced(slot),
    hasMissiles: () => isPlaced('medium', 'short'),
    hasAirDefence: () => isPlaced('medium', 'short', 'guns', 'light'),
    isInService: (...slots) => slots.some((slot) => listOf(slot).length),
    payFighters: (most, points) => {
      const count = Array.from({ length: most }, (_, i) => most - i).find((n) => fighterPoints(n) <= Math.min(points, left)) || 0;
      left -= fighterPoints(count);
      return count;
    },
    /** One more objective of the same sort but smaller, or a site of missiles, with guns and a guard of its own. */
    addSecond: (slot, kind, highest) => {
      if (need.filled.has(slot)) return;
      const isPlaceable = kind !== 'given' && kind !== 'samSite' && !OBJECTIVES[kind].onMap && standsStill(kind);
      const { groups: found } = objectiveGroups(isPlaceable ? kind : 'samSite', left * SECOND_SHARE, means, { canSuppress: false });
      const main = choose(found.map((g) => g.templateId), Math.max(0, highest - 1), left * SECOND_SHARE);
      if (!main) return;
      const guard = ['guns', 'close'].map((sort) => ({ sort, choice: choose(listOf(sort), highest, left) }))
        .filter(({ choice }) => choice).map(({ sort, choice }) => ({ slot: sort, ...choice }));
      groups.push({ slot, ...main, guard });
    },
  };
}
