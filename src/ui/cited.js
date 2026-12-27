/** Who names a thing that is about to go away: the trigger, the task or the link, by its name. */
import { t } from './i18n.js';

const SHOWN = 6;

/** « déclencheur « Alarme » », « tâche de « FLT-01 », point 2 ». @param {import('../core/references.js').Reference} reference */
function one({ by, as, index }) {
  const name = by.name || t('cited.number', { id: by.id });
  return as === 'task' && index !== null ? t('cited.task.at', { name, index }) : t(`cited.${as}`, { name });
}

/** What would do nothing any more. @param {import('../core/references.js').Reference[]} references */
export function citedText(references) {
  const all = [...new Set(references.filter(({ breaks }) => breaks).map(one))], more = all.length - SHOWN;
  const list = [...all.slice(0, SHOWN), ...(more > 0 ? [t('cited.more', { n: more })] : [])].join(' ; ');
  return t('delete.named.text', { list });
}
