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
 * @property {string[]} [aims]     the things of the mission that its places were measured from, as `differences.js` calls them
 *
 * @typedef {Object} Draft
 * @property {object} base         the mission that it starts from
 * @property {boolean} isFresh     no mission was open: `base` is an empty one
 * @property {number | null} floor   what it puts is numbered above that: never as something that is put in the mission meanwhile
 * @property {object} state        the same with all the steps
 * @property {Step[]} steps
 */
import { distance } from '../../core/geo.js';
import { heldGroups } from '../../core/locks.js';
import { highestNumber } from '../../core/edit.js';
import { runOperation } from '../../core/ops/registry.js';
import { Refusal } from '../../core/refusal.js';
import { withFloor } from '../../core/state.js';
import { groupById } from '../../core/views.js';
import { indexOf } from '../../core/walk.js';
import { differences, effectOf } from './differences.js';
import { requireNoScript } from './scripts.js';

/** Nobody puts as many things by hand while a proposal waits. */
const ROOM = 1000;

/** @returns {Draft} @param {object} state @param {boolean} [isFresh] @param {number | null} [floor]  that of the draft it takes up again */
export const draftOn = (state, isFresh = false, floor = isFresh ? null : highestNumber(state) + ROOM) => (
  Object.freeze({ base: state, isFresh, floor, state, steps: Object.freeze([]) }));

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
 * A batch on the draft: all of it, or nothing. No script goes through, whatever the operations say.
 * @param {Draft} draft @param {{ terrain: object | null, tables: object }} ctx @param {{ op: string, input: object }[]} operations
 * @param {{ holdsLocked?: boolean, notes?: object }} [how]  `holdsLocked`: nothing of a locked group changes, not even its settings
 * @returns {{ ok: true, draft: Draft, results: object[], warnings: object[] } | { ok: false, error: object }}
 */
export function withBatch(draft, { terrain, tables }, operations, { holdsLocked = true, notes = {} } = {}) {
  return attempt(() => {
    const from = withFloor(draft.state, draft.floor);
    const done = runOperation({ state: from, terrain, tables }, 'apply_batch', { label: 'assistant', operations });
    if (holdsLocked) requireUntouched(from, done.state);
    requireNoScript(from, done.state);
    if (done.state === from) return { ok: true, draft, results: done.results, warnings: done.warnings };
    const step = Object.freeze({ operations, results: done.results, warnings: done.warnings, before: draft.state, ...notes });
    const next = Object.freeze({ ...draft, state: withFloor(done.state), steps: Object.freeze([...draft.steps, step]) });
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

/** Closer than that, what the proposal puts and what was put meanwhile would be one in the other. */
const TOUCHING_M = 12;

/**
 * The same steps on a mission that has changed since. They have to do the very same thing there, value by value, to things that nobody
 * touched meanwhile; in doubt, the proposal no longer holds: losing one is less than moving what somebody else put. Refused: what an
 * operation refuses, or CHANGED_SINCE, with the things that changed (`keys`, as `differences.js` calls them).
 * @param {Draft} draft @param {object} state
 */
export function onMission(draft, state, ctx) {
  if (state === draft.base) return { ok: true, draft };
  const again = draft.steps.reduce((done, { operations, results, warnings, before, ...notes }) => (done.ok
    ? withBatch(done.draft, ctx, operations, { holdsLocked: !notes.draw, notes }) : done),
  { ok: true, draft: draftOn(state, false, draft.floor) });
  const theirs = differences(draft.base, state).map(({ key }) => key), lost = (keys) => ({ ok: false,
    error: { code: 'CHANGED_SINCE', params: { keys } } });
  const wanted = effectOf(draft.base, draft.state), aims = draft.steps.flatMap((step) => step.aims ?? []);
  if (!again.ok) return { ...again, theirs: theirs.filter((key) => wanted.has(key) || aims.includes(key)) };
  const made = effectOf(state, again.draft.state);
  const touched = theirs.filter((key) => wanted.has(key) || made.has(key) || aims.includes(key));
  const isOther = wanted.size !== made.size || [...wanted].some(([key, said]) => made.get(key) !== said);
  if (touched.length || isOther) return lost(touched);
  const inTheWay = touching(again.draft.state, theirs, [...made.keys()]);
  return inTheWay.length ? lost(inTheWay) : again;
}

/** The groups that somebody put or moved where the proposal puts or moves others. */
function touching(state, theirs, ours) {
  const groupsOf = (some) => some.filter((key) => key.startsWith('group ')).map((key) => [key, groupById(state, Number(key.slice(6)))])
    .filter(([, group]) => group);
  const own = groupsOf(ours.filter((key) => !theirs.includes(key))).flatMap(([, { units }]) => units);
  return groupsOf(theirs).filter(([, { units }]) => units.some((unit) => own.some((other) => distance(unit, other) < TOUCHING_M)))
    .map(([key]) => key);
}
