/**
 * Who a layer drawn by hand is for, once and for all: it is written in the layer when it is born, so that no other choice, nor the flights
 * that come later, can send it to the other side.
 */
import { VIEWERS_OF_LAYER } from '../core/meta.js';
import { withMeta } from '../core/state.js';
import { groups } from '../core/views.js';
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
 * The mission with a side in each of its layers: before 0.3 they had none. What came with a file, or was hidden, waits for a choice. A file
 * that somebody changed by hand never opens a layer: a side that means nothing is nobody, and of two layers with the same name for the
 * page, the choice holds for both, so the narrower one does.
 * @param {import('../core/state.js').State} state
 * @param {'blue' | 'red' | null} side
 */
export function withLayerSides(state, side) {
  const { drawings } = state.meta, sides = new Map();
  for (const layer of drawings) {
    const own = sideIn(layer, side);
    sides.set(layer.id, sides.has(layer.id) ? narrower(sides.get(layer.id), own) : own);
  }
  if (drawings.every(({ id, to }) => to === sides.get(id))) return state;
  return withMeta(state, { drawings: drawings.map(layer => ({ ...layer, to: sides.get(layer.id) })) });
}

function sideIn({ to, source, visible }, side) {
  if (to === undefined) return source?.kind === DRAWN && visible !== false ? side : null;
  return to === null || VIEWERS_OF_LAYER.includes(to) ? to : 'nobody';
}

function narrower(one, other) {
  if (one === other || other === 'all') return one;
  if (one === 'all') return other;
  return one === null || other === null ? null : 'nobody';
}

/**
 * The layers as the page has them now, each with the side that it had. One that is born has that of the layer that it is a copy of
 * (`copied`, its id), else the one of a new layer.
 */
export function sidedLayers(app, layers, copied = null) {
  const old = new Map(app.store.state.meta.drawings.map(({ id, to }) => [id, to ?? null]));
  const born = () => (old.has(copied) ? old.get(copied) : onlySideOfPlayers(app));
  return layers.map(layer => ({ ...layer, to: old.has(layer.id) ? old.get(layer.id) : born() }));
}
