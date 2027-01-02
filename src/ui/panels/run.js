/** How a panel changes the mission: always an operation of the core. */
import { message } from '../kit.js';
import { groundText, refusalText, warningText } from '../refusals.js';

/**
 * Runs an operation for a field that says the refusal itself.
 * @param {import('../app.js').App} app
 * @param {string} op
 * @param {Object} input
 * @param {string} labelKey  the text that undo and redo show
 * @param {(error: Object) => string} [refused]  what says the refusal
 * @returns {string} the reason of the refusal, or ''
 */
export function tryTo({ store }, op, input, labelKey, refused = refusalText) {
  const result = store.run(op, input, labelKey);
  if (!result.ok) return refused(result.error);
  sayWarnings(result.warnings, result.unusual);
  return '';
}

/** Runs an operation for a button: the refusal is said at the bottom of the page. @returns {boolean} was it done? */
export function act({ session }, op, input, labelKey) {
  const result = session.run(op, input, labelKey);
  if (result.ok) sayWarnings(result.warnings, result.unusual);
  return result.ok;
}

/**
 * Says what is unusual about the ground, and the first thing that an operation wants the user to know.
 * @param {{ code: string, params: Object }[]} warnings @param {Parameters<typeof groundText>[0] | null} [unusual]
 */
export function sayWarnings([first], unusual = null) {
  const said = [unusual && groundText(unusual), first && `⚠ ${warningText(first)}`].filter(Boolean);
  if (said.length) message(said.join(' '));
}
