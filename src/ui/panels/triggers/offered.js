/** What the generator offers after a draw: two or three sentences that suit it, each with a box to tick. Nothing is written before. */
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { note, section, tick } from '../../kit.js';
import { readOnly } from './new.js';
import { titleOfRecipe } from './words.js';
import { add, proposals } from './write.js';

/**
 * What is only offered never takes the tab down with it: the sentences that are written have to be read, whatever the mission holds.
 * @param {import('../../app.js').App} app @returns {HTMLElement | null}
 */
export function offeredSection(app) {
  try {
    return offeredIn(app);
  } catch (error) {
    console.error(error);
    return null;
  }
}

function offeredIn(app) {
  const offered = proposals(app);
  if (!offered.length) return null;
  return section({ id: 'triggers.offered', title: t('triggers.offered'), summary: String(offered.length), body: [
    note(t('triggers.offered.text')),
    ...offered.map(sentence => tick({ name: `offered.${sentence.recipe}`, value: false, onChange: () => add(app, sentence, { open: false }),
      label: el('span', { class: 'mg-offered' }, el('b', {}, titleOfRecipe(sentence.recipe)),
        el('span', {}, ...readOnly(app.store.state, sentence))) }))] });
}
