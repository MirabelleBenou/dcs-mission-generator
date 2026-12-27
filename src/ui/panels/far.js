/** What the draw says of a way that no session holds, and how to make it fit: before all the rest, in the list and in a flight. */
import { el } from '../dom.js';
import { drawnText } from '../why.js';

/** For as long as the checks agree. @param {Object} state @param {Object[]} checks  as checksOf() gives them */
export const stillTooFar = ({ meta: { generator } }, checks) => checks.some(({ code, state }) => code === 'TOO_FAR' && state === 'toSee')
  && generator?.refused?.find(({ code }) => code === 'TOO_FAR_FOR_SESSION');

export const farNotice = far => el('div', { class: 'mg-notice mg-far', role: 'note' }, drawnText(far));
