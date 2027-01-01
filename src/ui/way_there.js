/**
 * The way to the objective, for every place of the page that says it: one way has one length, from the flight as it stands to the objective
 * as it is met.
 */
import { distance } from '../core/geo.js';
import { isAircraft } from '../core/kinds.js';
import { roadLegs } from '../core/route.js';
import { timesOf, wayLengthM } from '../core/session.js';
import { loadTables } from '../core/tables.js';
import { teamOf } from '../core/team.js';
import { groups, tasksAt } from '../core/views.js';
import { storyOf } from '../export/story.js';
import { objectiveOf } from './titles.js';
import { reasonsNow } from './why.js';

export /** What the last draw says of the mission, as long as nobody moved what it is about; or null. */
const toldBy = (state, all) => (state.meta.generator ? storyOf(state, all, state.meta.generator.order?.side ?? 'blue') : null);

/** The objective, there where it is met: a column is met on its way, and what is near it is near that place, not near its start. */
export function whereMet(state, all, story = toldBy(state, all)) {
  const objective = objectiveOf(state);
  return objective && { ...objective, ...story?.place };
}

/**
 * From the first flight of players over the objective, else the first one, to the objective: how far, in how long once on its way there (or
 * null), and from which airfield.
 */
export function wayThere(state, all, objective) {
  const team = teamOf(state, all), main = team?.members.find(({ group, isMain }) => group.players && isMain)?.group;
  const first = main ?? all.find(({ players }) => players > 0);
  if (!objective || !first) return null;
  const there = first.route.findIndex(point => distance(point, objective) < 3000);
  // a flight that does not go there has a zone of its own, where it turns: the time is to it
  const zone = there < 0 ? first.route.findIndex((_, i) => i > 0 && tasksAt(state, first.id, i).some(({ task }) => task === 'orbit')) : -1;
  // one that strikes from afar: to where it fires from
  const to = there < 0 && zone < 0 ? firingPoint(state, first, objective) : Math.max(there, zone);
  return { distanceM: distance(first, objective), isZone: zone > 0, minutes: to > 0 ? timesOf(first.route.slice(0, to + 1)).flownMin : null,
    base: loadTables().theatres.theatres[state.theatre]?.airports[first.route[0]?.airbaseId] };
}

/** A point of attack this close to the objective is one that fires at it. */
const FIRES_WITHIN_M = 40000;
const STRIKES = ['attackGroup', 'attackUnit', 'attackScenery', 'bombPoint', 'bombRunway', 'fireAtPoint', 'engageGroup',
  'engageInZone', 'engageTargets'];

/** The first point where a flight attacks, else its closest one to the objective; -1 when neither is within reach of it. */
function firingPoint(state, { id, route }, objective) {
  const near = i => distance(route[i], objective) <= FIRES_WITHIN_M, points = route.map((_, i) => i).slice(1).filter(near);
  const armed = points.find(i => tasksAt(state, id, i).some(({ task }) => STRIKES.includes(task)));
  return armed ?? points.sort((a, b) => distance(route[a], objective) - distance(route[b], objective))[0] ?? -1;
}

/** The draw counted from the middle of the airfield, before anything was placed: on the screen, one way has one length. */
export const asFlown = (reason, way) => (reason.code === 'FLIGHT_FROM_BASE' && way?.base === reason.params.base
  ? { ...reason, params: { ...reason.params, distanceM: way.distanceM, minutes: way.minutes ?? reason.params.minutes } } : reason);

/**
 * The length of the way of a group: on its roads where it follows them; that of a flight is counted as the checks and the draw count it,
 * from the middle of its airfield.
 */
export const routeLengthM = ({ category, route }, terrain) => (isAircraft(category) ? wayLengthM(route)
  : roadLegs(route, terrain).reduce((sum, { lengthM }) => sum + lengthM, 0));

/** Whom a flight is the support of comes first: by the name that this one has now. */
function servesOf(state, { id }) {
  const { role, served } = teamOf(state, groups(state))?.members.find(({ group }) => group.id === id) ?? {};
  return served ? [{ code: 'SERVES', params: { role, name: served.name }, old: false }] : [];
}

/** Why a group is there, with the way as the list says it. @param {import('../core/store.js').Store} store */
export function reasonsOf(store, group) {
  const { state } = store, reasons = [...servesOf(state, group), ...reasonsNow(store, group, group.meta.why)];
  if (!reasons.some(({ code }) => code === 'FLIGHT_FROM_BASE')) return reasons;
  const all = groups(state), way = wayThere(state, all, whereMet(state, all));
  return reasons.map(reason => asFlown(reason, way));
}
