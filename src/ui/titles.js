/** What things are called on the screen: the mission, its groups, its targets, its objective. */
import { loadTables } from '../core/tables.js';
import { standsFor } from '../core/triggers/arrivals.js';
import { briefing, groupById, groupOfUnit, groups } from '../core/views.js';
import { t } from './i18n.js';
import { localName, targetName, typeName } from './names.js';

/** The title that the briefing gives, or the name of the file it comes from; '' for a mission without a name.
 * @param {import('./app.js').App} app */
export const titleOf = ({ store, work }) => briefing(store.state).title.trim() || work.fileName;

/** The name of a template, or null. @param {string} id */
export function templateName(id) {
  const { templates, sites } = loadTables().templates;
  const name = [...templates, ...sites].find(template => template.id === id)?.name;
  return name ? localName(name) : null;
}

/**
 * What a group is: « Section SA-8 » when it comes from a template, « Centre de commandement » when it still has the name that DCS gives its
 * type; « HOM-1, à la dépose » for the men who appear where those get off; otherwise its name.
 */
export function groupTitle(group) {
  const source = standsFor(group);
  if (source) return t('carry.atDrop', { name: groupTitle(asNamed(group, source)) });
  if (group.meta?.slot === 'friends') return t('list.ourTroops');
  const { name, category, meta, units: [first] } = group, own = meta?.template && templateName(meta.template);
  return own || (isNamedByType(group) ? typeName(loadTables(), category, first.type) : name);
}

/** The same group under the name of the one that it stands for. */
const asNamed = (group, name) => ({ ...group, name, lateActivation: false });

const isNamedByType = ({ name, units: [first] }) => first && [name, name.replace(/-\d+$/, '')].includes(first.type.replace(/^\./, ''));

/**
 * What a line says after the title of a group: its name, or only its number when DCS named it by its type; '' when that says no more.
 * @param {{ isOneOf?: boolean }} [among]  `isOneOf`: there are others of this title, so the first one has its number too
 */
export function nameAfterTitle(group, { isOneOf = false } = {}) {
  const source = standsFor(group);
  if (source) return nameAfterTitle(asNamed(group, source), { isOneOf });
  if (!isNamedByType(group)) return groupTitle(group) === group.name ? '' : group.name;
  // the first one has no number in the file, and the second one is its « -1 »
  const [, number] = /-(\d+)$/.exec(group.name.slice(group.units[0].type.replace(/^\./, '').length)) ?? [];
  return number || isOneOf ? t('cited.number', { id: Number(number ?? 0) + 1 }) : '';
}

/** The name that the field of a group shows: what DCS made of its type is read as on the rest of the screen. */
export function shownName(group) {
  if (!standsFor(group) && !isNamedByType(group)) return group.name;
  return [groupTitle(group), nameAfterTitle(group)].filter(Boolean).join(' ');
}

/** « Piste de Hama », « Pont ». @param {Object} state @param {Object} target  one of `state.meta.targets` */
export const targetTitle = ({ theatre }, target) => targetName(target, loadTables(), theatre);

/**
 * What the mission is about, or null.
 * @returns {{ ref: { kind: string, id: number }, title: string, x: number, y: number } | null}
 */
export function objectiveOf(state) {
  const { objective, targets } = state.meta;
  if (!objective) return null;
  if (objective.group) {
    const group = groupById(state, objective.group);
    return group && { ref: { kind: 'group', id: group.id }, title: groupTitle(group), x: group.x, y: group.y };
  }
  const target = targets.find(({ id }) => id === objective.target);
  return target && { ref: { kind: 'target', id: target.id }, title: targetTitle(state, target), x: target.x, y: target.y };
}

/** The group that a ref is about, its own or that of its unit. @returns {import('../core/views.js').GroupView | undefined} */
export const groupOfRef = (state, { kind, id }) => (kind === 'group' ? groupById(state, id) : kind === 'unit' ? groupOfUnit(state, id)
  : undefined);

/** The side that the files are for: what the user said, that of the players, or the one the generator was told; undefined without any. */
export function sideOfPlayers({ store: { state }, work }) {
  if (work.side) return work.side;
  const seats = { blue: 0, red: 0 };
  for (const { side, players } of groups(state)) if (side in seats) seats[side] += players;
  if (seats.blue !== seats.red) return seats.blue > seats.red ? 'blue' : 'red';
  return state.meta.generator?.order.side;
}
