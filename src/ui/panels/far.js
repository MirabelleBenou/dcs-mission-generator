/** What the draw says of a way that no session holds, and how to make it fit: before all the rest, in the list and in a flight. */
import { el } from '../dom.js';
import { drawnText } from '../why.js';

/**
 * It is said for as long as the checks agree.
 * @param {Object} state @param {() => Object[]} checksNow  asked only when the draw said so: on a large mission they take a while
 */
export function stillTooFar({ meta: { generator } }, checksNow) {
  const far = generator?.refused?.find(({ code }) => code === 'TOO_FAR_FOR_SESSION');
  return far && checksNow().some(({ code, state }) => code === 'TOO_FAR' && state === 'toSee') ? far : null;
}

export const farNotice = far => el('div', { class: 'mg-notice mg-far', role: 'note' }, drawnText(far));
