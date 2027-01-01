/** What the AI of a flight is told to do once it is there, and the task of DCS that lets it: DCS gives no attack to a transport. */

import { hasRadar, roleFor, taskServing } from '../core/job-roles.js';
import { assignment } from '../core/loadouts.js';
import { huntsGround, taskOf } from '../core/tasks.js';
import { tasksAt } from '../core/views.js';

/**
 * @typedef {object} Deed
 * @property {'attackGroup'|'bombPoint'|'engageGroup'|'escort'|'cap'|null} job  as the core names it; `cap` comes with the task of
 *   DCS and is not to be written; null when there is nothing to tell
 * @property {string|null} task  the one of DCS that the flight must take first; null when its own will do
 * @property {string|null} code  what is said when nothing would do
 * @property {number} [huntIndex]  among the actions of its first point, the free hunt that comes with its task, to be kept near its way
 */

/** Nothing in our tables says that this type may carry a weapon. */
export const isUnarmed = ({ loadouts }, type) => loadouts.unarmed.includes(type);

/** What the AI only knows by its place: a bridge, a building, a runway, and what has no vehicle. */
export function isPlace({ isObjective, group, units = [], template }) {
  if (!isObjective) return false;
  return group ? group.category === 'static' : !template || units.every((u) => u.category === 'static');
}

/** A bomb falls on a place: what drives is no longer there. */
const drives = ({ group, route = [], march, road, advance }) => Boolean(march || road || advance) || route.length > 1
  || (group?.route?.length ?? 0) > 1;

/**
 * The AI goes for a group with the task of close support, and for a place with that of a strike: DCS gives nothing else to each. A plane
 * that attacks takes the one that its target asks for, when its type has it.
 */
export function roleOfAi(tables, { type, category, part, role, target }) {
  if (category !== 'plane' || !isAttack({ part }) || role === 'sead') return role;
  const wanted = isPlace(target) ? 'strike' : 'cas';
  return taskOf(tables, category, type, wanted) ? wanted : role;
}

/** Helicopters have nothing against a bridge or a runway. */
const NONE = { job: null };
const isAttack = ({ part }) => part === 'main' || part === 'attack';

/** The jobs that would do, the best first, each with what its target is. Who carries men is told where he takes them, and nothing of a target. */
function wantedOf(tables, { part, category, target, lift }) {
  if (lift) return [{ job: 'pickUp' }];
  const isGuided = target?.units?.some((u) => hasRadar(tables, u.type));
  const kind = isGuided ? 'radar' : 'ground';
  const isPlane = category === 'plane';
  if (part === 'cap') return isPlane ? [{ job: 'cap' }] : [];
  if (part === 'escort') return [{ job: 'escort' }];
  if (part === 'sead') return target ? [{ job: 'engageGroup', kind: 'radar' }] : [];
  if (isPlace(target)) return isPlane ? [{ job: 'bombPoint' }] : [NONE];
  return [{ job: 'attackGroup', kind }, ...(isPlane && !drives(target) ? [{ job: 'bombPoint' }] : [])];
}

/** The free hunt of the task that a flight will have: DCS gives it first, unless somebody wrote his own, which is his. */
function huntOf(state, group, task) {
  const own = group ? tasksAt(state, group.id, 0).findIndex((entry) => entry.task === 'engageTargets') : -1;
  const isTheirs = own >= 0 && tasksAt(state, group.id, 0)[own].auto !== true;
  return huntsGround(task) && !isTheirs ? { huntIndex: Math.max(0, own) } : {};
}

/**
 * @param {import('./world.js').World} world
 * @param {object} flight one of a team that the AI flies, with its part and its target
 * @returns {Deed}
 */
export function deedOf({ tables, state, mission, order }, flight) {
  const { group, type, category } = flight;
  const nothing = { job: null, task: null, code: null };
  const wanted = wantedOf(tables, flight);
  // that it carries nothing has been said
  if (!wanted.length || (isAttack(flight) && !flight.lift && isUnarmed(tables, type))) return nothing;
  const role = roleOfAi(tables, flight);
  const drawn = group ? null : {
    category, type, country: mission.countryOf(order.side),
    task: assignment(tables, { category, type, role, year: Number(order.date.slice(0, 4)), anyYear: flight.isEarly }).task,
  };
  const serving = ({ job, kind }) => {
    if (job === null) return undefined;
    return group ? roleFor(tables, state, group, job, kind) : taskServing(tables, drawn, job, kind);
  };
  const found = wanted.map((one) => ({ job: one.job, task: serving(one) })).find(({ task }) => task !== undefined);
  if (found?.job === 'attackGroup') return { ...nothing, ...found, ...huntOf(state, group, found.task ?? (group ?? drawn).task) };
  if (found || flight.part === 'cap') return { ...nothing, ...found };
  return { ...nothing, code: flight.target && isPlace(flight.target) ? 'AI_CANNOT_STRIKE' : 'AI_CANNOT_ATTACK' };
}
