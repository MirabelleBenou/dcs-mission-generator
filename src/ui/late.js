/** A flight that a gesture has made late for its team is said at once: on a phone, the timeline is in another tab. */
import { teamOf } from '../core/team.js';
import { groups } from '../core/views.js';
import { t } from './i18n.js';

const MINUTE = 60;
const gapOf = (state, id) => teamOf(state, groups(state))?.members.find(({ group }) => group.id === id)?.gapS ?? 0;

let stopLast = () => {};
/**
 * Takes away the message that said a flight late once it no longer is: the others were set by it, in the panel or by the message itself, or
 * its way was put back.
 * @param {import('./session.js').Session} session @param {{ id: number }} flight @param {() => void} takeAway
 */
export function whileLate({ store }, { id }, takeAway) {
  stopLast();
  const stop = store.subscribe(() => {
    if (gapOf(store.state, id) >= MINUTE) return;
    stop();
    takeAway();
  });
  stopLast = stop;
}

/**
 * What to say of a flight after a gesture, or null when it is no later than it was.
 * @param {import('./session.js').Session} session
 * @param {{ id: number, name: string }} flight
 * @param {object} before  the state before the gesture
 * @returns {{ text: string, action: { label: string, run: () => void } } | null}  `action`: sets the others by it
 */
export function lateNews(session, { id, name }, before) {
  const gapS = gapOf(session.store.state, id);
  if (gapS < MINUTE || gapS < gapOf(before, id) + MINUTE) return null;
  return { text: t('timeline.late', { name, minutes: Math.round(gapS / MINUTE) }),
    action: { label: t('timeline.follow', { name }), run: () => session.run('set_team_hour', { groupId: id }, 'op.teamHour') } };
}
