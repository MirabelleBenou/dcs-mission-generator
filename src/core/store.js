/**
 * The mission on the screen: the state, what came before it, and what was undone. Nothing here knows the screen.
 */
import { forSearch } from './ground.js';
import { runOperation } from './ops/registry.js';
import { Refusal } from './refusal.js';

/** What goes where it is put by hand, and is warned of all the same. An airfield is a place like another. */
const WARNED = ['forest', 'town', 'slope'];

/** What the operations of a result say that they left as it was. */
const leftBy = (result) => [result, ...(result.results ?? [])].flatMap(({ left = [] }) => left);

/**
 * The first such thing that a search for a place would have refused, or null: what the screen warns of.
 * @returns {{ why: string, type: string } | null}
 */
function unusualGround(tried, done) {
  const refusals = tried.ok ? leftBy(tried) : (tried.error.left ?? [tried.error]);
  // what stayed, or went aside, is not where the search looked at it
  const elsewhere = new Set([...leftBy(done), ...(done.aside ?? []).map(({ groupId }) => ({ kind: 'group', id: groupId }))].map(refKey));
  for (const one of refusals.filter((refusal) => !elsewhere.has(refKey(refusal)))) {
    const { code, params } = one.code === 'OPERATION_FAILED' ? one.params : one;
    if (code === 'BAD_GROUND' && WARNED.includes(params.why)) return { why: params.why, type: params.type };
  }
  return null;
}

const refKey = ({ kind, id }) => `${kind} ${id}`;

/**
 * @param {import('./state.js').State} first
 * @param {{ terrain?: object | null, tables: object }} context
 */
export function createStore(first, { terrain = null, tables }) {
  let state = first,
    land = terrain,
    open = null,
    isByHand = false;
  const past = [],
    future = [],
    listeners = new Set();

  /** Tells the screen; `changed` is null when anything may have. */
  function show(next, changed) {
    if (next === state) return;
    state = next;
    tell(changed);
  }

  function tell(changed) {
    for (const listener of [...listeners]) listener({ state, changed });
  }

  function step(from, label, changed) {
    past.push({ state: from, label, changed });
    future.length = 0;
  }

  const context = (from, strict = false) => ({ state: from, terrain: land, tables, ...(isByHand && !strict && { anyGround: true }) });

  /** Runs an operation. A refusal is an answer; anything else that is thrown is a fault of ours, and goes on. */
  function attempt(ctx, op, input) {
    try {
      return { ok: true, ...runOperation(ctx, op, input) };
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      return { ok: false, error: { code: error.code, params: error.params, ...(error.left && { left: error.left }) } };
    }
  }

  /** Tries an operation as a search for a place does: by hand too, the ground says what is wrong. */
  const search = (from, op, input, more = {}) => attempt({ ...forSearch(context(from)), ...more }, op, input);

  /** The operation that is asked for. Done by hand, it says in `unusual` what its ground is, looked at only by who reads it. */
  function ask(from, op, input, strict) {
    const result = attempt(context(from, strict), op, input);
    if (result.ok && isByHand && !strict) {
      // a group that the search would set aside is not set aside by hand: it is where the search would not have it
      const { nearbyM, ...there } = input;
      // a point of a route is never a fault of the ground, and a leg across the water is said by the checks of the routes
      const byHand = { anyLeg: true, anyPoint: true };
      Object.defineProperty(result, 'unusual', { get: () => unusualGround(search(from, op, there, byHand), result) });
    }
    return result;
  }

  function travel(from, to) {
    open?.commit();
    const last = from.pop();
    if (!last) return false;
    to.push({ ...last, state });
    show(last.state, last.changed);
    return true;
  }

  return {
    get state() {
      return state;
    },
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
    get undoLabel() {
      return past.at(-1)?.label ?? null;
    },
    get redoLabel() {
      return future.at(-1)?.label ?? null;
    },
    get terrain() {
      return land;
    },
    /** Is a gesture going on? What is slow to draw waits for its end, which is told as well. */
    get gesturing() {
      return open !== null;
    },

    /** Puts right what was just opened, before anybody does anything: this is then the first state, and no step of undo. */
    begin(next) {
      state = next;
    },

    /** The terrain as a search for a place reads it. */
    get lookedAt() {
      return forSearch(context(state)).terrain;
    },

    /** From now on these are the gestures of a person: the ground refuses them less, and `unusual` says what to warn of. */
    byHand() {
      isByHand = true;
    },

    /** Tries an operation as a search for a place does, and changes nothing. */
    dry: (op, input) => search(state, op, input),

    /** The terrain comes after the page: until then, what needs the ground says so. */
    setTerrain(next) {
      land = next;
    },

    /**
     * Runs an operation: one step of undo, or none if it changes nothing. A question, or a refusal, leaves an open gesture as it is.
     * `strict`: not a gesture of the person, the ground refuses it.
     */
    run(op, input, label = op, { strict = false } = {}) {
      const result = ask(state, op, input, strict),
        before = state;
      if (result.ok && result.state !== before) {
        open?.commit();
        step(before, label, result.changed);
        show(result.state, result.changed);
      }
      return result;
    },

    /**
     * Does the last step again another way, on what was there before it: one undo takes all of it away. A refusal changes nothing, and
     * the screen never shows the mission without either.
     */
    amend(op, input, label = op) {
      open?.commit();
      const last = past.at(-1),
        result = ask(last.state, op, input);
      if (result.ok) {
        past.pop();
        step(last.state, label, result.changed);
        show(result.state, null);
      }
      return result;
    },

    undo: () => travel(past, future),
    redo: () => travel(future, past),

    /** Another mission takes the place of this one: a step of undo like any other. */
    replace(next, label) {
      open?.commit();
      if (next === state) return;
      step(state, label, null);
      show(next, null);
    },

    /**
     * A finger that drags: each update starts again from the state before the gesture, and the whole of it is one step of undo.
     * An update that is refused leaves the last one that was not.
     */
    gesture(label) {
      open?.commit();
      const before = state;
      let changed = [];
      const end = (keep) => {
        if (open !== gesture) return;
        open = null;
        if (!keep) show(before, changed);
        else if (state !== before) {
          step(before, label, changed);
          tell(changed);
        }
      };
      const gesture = {
        update(op, input) {
          if (open !== gesture) throw new Error('this gesture is over');
          const result = ask(before, op, input);
          if (result.ok) {
            changed = result.changed;
            show(result.state, changed);
          }
          return result;
        },
        commit: () => end(true),
        cancel: () => end(false),
      };
      open = gesture;
      return gesture;
    },

    /** Calls `fn({ state, changed })` after each change. Gives the function that stops it. */
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
