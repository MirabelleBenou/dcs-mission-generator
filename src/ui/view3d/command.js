/** « See in 3D »: the command on the map that opens the view around what is chosen, or around the middle of the map. */
import { map, onLanguage, onMode, onTheme, toDcs } from '../rp.js';
import { View } from './view.js';

/**
 * @param {import('../app.js').App} app @param {(point: { x: number, y: number }) => void} tapGround  what a finger on the ground does
 * @returns {import('../shell.js').Command}
 */
export function view3d(app, tapGround) {
  let view = null;
  const run = () => {
    const chosen = app.session.selection.get();
    view = new View(app, tapGround, () => {
      view = null;
      app.setView3d(false);
      document.querySelector('.mg-commands [name=view3d]')?.focus({ preventScroll: true });
    });
    app.setView3d(true);
    view.open((chosen && view.spotOf(chosen)) || toDcs(map().getCenter()));
  };
  app.onChange(what => {
    if (what === 'mission') view?.close();
    if (what === 'terrain') view?.reload();
  });
  onMode(() => view?.followMode());
  onTheme(() => view?.dress());
  onLanguage(() => queueMicrotask(() => view?.write()));               // the page takes the new language in the same instant
  return { id: 'view3d', icon: 'view3d', run, shows: () => app.store !== null };
}
