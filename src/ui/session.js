/**
 * What the map and the panels share about the open mission: what is chosen, the tool in hand, where to look. The map does not know the
 * panels, the panels do not know the map: they meet here and in the state. No DOM, so that it runs in Node too.
 *
 * @typedef {{ kind: 'group' | 'unit' | 'target' | 'zone', id: number, point: number | null, alone: boolean }} Selection
 *   `point`: the place in `GroupView.route` of the chosen waypoint of a group, or null; `alone`: this group without the rest of its site
 *   (held.js says what is in hand)
 * @typedef {'choose' | 'unit' | 'template' | 'building' | 'target' | 'flight' | 'support'} ToolName
 * @typedef {{ from: { x: number, y: number }, to: { x: number, y: number }, isTarget: boolean, take: () => void }} Offer  `take` puts the
 *   thing there
 *
 * @typedef {Object} Session
 * @property {Object} store  what createStore of src/core returns
 * @property {(op: string, input: Object, labelKey: string) => Object} run  store.run, and the refusal said in one sentence; gives the
 *   result. `labelKey` is the key of a text: undo and redo translate it when they show it. A field that says the refusal itself calls
 *   `store.run`
 * @property {(labelKey: string) => Object} gesture  store.gesture, with a key of a text as well
 * @property {{ get: () => Selection | null, set: (ref: { kind: string, id: number, point?: number | null, alone?: boolean } | null)
 *   => void, subscribe: (fn: (selection: Selection | null) => void) => (() => void) }} selection  it empties itself when the thing goes
 *   away
 * @property {{ get: () => readonly number[], set: (groupIds: number[]) => void, subscribe: (fn: (groupIds: readonly number[]) => void)
 *   => (() => void) }} many  several groups in hand, by their ids; never together with a selection: each empties the other. The option
 *   `several` of the tool 'choose' says that each touch adds a group or takes it out (several.js says what can be done with them); its
 *   option `circle` is the one that gathers them (ensembles.js)
 * @property {{ get: () => { name: ToolName, options: Object }, set: (name: ToolName, options?: Object) => void,
 *   subscribe: (fn: (tool: { name: ToolName, options: Object }) => void) => (() => void) }} tool  each tool keeps its options: `set` adds
 *   to them
 * @property {{ get: () => Offer | null, set: (offer: Offer | null) => void, subscribe: (fn: (offer: Offer | null) => void)
 *   => (() => void) }} offer  the place that the map offers instead of one that was refused, or that has unusual ground; it goes away as
 *   soon as anything else changes
 * @property {(ref: { kind: string, id: number, point?: number | null, way?: boolean }) => void} show  the map goes there; `way`: it shows
 *   all of the route of a group
 * @property {(fn: (ref: Object) => void) => (() => void)} onShow  for the map alone
 * @property {((job: string, field: string, onPick: (value: *) => string) => void) | undefined} pickTarget  what a task is about, shown
 *   with a finger on the map (`pickTarget` of equipment/target.js); undefined where there is none
 */
import { groupById, groupOfUnit, zones } from '../core/views.js';

const NONE = Object.freeze([]);
export const TOOL_NAMES = ['choose', 'unit', 'template', 'building', 'target', 'flight', 'support'];

/**
 * @param {{ store: Object, sayRefusal?: (error: { code: string, params: Object }) => void, pickTarget?: Session['pickTarget'] }} parts
 * @returns {Session}
 */
export function createSession({ store, sayRefusal = () => {}, pickTarget }) {
  const chosen = channel(null), many = channel(NONE), tool = channel({ name: 'choose', options: {} }), shown = channel(null),
    offered = channel(null);
  const optionsOf = Object.fromEntries(TOOL_NAMES.map(name => [name, {}]));
  const offer = next => next !== offered.get() && offered.set(next);
  for (const { subscribe } of [chosen, many, tool, store]) subscribe(() => offer(null));

  const handTool = (name, options) => {
    // a flight whose first point was waiting for the next one does not wait once its tool is left
    if (name !== 'flight' && optionsOf.flight.from) optionsOf.flight = Object.freeze({ ...optionsOf.flight, from: null });
    optionsOf[name] = Object.freeze({ ...optionsOf[name], ...options });
    tool.set(Object.freeze({ name, options: optionsOf[name] }));
  };
  const leaveOption = name => {
    if (!optionsOf.choose[name]) return;
    optionsOf.choose = Object.freeze({ ...optionsOf.choose, [name]: false });
    if (tool.get().name === 'choose') handTool('choose');
  };
  const choose = next => {
    const now = chosen.get();
    if (next) {
      take(NONE);
      leaveOption('several');
    }
    if (same(next, now)) return;
    chosen.set(next);
    // points are added to the group that was chosen for it, and to no other
    if (next?.kind !== now?.kind || next?.id !== now?.id) leaveOption('addPoints');
  };
  const take = groupIds => {
    const now = many.get(), next = [...new Set(groupIds)];
    if (next.length) choose(null);
    if (next.length !== now.length || next.some((id, i) => id !== now[i])) many.set(next.length ? Object.freeze(next) : NONE);
  };

  store.subscribe(({ state }) => {
    take(many.get().filter(id => groupById(state, id)));
    const now = chosen.get();
    if (!now) return;
    if (!exists(state, now)) choose(null);
    else if (now.point !== null && !groupById(state, now.id)?.route[now.point]) choose(Object.freeze({ ...now, point: null }));
  });

  return {
    store,
    pickTarget,
    run(op, input, labelKey) {
      const result = store.run(op, input, labelKey);
      if (!result.ok) sayRefusal(result.error);
      return result;
    },
    gesture: labelKey => store.gesture(labelKey),
    selection: {
      get: chosen.get,
      set: ref => choose(ref && Object.freeze({ kind: ref.kind, id: ref.id, point: ref.point ?? null, alone: Boolean(ref.alone) })),
      subscribe: chosen.subscribe,
    },
    many: { get: many.get, set: take, subscribe: many.subscribe },
    tool: {
      get: tool.get,
      set(name, options = {}) {
        if (!TOOL_NAMES.includes(name)) throw new Error(`no tool ${name}`);
        handTool(name, options);
      },
      subscribe: tool.subscribe,
    },
    offer: { get: offered.get, set: offer, subscribe: offered.subscribe },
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

const same = (a, b) => a === b || Boolean(a && b && ['kind', 'id', 'point', 'alone'].every(name => a[name] === b[name]));

function exists(state, { kind, id }) {
  if (kind === 'group') return Boolean(groupById(state, id));
  if (kind === 'unit') return Boolean(groupOfUnit(state, id));
  return (kind === 'zone' ? zones(state) : state.meta.targets).some(thing => thing.id === id);
}
