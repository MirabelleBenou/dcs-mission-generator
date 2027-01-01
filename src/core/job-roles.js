/**
 * The task of DCS that serves what a flight is told to do. DCS lets several tasks do the same thing, and its editor takes away what is out
 * of place: whoever tells a flight something, on the screen or in the generator, takes the task from here.
 */
import { JOBS, mayDo } from './jobs.js';
import { typeInfo } from './tables.js';
import { speaksAsNato, sparesGround } from './tasks.js';
import { hasCabin } from './transport.js';
import { groupById, groupOfUnit, tasksAt } from './views.js';

/**
 * The tasks that serve a job, the best first, by what it is about: DCS allows more of them, and not one that keeps away from the ground.
 * The others, that only one task can do, need no list.
 */
const SERVE = {
  ground: ['CAS', 'Ground Attack', 'Pinpoint Strike', 'Runway Attack', 'AFAC', 'Antiship Strike', 'SEAD'],
  radar: ['SEAD', 'CAS', 'Ground Attack', 'AFAC'],
  ship: ['Antiship Strike', 'CAS', 'Ground Attack', 'AFAC'],
  air: ['CAP', 'Fighter Sweep', 'Intercept', 'CAS'],
  friend: ['Escort', 'SEAD'],
  troops: ['Transport', 'CAS', 'Ground Attack'],
};
/** What the jobs are about before anybody has shown a target; the second one for a type that has no task for the first. */
const ABOUT = { escort: ['friend'], pickUp: ['troops'], dropOff: ['troops'] },
  FOES = ['ground', 'air'],
  ON_THE_GROUND = ['ground', 'radar', 'ship'],
  ATTACKS = ['attackGroup', 'attackUnit', 'engageGroup'],
  LOCKED_ON_HEAT = /igla|stinger|strela|manpad|avenger|chaparral|linebacker/i;

/** Does this vehicle search or guide with a radar? Missiles that home on heat have a range of sight in our tables too, and none. */
export function hasRadar(tables, type) {
  const family = tables.vehicles.types[type]?.family;
  return family === 'radar' || (family === 'sam' && !LOCKED_ON_HEAT.test(type));
}

/** What this very target is, or null for a place: it says who can deal with it. */
export function targetKind(tables, state, { targetId, unitId }) {
  const group = targetId === undefined ? unitId !== undefined && groupOfUnit(state, unitId) : groupById(state, targetId);
  if (!group) return null;
  if (group.category !== 'vehicle') return { plane: 'air', helicopter: 'air', ship: 'ship', static: 'ground' }[group.category];
  return hasRadar(tables, group.units[0].type) ? 'radar' : 'ground';
}

/** Was the flight told, for the task that it has, to leave the ground alone? That goes away with the task; what somebody chose does not. */
const leavesGround = (state, { id, route }) =>
  route.some((_, index) =>
    tasksAt(state, id, index).some(({ option, value, auto, enabled }) => option === 'noGroundAttack' && value === true && auto && enabled),
  );

/**
 * The task of DCS in which a flight can be told this: null for the one that it has, as long as it lets it be done; undefined when none of
 * its type would do, or when what it needs is not there: a beacon, a cabin, or a country that has forward controllers.
 * @param {{ category: string, type: string, country: string, task: string, sparesGround?: boolean }} flight  `sparesGround`: it is told to
 *   leave the ground alone; when it is not said, as DCS does for its task
 * @param {string} job  one of `JOBS`
 * @param {string | null} [kind]  that of the target, once it is known (`targetKind`)
 */
export function taskServing(tables, { category, type, country, task, ...told }, job, kind = null) {
  const info = typeInfo(tables, category, type),
    { tasks } = JOBS[job];
  if (!JOBS[job].for.includes(category)) return undefined;
  if (JOBS[job].cabin && hasCabin(tables, type) === false) return undefined;
  if (job === 'tacan' && category === 'plane' && !(info?.beacon && info.callsigns === 'tanker')) return undefined;
  if (['fac', 'designate'].includes(job) && !speaksAsNato(tables, country)) return undefined;
  const isAttack = ATTACKS.includes(job),
    about = kind && isAttack ? [kind] : (ABOUT[job] ?? FOES),
    isKept = mayDo(job, category, task);
  const spares = isAttack && isKept && (told.sparesGround ?? sparesGround(category, task));
  if (isKept && !(spares && ON_THE_GROUND.includes(about[0]))) return null;
  const can = (one) => info?.tasks?.includes(one) && mayDo(job, category, one);
  const found = tasks.length === 1 ? tasks.find(can) : about.flatMap((one) => SERVE[one]).find(can);
  return found === task ? null : found;
}

/** The same for a flight of the mission, as its route is. */
export function roleFor(tables, state, group, job, kind = null) {
  const { category, task, country, units } = group;
  return taskServing(tables, { category, type: units[0].type, country, task, sparesGround: leavesGround(state, group) }, job, kind);
}
