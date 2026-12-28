/** What the AI of a flight is told to do once it is there, and the task of DCS that lets it: DCS gives no attack to a transport. */

import { hasRadar, roleFor, taskServing } from '../core/job-roles.js';
import { assignment } from '../core/loadouts.js';
import { taskOf } from '../core/tasks.js';

/**
 * @typedef {object} Deed
 * @property {'attackGroup'|'bombPoint'|'engageGroup'|'escort'|'follow'|'cap'|null} job  as the core names it; `cap` comes with the task of
 *   DCS and is not to be written; null when there is nothing to tell
 * @property {string|null} task  the one of DCS that the flight must take first; null when its own will do
 * @property {string|null} code  what is said when nothing would do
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

/** The jobs that would do, the best first, each with what its target is. */
function wantedOf(tables, { part, category, target }) {
  const isGuided = target?.units?.some((u) => hasRadar(tables, u.type));
  const kind = isGuided ? 'radar' : 'ground';
  const isPlane = category === 'plane';
  if (part === 'cap') return isPlane ? [{ job: 'cap' }] : [];
  // a type that has no such task still flies beside the others, and fights what comes as a patrol does
  if (part === 'escort') return [{ job: 'escort' }, { job: 'follow' }];
  if (part === 'sead') return target ? [{ job: 'engageGroup', kind: 'radar' }] : [];
  if (isPlace(target)) return isPlane ? [{ job: 'bombPoint' }] : [NONE];
  return [{ job: 'attackGroup', kind }, ...(isPlane && !drives(target) ? [{ job: 'bombPoint' }] : [])];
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
  if (!wanted.length || (isAttack(flight) && isUnarmed(tables, type))) return nothing;
  const role = roleOfAi(tables, flight);
  const drawn = group ? null : {
    category, type, country: mission.countryOf(order.side),
    task: assignment(tables, { category, type, role, year: Number(order.date.slice(0, 4)) }).task,
  };
  const serving = ({ job, kind }) => {
    if (job === null) return undefined;
    return group ? roleFor(tables, state, group, job, kind) : taskServing(tables, drawn, job, kind);
  };
  const found = wanted.map((one) => ({ job: one.job, task: serving(one) })).find(({ task }) => task !== undefined);
  if (found || flight.part === 'cap') return { ...nothing, ...found };
  return { ...nothing, code: flight.target && isPlace(flight.target) ? 'AI_CANNOT_STRIKE' : 'AI_CANNOT_ATTACK' };
}
