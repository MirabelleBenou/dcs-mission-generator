/**
 * What is drawn by hand on the map belongs to the open mission: it is kept with it, goes away with it, and is undone like the rest. The
 * Route Planner draws, and says so after each change; the mission is what counts.
 */
import { offset } from '../../core/geo.js';
import { f10Drawings } from '../../export/f10.js';
import { drawnLayers, onLayers, showLayers, shownLayers } from '../rp.js';
import { sideOfPlayers } from '../titles.js';

const NONE = [];

/** @param {import('../app.js').App} app */
export function followDrawings(app) {
  let shown = null, before = '';
  const show = () => {
    const drawings = app.store?.state.meta.drawings ?? NONE;
    if (drawings === shown) return;
    shown = drawings;
    showLayers(drawings);
    before = JSON.stringify(drawnLayers());
  };
  onLayers(() => {
    const layers = drawnLayers(), now = JSON.stringify(layers);
    if (!app.store || now === before) return;
    [shown, before] = [layers, now];
    app.session.run('set_drawings', { layers }, 'op.draw');
  });
  app.onChange(what => (what === 'mission' || what === 'state') && show());
  show();
}

/**
 * The places of what is drawn, among the drawings that are seen here and that somebody will see in DCS: a layer that is only there to be
 * looked at may cover a whole theatre.
 * @param {import('../app.js').App} app
 */
export function placesDrawn(app) {
  const { state } = app.store, seen = { ...state, meta: { ...state.meta, drawings: shownLayers() } };
  // what the user drew himself counts before there is a side to see it
  return f10Drawings(seen, { side: sideOfPlayers(app) ?? 'blue' }).drawings.flatMap(({ points, pos, radiusM = 0 }) =>
    points ?? [0, 90, 180, 270].map(deg => offset(pos, deg, radiusM)));
}
