/** What the tests of the generator share: orders, a blank mission, and a batch applied through the core. */
import { blankMission } from '../../../src/core/blank.js';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { draw } from '../../../src/engine/draw.js';

export const tables = loadTables();
export const DATES = { coldWar: '1985-06-15', modern: '2008-05-12' };

/** An order with a value everywhere; the test says what matters to it. */
export function orderWith(changes = {}) {
  const period = changes.period || 'coldWar';
  return {
    genre: 'strike', period, date: DATES[period], startS: 28800, side: 'blue', sessionMin: 120, difficulty: 'normal', seed: 'S1',
    ...changes,
    players: { flights: [{ type: 'Mi-24P', count: 4 }], ...changes.players },
    objective: { kind: 'any', ...changes.objective },
    extras: { fighters: false, patrols: false, friendly: false, ...changes.extras },
  };
}

export const blank = () => blankMission(tables);

/** Runs operations on a state, all or nothing, and gives the new state. Fails the test if the core refuses. */
export function apply(state, operations, terrain) {
  const store = createStore(state, { terrain, tables });
  const done = store.run('apply_batch', { label: 'draw', operations }, 'draw');
  if (!done.ok) throw new Error(`the core refused the batch: ${JSON.stringify(done.error)}`);
  return store.state;
}

/** Draws and applies: { result, before, after }. */
export function play(order, terrain, before = blank(), tries) {
  const result = draw(order, { terrain, state: before, tables, tries });
  return { result, before, after: apply(before, result.operations, terrain) };
}
