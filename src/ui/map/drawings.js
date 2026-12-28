/**
 * What is drawn by hand on the map belongs to the open mission: it is kept with it, goes away with it, and is undone like the rest. The
 * Route Planner draws, and says so after each change; the mission is what counts.
 */
import { sidedLayers } from '../layer_sides.js';
import { copiedLayer, drawnLayers, onLayers, showLayers } from '../rp.js';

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
    const drawn = drawnLayers(), now = JSON.stringify(drawn);
    if (!app.store || now === before) return;
    const layers = sidedLayers(app, drawn, copiedLayer());             // the Route Planner knows nothing of sides
    [shown, before] = [layers, now];
    app.session.run('set_drawings', { layers }, 'op.draw');
  });
  app.onChange(what => (what === 'mission' || what === 'state') && show());
  show();
}
