/** What things are called on the screen: the mission, its groups, its targets, its objective. */
import { loadTables } from '../core/tables.js';
import { briefing, groupById, groupOfUnit, groups } from '../core/views.js';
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
 * type; otherwise its name.
 */
export function groupTitle({ name, category, meta, units: [first] }) {
  const own = meta?.template && templateName(meta.template);
  const isNamedByType = first && [name, name.replace(/-\d+$/, '')].includes(first.type.replace(/^\./, ''));
  return own || (isNamedByType ? typeName(loadTables(), category, first.type) : name);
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
