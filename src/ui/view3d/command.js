/** « See in 3D »: the command on the map that opens the view around what is chosen, or around the middle of the map. */
import { t } from '../i18n.js';
import { message } from '../kit.js';
import { map, onLanguage, onMode, onTheme, toDcs } from '../rp.js';
import { landmarkOf } from './landmark.js';
import { View } from './view.js';

/** Zoomed out more than this, the middle of the map says nothing of where one wants to look. */
const OVERVIEW_BELOW = 12;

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
      app.setView3d(null);
      document.querySelector('.mg-commands [name=view3d]')?.focus({ preventScroll: true });
    });
    app.setView3d(view.lent);
    const spot = chosen && view.spotOf(chosen), isOverview = map().getZoom() < OVERVIEW_BELOW;
    const landmark = !spot && isOverview ? landmarkOf(app.store.state) : null;
    view.open(spot || (landmark ?? toDcs(map().getCenter())));
    if (!spot && isOverview && !landmark) message(t('view3d.nothing'));
  };
  app.onChange(what => {
    if (what === 'mission' || (what === 'draft' && app.draft)) view?.close();             // it shows the mission, not what is proposed
    if (what === 'terrain') view?.reload();
  });
  onMode(() => view?.followMode());
  onTheme(() => view?.dress());
  onLanguage(() => queueMicrotask(() => view?.write()));               // the page takes the new language in the same instant
  return { id: 'view3d', icon: 'view3d', run, shows: () => app.store !== null };
}
