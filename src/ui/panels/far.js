/** What the draw says of a way that no session holds, and how to make it fit: before all the rest, in the list and in a flight. */
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { drawnText } from '../why.js';

/**
 * It is said for as long as the checks agree.
 * @param {Object} state @param {() => Object[]} checksNow  asked only when the draw said so: on a large mission they take a while
 */
export function stillTooFar({ meta: { generator } }, checksNow) {
  const far = generator?.refused?.find(({ code }) => code === 'TOO_FAR_FOR_SESSION');
  return far && checksNow().some(({ code, state }) => code === 'TOO_FAR' && state === 'toSee') ? far : null;
}

/** What the draw said of a forward pad, when no base will do: it goes with the way that is too far, and nowhere else. */
export const isPad = ({ code }) => code === 'FARP_POSSIBLE';

/** The sentence, with the way out that is one touch away. @param {import('./order.js').Generator} generator */
export function farNotice({ meta: { generator: { refused } } }, far, generator) {
  const pad = refused.find(isPad);
  return el('div', { class: 'mg-notice mg-far', role: 'note' }, drawnText(far, pad),
    pad && el('div', { class: 'mg-row' }, button({ label: t('draw.placePad'), icon: 'plus', name: 'draw.placePad',
      onClick: generator.fromPad })));
}
