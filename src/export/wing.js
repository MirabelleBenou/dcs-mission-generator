/**
 * The flights of a side that the AI flies: what each one is there for, read from its tasks and its route. Aircraft that stay parked, and
 * the models that players take a copy of, are not flights.
 *
 * @typedef {'attack' | 'hunt' | 'radars' | 'cover' | 'escort' | 'follow' | 'refuel' | 'watch' | 'guide' | 'carry' | 'look' | 'fly'} Doing
 *   `attack`: something that it was given; `hunt`: what it finds on the ground
 * @typedef {{ groupId?: number, airfieldId?: number, place: { x: number, y: number } | null }} Goal
 * @typedef {{ group: import('../core/views.js').GroupView, doing: Doing, goal: Goal | null, atS: number | null, fromS: number | null,
 *   untilS: number | null }} WingFlight  in seconds from the start of the mission: over its goal, or from when to when it is busy
 */
import { get } from '../core/lua.js';
import { roleOf } from '../core/tasks.js';
import { groupById, groupOfUnit, tasksAt } from '../core/views.js';
import { indexOf } from '../core/walk.js';
import { closestTo } from './legs.js';
import { isAircraft } from './things.js';

/** Closer than this, its route passes over a place. */
const OVER_M = 3000;
const DOING_OF_ROLE = {
  ...{ strike: 'hunt', cas: 'hunt', sead: 'radars', cap: 'cover', intercept: 'cover', escort: 'cover' },
  ...{ afac: 'guide', awacs: 'watch', tanker: 'refuel', transport: 'carry', recon: 'look' },
};
const ofGroup = (group) => (group ? { groupId: group.id, place: { x: group.x, y: group.y } } : null);
/** What each task goes for. */
const GOALS = {
  attackGroup: (state, { targetId }) => ofGroup(groupById(state, targetId)),
  engageGroup: (state, { targetId }) => ofGroup(groupById(state, targetId)),
  attackUnit: (state, { unitId }) => ofGroup(groupOfUnit(state, unitId)),
  attackScenery: (state, { pos }) => ({ place: pos }),
  bombPoint: (state, { pos }) => ({ place: pos }),
  bombRunway: (state, { airbaseId }) => ({ airfieldId: airbaseId, place: null }),
};
const WITH_ANOTHER = ['escort', 'follow'];

/** @param {import('../core/state.js').State} state @param {import('../core/views.js').GroupView[]} ours @returns {WingFlight[]} */
export const wingOf = (state, ours) => ours.filter((group) => isFlown(state, group)).map((group) => flightOf(state, group));

function isFlown(state, group) {
  if (!isAircraft(group) || group.players || group.dead) return false;
  const { table } = indexOf(state.docs.mission.root).groups.get(group.id),
    isKept = ['uncontrolled', 'dynSpawnTemplate'].some((key) => get(table, key) === true);
  return !isKept && (group.route.length > 1 || group.route[0]?.type === 'turningPoint');
}

function flightOf(state, group) {
  const { id, route, task } = group,
    told = route.flatMap((point, index) => (point.tasks ? tasksAt(state, id, index).map((entry) => ({ ...entry, index })) : [])),
    does = (test) => told.find((entry) => entry.enabled && test(entry));
  const strikes = does((entry) => entry.task in GOALS),
    goal = strikes ? GOALS[strikes.task](state, strikes.params) : null,
    escorts = !strikes && does((entry) => WITH_ANOTHER.includes(entry.task)),
    turns = does((entry) => entry.task === 'orbit');
  const busy = strikes ?? (escorts || turns),
    fromS = busy?.index ? route[busy.index].etaS || null : null;
  return {
    group,
    doing: strikes ? 'attack' : escorts ? escorts.task : (DOING_OF_ROLE[roleOf(task)] ?? 'fly'),
    goal: escorts ? ofGroup(groupById(state, escorts.params.targetId)) : goal,
    atS: goal?.place ? hourOver(route, goal.place) : null,
    fromS,
    untilS: busy === turns && turns ? endOf(turns.until, fromS) : null,
  };
}

/** The hour at which a route passes over a place, or null when it does not, or has no hours. */
export function hourOver(route, place) {
  const { awayM, etaS } = closestTo(route, place);
  return awayM < OVER_M && etaS > 0 ? etaS : null;
}

const endOf = (until, fromS) => until?.atS ?? (until?.durationS && fromS !== null ? fromS + until.durationS : null);
