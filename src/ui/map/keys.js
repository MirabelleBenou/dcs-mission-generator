/** The keyboard, for what is not a mark: Delete takes the chosen thing away, Escape steps back, Enter on the map taps its middle. */
import { remove } from '../actions.js';
import { map, mode, toDcs } from '../rp.js';
import { removePoint } from './tools/choose.js';

/**
 * @param {import('../app.js').App} app
 * @param {(point: { x: number, y: number }) => void} tapGround  what a finger on the ground does
 */
export function listenToKeyboard(app, tapGround) {
  document.addEventListener('keydown', event => {
    if (mode() !== 'edit' || !app.session || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest('input, textarea, select, [contenteditable], [role=dialog], [role=listbox]')) return;
    const { key } = event, onMap = event.target === map().getContainer();
    if (key === 'Escape') stepBack(app.session);
    else if (key === 'Delete' || key === 'Backspace') takeAway(app.session);
    else if (key === 'Enter' && onMap) tapGround(toDcs(map().getCenter()));
    else return;
    event.preventDefault();
  });
}

/** One thing at a time: the tool, the points, what is chosen. */
function stepBack({ selection, tool }) {
  const { name, options } = tool.get();
  if (name !== 'choose') tool.set('choose');
  else if (options.addPoints) tool.set('choose', { addPoints: false });
  else selection.set(null);
}

function takeAway(session) {
  const chosen = session.selection.get();
  if (!chosen || chosen.kind === 'zone') return;
  if (chosen.point) removePoint(session, chosen);
  else remove(session, chosen);
}
