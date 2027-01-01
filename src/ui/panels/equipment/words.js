/** The words for what a group is told: a task is a sentence, with what it is about; an option has its name and its values. */
import { COMMANDS, JOBS } from '../../../core/jobs.js';
import { clock, groupById, groupOfUnit } from '../../../core/views.js';
import { loadTables } from '../../../core/tables.js';
import { hasText, t } from '../../i18n.js';
import { baseTitle } from '../../names.js';
import { toMgrs } from '../../rp.js';
import { groupTitle } from '../../titles.js';
import { distanceText, heightText } from '../../units.js';
import { anyTypeName, firstText, hourText, number } from '../../words.js';

/** Those that real missions hold as we write them, or that DCS was seen to do; the others come from the files of the DCS editor. */
const SEEN = ['orbit', 'hold', 'cap', 'cas', 'sead', 'tanker', 'awacs', 'fac', 'setFrequency', 'tacan', 'switchWaypoint', 'engageGroup',
  'attackGroup', 'attackUnit', 'attackScenery', 'bombPoint', 'engageInZone', 'escort', 'follow', 'land', 'refuel', 'pickUp', 'dropOff',
  'waitForTransport', 'fireAtPoint'];
export const isSeen = job => SEEN.includes(job);

export const optionText = option => t(`conduct.${option}`);

export function optionValueText(option, value) {
  if (typeof value === 'boolean') return t(value ? 'kit.yes' : 'kit.no');
  const key = `conduct.${option}.${value}`;
  return hasText(key) ? t(key) : typeof value === 'number' ? number(value) : t('conduct.kept', { value: String(value) });
}

/** What a group is called in a list and in a sentence. */
export const groupName = (state, id) => {
  const group = groupById(state, id);
  return group ? groupTitle(group) : t('task.gone');
};

/** « T-55 n° 2, Chars ». */
export function unitName(state, id) {
  const group = groupOfUnit(state, id), place = group?.units.findIndex(unit => unit.id === id);
  return group ? t('task.unit', { type: anyTypeName(group.units[place].type), n: place + 1, group: groupTitle(group) }) : t('task.gone');
}

export const airbaseName = (state, id) => {
  const name = loadTables().theatres.theatres[state.theatre]?.airports[id];
  return name === undefined ? t('task.airbase', { id }) : baseTitle(name);
};

export const targetsText = kinds => kinds.map(kind => (hasText(`contact.${kind}`) ? t(`contact.${kind}`) : kind)).join(', ');

export const pointName = ({ route }, index) => route[index]?.name || (index ? t('route.point', { index }) : t('route.start'));

export const minutesText = seconds => t('task.minutes', { minutes: Math.round(seconds / 6) / 10 });

/** What the sentence of a task names. */
function named(state, group, { params: p }, placeOf) {
  return {
    target: p.targetId !== undefined ? groupName(state, p.targetId) : p.unitId !== undefined ? unitName(state, p.unitId)
      : p.airbaseId !== undefined ? airbaseName(state, p.airbaseId) : (p.groupIds ?? []).map(id => groupName(state, id)).join(', '),
    place: p.pos ? placeOf(p.pos) : '',
    height: p.altM === undefined ? '' : heightText(p.altM),
    distance: p.radiusM === undefined ? '' : distanceText(p.radiusM),
    kinds: targetsText(p.targets ?? []),
    mhz: p.mhz ?? '', modulation: p.modulation ?? '',
    channel: `${p.channel ?? ''}${p.band ?? ''}`,
    to: p.toIndex === undefined ? '' : pointName(group, p.toIndex),
  };
}

/**
 * « Escorter FLT-02 »; an option by its name and its value; what we do not know by its name in DCS. `placeOf`: how a point is written.
 * @returns {string}
 */
export function sentenceOf(state, group, entry, placeOf = toMgrs) {
  if (entry.option) return `${optionText(entry.option)}: ${optionValueText(entry.option, entry.value)}`;
  if (!entry.task) return unknownText(entry.dcs);
  const key = [`job.${entry.task}.${entry.params.pattern}`, `job.${entry.task}`].find(hasText);
  return t(key, named(state, group, entry, placeOf));
}

/** What we do not write: an option is a number in the file, and only some of them have a name here. */
function unknownText(dcs) {
  const [, number] = /^Option (.+)$/.exec(dcs) ?? [];
  return number ? firstText([`task.dcs.${number}`, 'task.dcs.other'], { number }) : t('task.unknown', { name: dcs });
}

/**
 * What goes with the sentence: when it starts, when it stops, who put it there, and whether a DCS has ever shown it.
 * @returns {string[]}
 */
export function detailsOf(state, { task, name, auto, enabled, until, when }) {
  return [
    name && t('task.named', { name }),
    until?.atS && t('task.untilHour', { hour: hourText(clock(state).startS + until.atS) }),
    until?.durationS && t('task.during', { time: minutesText(until.durationS) }),
    until?.flag && t('task.untilFlag', { flag: until.flag }),
    task && JOBS[task].endless && !COMMANDS.includes(task) && !Object.keys(until ?? {}).length && t('task.endless'),
    when?.chancePct && t('task.chance', { chance: when.chancePct }),
    when?.flag && t('task.whenFlag', { flag: when.flag }),
    (until?.other || when?.other) && t('task.otherCondition'),
    !enabled && t('task.off'),
    auto && t('task.auto'),
    task && !isSeen(task) && t(task === 'bombRunway' ? 'task.unseen.runway' : 'task.unseen'),
  ].filter(Boolean);
}
