/** What the tests of the generator share: orders, a blank mission, a batch applied through the core, and the mission judged. */
import assert from 'node:assert/strict';
import { blankMission } from '../../../src/core/blank.js';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { judge } from './judge.js';
import { judgeCrews } from './judge_crews.js';
import { judgeFront } from './judge_front.js';
import { judgeGenre } from './judge_genres.js';
import { judgeJoint } from './judge_joint.js';
import { judgeSupport } from './judge_support.js';
import { judgeTransport } from './judge_transport.js';

export const tables = loadTables();
export const THEATRE = process.env.MG_THEATRE || 'Syria';
export const DATES = { coldWar: '1985-06-15', modern: '2008-05-12' };
export const EVERYTHING = { fighters: true, patrols: true, friendly: true };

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

const BLANK = blankMission(tables, { theatre: THEATRE });
/** A state never changes, so one blank mission serves everybody. */
export const blank = () => BLANK;

/** Runs operations on a state, all or nothing, and gives the new state. Fails if the core refuses one. */
export function apply(state, operations, terrain) {
  const store = createStore(state, { terrain, tables });
  const done = store.run('apply_batch', { label: 'test', operations }, 'test');
  assert.ok(done.ok, `the core refused the batch: ${JSON.stringify(done.error)}`);
  return store.state;
}

/** Draws, applies and judges: { result, before, after }. Without a mission, `after` is `before`. */
export function play(order, terrain, before = blank(), tries = {}) {
  const result = draw(order, { terrain, state: before, tables, tries });
  if (!result.summary) return { result, before, after: before };
  const after = apply(before, result.operations, terrain);
  assert.deepEqual(judged({ before, after }, order, result, terrain), [], JSON.stringify(order));
  return { result, before, after };
}

/**
 * The first mission, in the order of the draws, that has the situation that a test starts from: { order, result, before, after }.
 * @param {(i: number) => object} orderOf the order of each draw
 * @param {(mission: object) => boolean} hasIt what the mission has as the test starts, and never what the test asks of it
 */
export function firstMission(orderOf, terrain, hasIt, among = 20) {
  for (let i = 0; i < among; i++) {
    const order = orderOf(i), mission = play(order, terrain);
    if (mission.result.summary && hasIt(mission)) return { order, ...mission };
  }
  throw new Error('no mission of these has what the test starts from');
}

/** What every judge has against a mission that was drawn. */
export const judged = (mission, order, result, terrain) => [judge, judgeGenre, judgeJoint, judgeCrews, judgeSupport, judgeFront,
  judgeTransport]
  .flatMap((reads) => reads(mission, order, result, { terrain, tables }));

/** What stands in a mission, without the ids: two missions that say the same are the same for whoever flies them. */
export function contents(state) {
  const all = groups(state);
  const first = (id) => all.find((g) => g.id === id)?.name; // a set is told by the id of its first group
  return all.map(({ name, side, category, units, route, meta }) => ({
    name, side, category, meta: meta?.set ? { ...meta, set: first(meta.set) } : meta,
    units: units.map(({ type, x, y, headingDeg }) => ({ type, x, y, headingDeg })),
    route: route.map(({ x, y }) => ({ x, y })),
  }));
}

export const named = (state, name) => groups(state).find((g) => g.name === name);
export const inSlot = (state, slot) => groups(state).filter((g) => g.meta && g.meta.slot === slot);
export const withRole = (state, role) => groups(state).filter((g) => g.meta && g.meta.role === role);
