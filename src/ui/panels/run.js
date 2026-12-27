/** How a panel changes the mission: always an operation of the core. */
import { message } from '../kit.js';
import { refusalText, warningText } from '../refusals.js';

/**
 * Runs an operation for a field that says the refusal itself.
 * @param {import('../app.js').App} app
 * @param {string} op
 * @param {Object} input
 * @param {string} labelKey  the text that undo and redo show
 * @returns {string} the reason of the refusal, or ''
 */
export function tryTo({ store }, op, input, labelKey) {
  const result = store.run(op, input, labelKey);
  if (!result.ok) return refusalText(result.error);
  sayWarnings(result.warnings);
  return '';
}

/** Runs an operation for a button: the refusal is said at the bottom of the page. */
export function act({ session }, op, input, labelKey) {
  const result = session.run(op, input, labelKey);
  if (result.ok) sayWarnings(result.warnings);
}

function sayWarnings([first]) {
  if (first) message(`⚠ ${warningText(first)}`);
}
