/** One step back or forward. The page says which: its word takes the place of the message of what has just been undone. */
import { hasText, t } from './i18n.js';
import { message } from './kit.js';

/** A step by its name: the key of a text, or what the Route Planner calls it. */
export const stepName = label => (label && hasText(label) ? t(label) : label);

function say(key, label) {
  message(t(key, { action: stepName(label) }), { kind: 'done' });
}

/** @param {import('./app.js').App} app */
export function undo({ store }) {
  if (!store?.canUndo) return;
  const label = store.undoLabel;
  store.undo();
  say('undone', label);
}

/** @param {import('./app.js').App} app */
export function redo({ store }) {
  if (!store?.canRedo) return;
  const label = store.redoLabel;
  store.redo();
  say('redone', label);
}

/** The button « Undo » of a message: back to the state before what it tells, whatever was done since; each step can be done again. */
export const undoTo = (store, before) => ({ label: t('undo'), run() {
  let label = '';
  while (store.canUndo && store.state !== before) {
    label = store.undoLabel;
    store.undo();
  }
  if (label) say('undone', label);
} });
