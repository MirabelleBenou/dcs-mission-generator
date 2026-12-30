/** The keyboard, for what is not a mark: Delete takes the chosen thing away, Escape steps back, Enter on the map taps its middle. */
import { remove } from '../actions.js';
import { stepBack } from '../held.js';
import { map, mode } from '../rp.js';
import { chooseSeveral, removeAll } from '../several.js';
import { removePoint } from './tools/choose.js';

/**
 * @param {import('../app.js').App} app
 * @param {() => void} tapMiddle  what a finger in the middle of the map does
 */
export function listenToKeyboard(app, tapMiddle) {
  document.addEventListener('keydown', event => {
    if (mode() !== 'edit' || !app.session || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest('input, textarea, select, [contenteditable], [role=dialog], [role=listbox]')) return;
    const { key } = event, onMap = event.target === map().getContainer();
    if (key === 'Escape') leave(app.session);
    else if (key === 'Delete' || key === 'Backspace') takeAway(app.session);
    else if (key === 'Enter' && onMap) tapMiddle();
    else return;
    event.preventDefault();
  });
}

/** One thing at a time: the place that is offered, the tool, the points, then one step back in what is in hand. */
export function leave(session) {
  const { selection, many, tool, offer } = session, { name, options } = tool.get();
  if (offer.get()) offer.set(null);
  else if (name !== 'choose') tool.set('choose');
  else if (options.addPoints) tool.set('choose', { addPoints: false });
  else if (many.get().length) many.set([]);
  else if (options.several) chooseSeveral(session, false);
  else selection.set(stepBack(session));
}

function takeAway(session) {
  if (session.many.get().length) return void removeAll(session);
  const chosen = session.selection.get();
  if (!chosen || chosen.kind === 'zone') return undefined;
  return void (chosen.point ? removePoint(session, chosen) : remove(session, chosen));
}
