/** How a panel changes the mission: always an operation of the core. */
import { message } from '../kit.js';
import { refusalText, warningText } from '../refusals.js';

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
  sayWarnings(result.warnings);
  return '';
}

/** Runs an operation for a button: the refusal is said at the bottom of the page. @returns {boolean} was it done? */
export function act({ session }, op, input, labelKey) {
  const result = session.run(op, input, labelKey);
  if (result.ok) sayWarnings(result.warnings);
  return result.ok;
}

/** Says the first thing that an operation wants the user to know. @param {{ code: string, params: Object }[]} warnings */
export function sayWarnings([first]) {
  if (first) message(`⚠ ${warningText(first)}`);
}
