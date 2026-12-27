/**
 * What the map and the panels share about the open mission: what is chosen, the tool in hand, where to look. The map does not know the
 * panels, the panels do not know the map: they meet here and in the state. No DOM, so that it runs in Node too.
 *
 * @typedef {{ kind: 'group' | 'unit' | 'target' | 'zone', id: number, point: number | null }} Selection
 *   `point`: the place in `GroupView.route` of the chosen waypoint of a group, or null
 * @typedef {'choose' | 'unit' | 'template' | 'building' | 'target' | 'flight'} ToolName
 *
 * @typedef {Object} Session
 * @property {Object} store  what createStore of src/core returns
 * @property {(op: string, input: Object, labelKey: string) => Object} run  store.run, and the refusal said in one sentence; gives the
 *   result. `labelKey` is the key of a text: undo and redo translate it when they show it. A field that says the refusal itself calls
 *   `store.run`
 * @property {(labelKey: string) => Object} gesture  store.gesture, with a key of a text as well
 * @property {{ get: () => Selection | null, set: (ref: { kind: string, id: number, point?: number | null } | null) => void,
 *   subscribe: (fn: (selection: Selection | null) => void) => (() => void) }} selection  it empties itself when the thing goes away
 * @property {{ get: () => { name: ToolName, options: Object }, set: (name: ToolName, options?: Object) => void,
 *   subscribe: (fn: (tool: { name: ToolName, options: Object }) => void) => (() => void) }} tool  each tool keeps its options: `set` adds
 *   to them
 * @property {(ref: { kind: string, id: number, point?: number | null }) => void} show  the map goes there
 * @property {(fn: (ref: Object) => void) => (() => void)} onShow  for the map alone
 */
import { groupById, groupOfUnit, zones } from '../core/views.js';

export const TOOL_NAMES = ['choose', 'unit', 'template', 'building', 'target', 'flight'];

/**
 * @param {{ store: Object, sayRefusal?: (error: { code: string, params: Object }) => void }} parts
 * @returns {Session}
 */
export function createSession({ store, sayRefusal = () => {} }) {
  const chosen = channel(null), tool = channel({ name: 'choose', options: {} }), shown = channel(null);
  const optionsOf = Object.fromEntries(TOOL_NAMES.map(name => [name, {}]));

  store.subscribe(({ state }) => {
    const now = chosen.get();
    if (!now) return;
    if (!exists(state, now)) chosen.set(null);
    else if (now.point !== null && !groupById(state, now.id)?.route[now.point]) chosen.set(Object.freeze({ ...now, point: null }));
  });

  return {
    store,
    run(op, input, labelKey) {
      const result = store.run(op, input, labelKey);
      if (!result.ok) sayRefusal(result.error);
      return result;
    },
    gesture: labelKey => store.gesture(labelKey),
    selection: {
      get: chosen.get,
      set(ref) {
        const next = ref && Object.freeze({ kind: ref.kind, id: ref.id, point: ref.point ?? null });
        if (!same(next, chosen.get())) chosen.set(next);
      },
      subscribe: chosen.subscribe,
    },
    tool: {
      get: tool.get,
      set(name, options = {}) {
        if (!TOOL_NAMES.includes(name)) throw new Error(`no tool ${name}`);
        optionsOf[name] = Object.freeze({ ...optionsOf[name], ...options });
        tool.set(Object.freeze({ name, options: optionsOf[name] }));
      },
      subscribe: tool.subscribe,
    },
    show: ref => shown.set(ref),
    onShow: shown.subscribe,
  };
}

/** A value, and who wants to hear of the next one. */
function channel(value) {
  const listeners = new Set();
  return {
    get: () => value,
    set(next) {
      value = next;
      for (const fn of [...listeners]) fn(value);
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

const same = (a, b) => a === b || Boolean(a && b && a.kind === b.kind && a.id === b.id && a.point === b.point);

function exists(state, { kind, id }) {
  if (kind === 'group') return Boolean(groupById(state, id));
  if (kind === 'unit') return Boolean(groupOfUnit(state, id));
  return (kind === 'zone' ? zones(state) : state.meta.targets).some(thing => thing.id === id);
}
