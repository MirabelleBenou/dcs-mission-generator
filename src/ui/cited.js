/** Who names a thing that is about to go away: the trigger, the task or the link, by its name. */
import { groupById, tasksAt } from '../core/views.js';
import { t } from './i18n.js';
import { sentenceOf } from './panels/equipment/words.js';

const SHOWN = 6;

/**
 * « déclencheur « Alarme » », « « Escorter FLT-02 » de « FLT-01 », point 2 »: a task is said as in the panel of its group.
 * @param {import('../core/references.js').Reference} reference
 */
function one(state, { by, as, what: dcs, index }) {
  const name = by.name || t('cited.number', { id: by.id }), group = as === 'task' && groupById(state, by.id);
  const entry = group && tasksAt(state, group.id, index).find(task => task.dcs === dcs), what = entry && sentenceOf(state, group, entry);
  const said = what ? t('cited.task.what', { name, what }) : t(`cited.${as}`, { name });
  return index === null ? said : t('cited.at', { said, index });
}

/** What would do nothing any more. @param {Object} state @param {import('../core/references.js').Reference[]} references */
export function citedText(state, references) {
  const all = [...new Set(references.filter(({ breaks }) => breaks).map(reference => one(state, reference)))], more = all.length - SHOWN;
  return [...all.slice(0, SHOWN), ...(more > 0 ? [t('cited.more', { n: more })] : [])].join(' ; ');
}
