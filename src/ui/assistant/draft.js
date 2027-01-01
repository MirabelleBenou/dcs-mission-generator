/**
 * The draft that the assistant works on. The mission never hears of it: a draft is a state that came out of the same operations, kept
 * beside that of the store until somebody says « Apply ». Each function gives another draft and leaves the one it was given: going back is
 * keeping the former one. No DOM, so that it runs in Node too.
 *
 * @typedef {Object} Step   one batch that went through: with these, the draft is made again on a mission that has changed since
 * @property {{ op: string, input: object }[]} operations
 * @property {object[]} results    what each operation returned
 * @property {{ code: string, params: object }[]} warnings
 * @property {object} before       the state that it ran on
 * @property {Object} [draw]       when it is a draw: what the generator said of it, and the title that it gave
 * @property {true} [isAim]        it only says what the next draw is about
 * @property {{ index: number, metres: number }[]} [aside]  what stands that far from the place that was asked
 *
 * @typedef {Object} Draft
 * @property {object} base         the mission that it starts from
 * @property {boolean} isFresh     no mission was open: `base` is an empty one
 * @property {object} state        the same with all the steps
 * @property {Step[]} steps
 */
import { heldGroups } from '../../core/locks.js';
import { runOperation } from '../../core/ops/registry.js';
import { Refusal } from '../../core/refusal.js';
import { groupById } from '../../core/views.js';
import { indexOf } from '../../core/walk.js';

/** @returns {Draft} @param {object} state @param {boolean} [isFresh] */
export const draftOn = (state, isFresh = false) => Object.freeze({ base: state, isFresh, state, steps: Object.freeze([]) });

export const isChanged = (draft) => draft.state !== draft.base;

/**
 * Runs something that may be refused. Anything else that is thrown is a fault of ours, and goes on.
 * @template T @param {() => T} run @returns {T | { ok: false, error: { code: string, params: object } }}
 */
export function attempt(run) {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return { ok: false, error: { code: error.code, params: error.params } };
  }
}

/**
 * A batch on the draft: all of it, or nothing.
 * @param {Draft} draft @param {{ terrain: object | null, tables: object }} ctx @param {{ op: string, input: object }[]} operations
 * @param {{ holdsLocked?: boolean, notes?: object }} [how]  `holdsLocked`: nothing of a locked group changes, not even its settings
 * @returns {{ ok: true, draft: Draft, results: object[], warnings: object[] } | { ok: false, error: object }}
 */
export function withBatch(draft, { terrain, tables }, operations, { holdsLocked = true, notes = {} } = {}) {
  return attempt(() => {
    const done = runOperation({ state: draft.state, terrain, tables }, 'apply_batch', { label: 'assistant', operations });
    if (holdsLocked) requireUntouched(draft.state, done.state);
    const step = Object.freeze({ operations, results: done.results, warnings: done.warnings, before: draft.state, ...notes });
    const next = done.state === draft.state ? draft
      : Object.freeze({ ...draft, state: done.state, steps: Object.freeze([...draft.steps, step]) });
    return { ok: true, draft: next, results: done.results, warnings: done.warnings };
  });
}

/** The core keeps a locked group in its place; the assistant leaves all of it alone. Refused: LOCKED, with its name. */
function requireUntouched(before, after) {
  const [was, is] = [before, after].map(({ docs }) => indexOf(docs.mission.root).groups);
  for (const id of heldGroups(before)) {
    if (was.get(id)?.table !== is.get(id)?.table || before.meta.groups[id] !== after.meta.groups[id])
      throw new Refusal('LOCKED', { kind: 'group', id, name: groupById(before, id).name });
  }
}

/**
 * The same steps on a mission that has changed since: what was proposed still holds, or the first refusal says why not.
 * @param {Draft} draft @param {object} state
 */
export function onMission(draft, state, ctx) {
  if (state === draft.base) return { ok: true, draft };
  return draft.steps.reduce((done, { operations, results, warnings, before, ...notes }) => (done.ok
    ? withBatch(done.draft, ctx, operations, { holdsLocked: !notes.draw, notes }) : done), { ok: true, draft: draftOn(state) });
}
