/**
 * Who a layer drawn by hand is for, once and for all: it is written in the layer when it is born, so that no other choice, nor the flights
 * that come later, can send it to the other side.
 */
import { groups } from '../core/views.js';
import { withMeta } from '../core/state.js';
import { sideOfPlayers } from './titles.js';

const SIDES = ['blue', 'red'];
const DRAWN = 'drawn';

/**
 * The side of a layer that is born now: that of the players, when there is only one. Null when both sides play, or when nothing tells: the
 * user has to say it, and until then it is for nobody.
 * @param {import('./app.js').App} app
 * @returns {'blue' | 'red' | null}
 */
export function onlySideOfPlayers(app) {
  const played = SIDES.filter(side => groups(app.store.state).some(group => group.side === side && group.players));
  if (played.length) return played.length === 1 ? played[0] : null;
  return sideOfPlayers(app) ?? null;
}

/**
 * The mission with a side in each of its layers: before 0.3 they had none. What came with a file, or was hidden, waits for a choice.
 * @param {import('../core/state.js').State} state
 * @param {'blue' | 'red' | null} side
 */
export function withLayerSides(state, side) {
  const { drawings } = state.meta;
  if (drawings.every(layer => layer.to !== undefined)) return state;
  const usual = ({ source, visible }) => (source?.kind === DRAWN && visible !== false ? side : null);
  return withMeta(state, { drawings: drawings.map(layer => (layer.to === undefined ? { ...layer, to: usual(layer) } : layer)) });
}

/** The layers as the page has them now, each with the side that it had, or with that of a layer that is born. */
export function sidedLayers(app, layers) {
  const old = new Map(app.store.state.meta.drawings.map(({ id, to }) => [id, to ?? null]));
  return layers.map(layer => ({ ...layer, to: old.has(layer.id) ? old.get(layer.id) : onlySideOfPlayers(app) }));
}
