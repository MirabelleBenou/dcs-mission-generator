/** What the view does without, and what a touch does in it: said for a moment, then kept under an « i ». */
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { say } from './card.js';

const READ_MS = 6000;

/**
 * @returns {{ element: HTMLElement, write: (sentences: string[], stays?: boolean) => void, stop: () => void }}  `stays`: it is
 *   not folded
 */
export function createNotes() {
  const told = new Set(), text = el('p', { class: 'mg-3d-notes', role: 'status' });
  let timer = 0, staying = false;
  const show = isShown => {
    clearTimeout(timer);
    text.classList.toggle('mg-3d-folded', !isShown);
    more.setAttribute('aria-expanded', String(isShown));
  };
  const more = button({ label: t('view3d.notes'), icon: 'info', iconOnly: true, name: 'view3d.notes',
    onClick: () => show(text.classList.contains('mg-3d-folded')) });
  const element = el('div', { class: 'mg-3d-about', hidden: true }, more, text);
  return {
    element,
    /** What was told before stays folded. */
    write(sentences, stays = false) {
      const isNew = sentences.some(one => !told.has(one));
      element.hidden = !sentences.length;
      for (const name of ['title', 'aria-label']) more.setAttribute(name, t('view3d.notes'));
      say(text, sentences.join(' '));
      const wasStaying = staying;
      staying = stays;
      if (!isNew && !stays) return void (wasStaying && show(false));
      if (!stays) sentences.forEach(one => told.add(one));
      show(true);
      if (!stays) timer = setTimeout(show, READ_MS, false);
    },
    stop: () => clearTimeout(timer),
  };
}
