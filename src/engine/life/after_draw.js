/**
 * The life of the bases after a draw. The mission is drawn without any, so that it is the same with it and without; then it is put again
 * around what was drawn, from the same seed.
 */
import { runOperation } from '../../core/ops/registry.js';
import { lifeOf, usualLife } from '../../core/life.js';
import { KINDS_READY, lifeFor, shifted } from './index.js';

/**
 * What is asked of the life by an order, or null: an order that says nothing of it keeps what the mission was asked last, `life: null` is
 * none.
 * @param {{ life?: object|null, seed?: string }} order
 */
export function lifeAsked({ life, seed = '' }, state) {
  if (life === undefined) return lifeOf(state)?.asked ?? null;
  return life && { ...usualLife(KINDS_READY), ...life, seed: life.seed ?? String(seed) };
}

/**
 * A draw with the life that goes with it. `life`: what it told and how much it put, beside what the draw says.
 * @param {{ operations: object[] }} drawn what the draw gave
 */
export function withLife(drawn, order, { state, terrain, tables }) {
  const asked = lifeAsked(order, state);
  if (!asked || !drawn.operations.length) return drawn;
  const after = runOperation({ state, terrain, tables }, 'apply_batch', { label: 'Draw', operations: drawn.operations }).state;
  const { operations, told, count } = lifeFor(asked, { state: after, terrain, tables });
  return { ...drawn, operations: [...drawn.operations, ...shifted(operations, drawn.operations.length)], life: { told, count, asked } };
}
