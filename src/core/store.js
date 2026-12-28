/**
 * The mission on the screen: the state, what came before it, and what was undone. Nothing here knows the screen.
 */
import { runOperation } from './ops/registry.js';
import { Refusal } from './refusal.js';

/**
 * @param {import('./state.js').State} first
 * @param {{ terrain?: object | null, tables: object }} context
 */
export function createStore(first, { terrain = null, tables }) {
  let state = first,
    land = terrain,
    open = null;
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

  /** Runs an operation on a state. A refusal is an answer; anything else that is thrown is a fault of ours, and goes on. */
  function attempt(from, op, input) {
    try {
      return { ok: true, ...runOperation({ state: from, terrain: land, tables }, op, input) };
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      return { ok: false, error: { code: error.code, params: error.params } };
    }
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

    /** The terrain comes after the page: until then, what needs the ground says so. */
    setTerrain(next) {
      land = next;
    },

    /** Runs an operation: one step of undo, or none if it changes nothing. A question, or a refusal, leaves an open gesture as it is. */
    run(op, input, label = op) {
      const result = attempt(state, op, input),
        before = state;
      if (result.ok && result.state !== before) {
        open?.commit();
        step(before, label, result.changed);
        show(result.state, result.changed);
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
          const result = attempt(before, op, input);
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
