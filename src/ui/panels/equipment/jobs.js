/**
 * What a task needs before it can be given: something to show on the map, or values to start from. The core says who may do what, and
 * refuses the rest.
 */
import { JOBS, mayDo } from '../../../core/jobs.js';
import { typeInfo } from '../../../core/tables.js';
import { speaksAsNato } from '../../../core/tasks.js';
import { objectiveOf } from '../../titles.js';
import { airbaseSides, groups } from '../../../core/views.js';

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
 * The role in which a group can be told this: null for the one that it has; undefined when none of its type would do, or when what it needs
 * is not there: a beacon, or a country that has forward controllers.
 */
export function roleFor(tables, { category, task, country, units: [{ type }] }, job) {
  const info = typeInfo(tables, category, type);
  if (!JOBS[job].for.includes(category)) return undefined;
  if (job === 'tacan' && category === 'plane' && !(info?.beacon && info.callsigns === 'tanker')) return undefined;
  if (['fac', 'designate'].includes(job) && !speaksAsNato(tables, country)) return undefined;
  return mayDo(job, category, task) ? null : info?.tasks?.find(other => mayDo(job, category, other));
}

const TWENTY_MINUTES = 1200, SEEK_M = 20000, ORBIT_M = { plane: 6000, helicopter: 300 };

/**
 * The values that a task starts from.
 * @returns {{ params: Object, until?: Object }}  `until`: for what would keep a group for ever before its last point
 */
export function firstValues(group, job, index) {
  const isLast = index === group.route.length - 1, enemies = group.task === 'CAP' || group.task === 'Fighter Sweep' ? ['air']
    : ['groundUnits'];
  const params = {
    orbit: { pattern: 'circle', altM: group.route[index].altRef === 'MSL' && group.route[index].altM || ORBIT_M[group.category] },
    engageInZone: { radiusM: SEEK_M, targets: enemies },
    engageTargets: { targets: enemies },
    setFrequency: { mhz: group.frequencyMhz ?? 127.5, modulation: 'AM' },
    tacan: { channel: 31, band: 'X' },
    switchWaypoint: { toIndex: index ? 0 : Math.min(1, group.route.length - 1) },
    runScript: { lua: 'trigger.action.outText("", 10)' },
  }[job] ?? {};
  return { params, ...(JOBS[job].endless && !isLast && { until: { durationS: TWENTY_MINUTES } }) };
}

const MOST_SUGGESTED = 3;

/**
 * Whole sentences for this very mission: the objective, the flights of its side, the targets.
 * @returns {{ job: string, params: Object }[]}
 */
export function suggestions(state, group, may) {
  const { objective, targets } = state.meta, aim = objectiveOf(state)?.ref;
  const foe = objective?.group && groups(state).find(({ id, side }) => id === objective.group && side !== group.side);
  const partners = groups(state).filter(({ id, side, category }) => id !== group.id && side === group.side && category === group.category)
    .sort((a, b) => b.players - a.players).slice(0, MOST_SUGGESTED);
  const target = aim?.kind === 'target' && targets.find(({ id }) => id === aim.id), sides = airbaseSides(state);
  return [
    foe && foe.category !== 'static' && ['attackGroup', 'engageGroup', 'designate'].map(job => ({ job, params: { targetId: foe.id } })),
    foe && foe.category === 'static' && { job: 'attackUnit', params: { unitId: foe.units[0].id } },
    target && target.airfieldId !== undefined && sides[target.airfieldId] !== group.side
      && { job: 'bombRunway', params: { airbaseId: target.airfieldId } },
    target && target.airfieldId === undefined && ['attackScenery', 'bombPoint']
      .map(job => ({ job, params: { pos: { x: target.x, y: target.y } } })),
    ['plane', 'helicopter'].includes(group.category) && partners.map(({ id }) => ({ job: 'escort', params: { targetId: id } })),
  ].flat().filter(one => one && may(one.job));
}
