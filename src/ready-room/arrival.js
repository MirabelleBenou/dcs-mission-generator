/** What to offer when the page is opened for a planned session: a work in progress is never replaced without a question. */
import { isSame } from './address.js';

/**
 * @template {{ event?: import('./address.js').Session | null }} Kept
 * @param {import('./address.js').Session} session
 * @param {{ open: { event: import('./address.js').Session | null } | null, kept: Kept[], myWork: { id: string } | null }} here
 *   `open`: the mission on the screen; `kept`: those of this device; `myWork`: what the user has handed in already
 * @returns {{ choices: ('missionPlan'|'resume'|'attach'|'new')[], resumed?: Kept }}   nothing to choose: the session is already that of the
 *   open mission, or there is nothing in progress and what is empty can be filled
 */
export function arrivalAt(session, { open, kept, myWork }) {
  if (isSame(open?.event, session)) return { choices: [] };
  const resumed = kept.find(({ event }) => isSame(event, session));
  const first = [myWork && 'missionPlan', resumed && 'resume', open && 'attach'].filter(Boolean);
  return first.length ? { choices: [...first, 'new'], resumed } : { choices: [] };
}
