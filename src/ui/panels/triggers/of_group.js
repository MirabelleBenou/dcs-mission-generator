/** In the settings of a group: the sentences that speak of it, and « Le faire apparaître quand… ». */
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, note, section } from '../../kit.js';
import { openNew, readOnly } from './new.js';
import { openById } from './sentence.js';
import { listed } from './write.js';
import { titleOfRecipe } from './words.js';

const names = ({ values, groupIds }, id) => groupIds.includes(id) || Object.entries(values).some(([field, value]) => (
  field.endsWith('Id') ? value === id : Array.isArray(value) ? value.includes(id) : value?.kind === 'group' && value.id === id));

/** Does a sentence make this group appear, when it is there from the start? */
export const isMissed = (app, { id, lateActivation }) => !lateActivation
  && listed(app).sentences.some(({ values }) => values.spawnId === id);

/** @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group */
export function triggersOfGroup(app, group) {
  const about = listed(app).sentences.filter(sentence => names(sentence, group.id)), isCalled = about.some(({ values, groupIds }) =>
    values.spawnId === group.id || groupIds.includes(group.id));
  return section({ id: 'group.triggers', title: t('tab.triggers'), open: false,
    summary: about.length ? about.map(({ recipe }) => titleOfRecipe(recipe)).join(', ') : t('group.triggers.none'), body: [
      about.some(({ groupIds }) => groupIds.includes(group.id)) && note(t('carry.arrival')),
      ...about.map(sentence => el('button', { type: 'button', class: 'mg-recipe', name: `group.trigger.${sentence.id}`,
        onclick: () => openById(app, sentence.id) }, el('b', {}, titleOfRecipe(sentence.recipe)),
      el('span', {}, ...readOnly(app.store.state, sentence)))),
      !isCalled && !group.players && group.category !== 'static' && button({ label: t('group.triggers.call'), icon: 'triggers',
        name: 'group.triggers.call', onClick: () => openNew(app, { calls: group.id }) }),
    ].filter(Boolean) });
}
