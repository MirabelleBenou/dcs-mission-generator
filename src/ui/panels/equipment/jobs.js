/**
 * What a task needs before it can be given: something to show on the map, or values to start from. The core says who may do what, and
 * refuses the rest.
 */
import { JOBS, mayDo } from '../../../core/jobs.js';
import { typeInfo } from '../../../core/tables.js';
import { speaksAsNato } from '../../../core/tasks.js';
import { objectiveOf } from '../../titles.js';
import { airbaseSides, groupById, groupOfUnit, groups, tasksAt } from '../../../core/views.js';

/** In the list of what can be told, by family. */
export const FAMILIES = {
  strike: ['attackGroup', 'attackUnit', 'attackScenery', 'bombPoint', 'bombRunway', 'fireAtPoint', 'designate'],
  seek: ['cap', 'sweep', 'cas', 'sead', 'antiShip', 'engageGroup', 'engageInZone', 'engageTargets'],
  fly: ['escort', 'follow', 'orbit', 'land', 'refuel', 'hold'],
  help: ['tanker', 'awacs', 'fac', 'tacan', 'setFrequency'],
  troops: ['pickUp', 'dropOff', 'waitForTransport'],
  route: ['switchWaypoint', 'runScript'],
};

/** What the finger shows on the map, by the param that it gives. */
export const ASKED = {
  attackGroup: 'targetId', engageGroup: 'targetId', designate: 'targetId', escort: 'targetId', follow: 'targetId', attackUnit: 'unitId',
  attackScenery: 'pos', bombPoint: 'pos', fireAtPoint: 'pos', land: 'pos', engageInZone: 'pos', bombRunway: 'airbaseId',
  pickUp: 'groupIds', dropOff: 'groupIds',
};

/** Those that a flight does from its start on, whatever it does next; the others are for the last leg before it goes home. */
const FROM_THE_START = ['cap', 'sweep', 'cas', 'sead', 'antiShip', 'engageGroup', 'engageInZone', 'engageTargets', 'escort', 'tanker',
  'awacs', 'fac', 'setFrequency', 'tacan'];
const LANDS = ['land', 'landRefuelRearm'];

/** The point that a new task goes to: the one in hand, or the one where it makes sense. An attack starts from the one before the target. */
export function pointFor({ route }, job, chosen) {
  if (chosen !== null) return chosen;
  if (FROM_THE_START.includes(job)) return 0;
  const last = Math.max(0, route.findLastIndex(({ type }) => !LANDS.includes(type)));
  return FAMILIES.strike.includes(job) && last > 1 ? last - 1 : last;
}

/**
 * The roles that serve a task, the best first, by what it is about: DCS allows more of them, and not one that keeps away from the ground.
 * The others, that only one role can do, need no list.
 */
const SERVE = {
  ground: ['CAS', 'Ground Attack', 'Pinpoint Strike', 'Runway Attack', 'AFAC', 'Antiship Strike', 'SEAD'],
  radar: ['SEAD', 'CAS', 'Ground Attack', 'AFAC'],
  ship: ['Antiship Strike', 'CAS', 'Ground Attack', 'AFAC'],
  air: ['CAP', 'Fighter Sweep', 'Intercept', 'CAS'],
  friend: ['Escort', 'SEAD'],
  troops: ['Transport', 'CAS', 'Ground Attack'],
};
/** What the tasks are about before anybody has shown a target; the second one for a type that has no role for the first. */
const ABOUT = { escort: ['friend'], pickUp: ['troops'], dropOff: ['troops'] },
  FOES = ['ground', 'air'],
  ON_THE_GROUND = ['ground', 'radar', 'ship'],
  LOCKED_ON_HEAT = /igla|stinger|strela|manpad|avenger|chaparral|linebacker/i;

/** What this very target is, or null for a place: it says who can deal with it. */
export function targetKind(tables, state, { targetId, unitId }) {
  const group = targetId === undefined ? unitId !== undefined && groupOfUnit(state, unitId) : groupById(state, targetId);
  if (!group) return null;
  if (group.category !== 'vehicle') return { plane: 'air', helicopter: 'air', ship: 'ship', static: 'ground' }[group.category];
  const [{ type }] = group.units, family = tables.vehicles.types[type]?.family;
  return family === 'radar' || (family === 'sam' && !LOCKED_ON_HEAT.test(type)) ? 'radar' : 'ground';
}

/** Was the flight told, for the role that it has, to leave the ground alone? That goes away with the role; what somebody chose does not. */
const leavesGround = (state, { id, route }) => route.some((_, index) => tasksAt(state, id, index)
  .some(({ option, value, auto, enabled }) => option === 'noGroundAttack' && value === true && auto && enabled));

/**
 * The role in which a group can be told this: null for the one that it has, as long as it lets it be done; undefined when none of its type
 * would do, or when what it needs is not there: a beacon, or a country that has forward controllers.
 * @param {string | null} [kind]  that of the target, once it is known (`targetKind`)
 */
export function roleFor(tables, state, group, job, kind = null) {
  const { category, task, country, units: [{ type }] } = group, info = typeInfo(tables, category, type), { tasks } = JOBS[job];
  if (!JOBS[job].for.includes(category)) return undefined;
  if (job === 'tacan' && category === 'plane' && !(info?.beacon && info.callsigns === 'tanker')) return undefined;
  if (['fac', 'designate'].includes(job) && !speaksAsNato(tables, country)) return undefined;
  const isAttack = ['attackGroup', 'attackUnit', 'engageGroup'].includes(job), about = kind && isAttack ? [kind] : ABOUT[job] ?? FOES;
  const isKept = mayDo(job, category, task), sparesGround = isAttack && isKept && leavesGround(state, group);
  if (isKept && !(sparesGround && ON_THE_GROUND.includes(about[0]))) return null;
  const can = role => info?.tasks?.includes(role) && mayDo(job, category, role);
  const found = tasks.length === 1 ? tasks.find(can) : about.flatMap(one => SERVE[one]).find(can);
  return found === task ? null : found;
}

const TWENTY_MINUTES = 1200, SEEK_M = 20000, ABOVE_ALL_M = 3000, ABOVE_GROUND_M = { plane: 3000, helicopter: 300 };

/**
 * How high a flight turns, in metres above the sea, when its point does not say it: a point on the ground has no height to keep, and nobody
 * can add one that is counted from the ground to a ground that is not known. Nothing when the core finds it by itself.
 */
function orbitHeight({ route, category }, index, terrain) {
  const point = route[index], follows = point.altRef === 'AGL';
  if (point.altM > 0 && (terrain || !follows)) return {};
  const groundM = terrain?.altitudeM(point) ?? null;
  return { altM: groundM === null ? ABOVE_ALL_M : Math.ceil((groundM + ABOVE_GROUND_M[category]) / 50) * 50 };
}

/**
 * The values that a task starts from.
 * @returns {{ params: Object, until?: Object }}  `until`: for what would keep a group for ever before its last point
 */
export function firstValues(group, job, index, terrain) {
  const isLast = index === group.route.length - 1, enemies = group.task === 'CAP' || group.task === 'Fighter Sweep' ? ['air']
    : ['groundUnits'];
  if (job === 'orbit') return { params: { pattern: 'circle', ...orbitHeight(group, index, terrain) }, ...untilOf(job, isLast) };
  const params = {
    engageInZone: { radiusM: SEEK_M, targets: enemies },
    engageTargets: { targets: enemies },
    setFrequency: { mhz: group.frequencyMhz ?? 127.5, modulation: 'AM' },
    tacan: { channel: 31, band: 'X' },
    switchWaypoint: { toIndex: index ? 0 : Math.min(1, group.route.length - 1) },
    runScript: { lua: 'trigger.action.outText("", 10)' },
  }[job] ?? {};
  return { params, ...untilOf(job, isLast) };
}

/**
 * The operations that give a task to a flight, with the role that it takes when its own does not serve; `role` as `roleFor` says it.
 * @returns {{ role: string | null | undefined, index: number, operations: Object[] }}
 */
export function givingOf(tables, { state, terrain }, group, job, target, point = null) {
  const role = roleFor(tables, state, group, job, targetKind(tables, state, target)), index = pointFor(group, job, point);
  const { params, until } = firstValues({ ...group, task: role ?? group.task }, job, index, terrain);
  return { role, index, operations: [
    ...(role ? [{ op: 'set_task', input: { groupId: group.id, task: role } }] : []),
    { op: 'add_task', input: { groupId: group.id, index, task: job, params: { ...params, ...target }, ...(until && { until }) } },
  ] };
}

const untilOf = (job, isLast) => (JOBS[job].endless && !isLast ? { until: { durationS: TWENTY_MINUTES } } : {});

const MOST_SUGGESTED = 3;

/**
 * Whole sentences for this very mission: the objective, the flights of its side, the targets.
 * @param {(job: string, params: Object) => boolean} may
 * @returns {{ job: string, params: Object }[]}
 */
export function suggestions(state, group, may) {
  const { objective, targets } = state.meta, aim = objectiveOf(state)?.ref;
  const foe = objective?.group && groups(state).find(({ id, side }) => id === objective.group && side !== group.side);
  const partners = groups(state).filter(({ id, side, category }) => id !== group.id && side === group.side && category === group.category)
    .sort((a, b) => b.players - a.players).slice(0, MOST_SUGGESTED);
  const target = aim?.kind === 'target' && targets.find(({ id }) => id === aim.id), sides = airbaseSides(state);
  const airfieldId = target?.airfieldId ?? null;              // a bridge, a building: a target without an airfield
  return [
    foe && foe.category !== 'static' && ['attackGroup', 'engageGroup', 'designate'].map(job => ({ job, params: { targetId: foe.id } })),
    foe && foe.category === 'static' && { job: 'attackUnit', params: { unitId: foe.units[0].id } },
    airfieldId !== null && sides[airfieldId] !== group.side && { job: 'bombRunway', params: { airbaseId: airfieldId } },
    target && airfieldId === null && ['attackScenery', 'bombPoint']
      .map(job => ({ job, params: { pos: { x: target.x, y: target.y } } })),
    ['plane', 'helicopter'].includes(group.category) && partners.map(({ id }) => ({ job: 'escort', params: { targetId: id } })),
  ].flat().filter(one => one && may(one.job, one.params));
}
