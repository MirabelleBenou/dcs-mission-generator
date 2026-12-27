/** What things are called on the screen: the mission, its groups, its targets, its objective. */
import { loadTables } from '../core/tables.js';
import { briefing, groupById, groupOfUnit } from '../core/views.js';
import { currentLanguage, t } from './i18n.js';

/** The title that the briefing gives, or the name of the file it comes from; '' for a mission without a name.
 * @param {import('./app.js').App} app */
export const titleOf = ({ store, work }) => briefing(store.state).title.trim() || work.fileName;

/** The name of a template, or null. @param {string} id */
export function templateName(id) {
  const { templates, sites } = loadTables().templates;
  return [...templates, ...sites].find(template => template.id === id)?.name[currentLanguage()] ?? null;
}

/** What a group is, « Section SA-8 », when it comes from a template; otherwise its name. */
export const groupTitle = group => (group.meta?.template && templateName(group.meta.template)) || group.name;

/** « Piste de Hama », « Pont ». @param {Object} state @param {Object} target  one of `state.meta.targets` */
export function targetTitle({ theatre }, { kind, airfieldId }) {
  const airfield = loadTables().theatres.theatres[theatre]?.airports[airfieldId];
  return airfield && kind === 'runway' ? t('target.runwayOf', { airfield }) : t(`target.${kind}`);
}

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
