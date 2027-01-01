/**
 * The state of a mission: immutable, so an old one is an undo step.
 *
 * @typedef {import('./lua.js').LuaDoc} LuaDoc
 * @typedef {{ mission: LuaDoc, warehouses: LuaDoc | null, options: LuaDoc | null, dictionary: LuaDoc | null, mapResource: LuaDoc | null
 *   }} Docs
 * @typedef {{ theatre: string, docs: Docs, files: ReadonlyArray<import('./zip.js').ZipEntry>, meta: object, archive: object | null,
 *   origins?: Readonly<Record<number, Origin>>, floor?: number }} State
 * @typedef {{ side: string, country: string, category: string, table: object, name: string, meta: object | undefined }} Origin  a group
 *   as it was before the user changed it; kept as long as the page is open, never saved
 */
import { emptyMeta } from './meta.js';

export const SIDES = Object.freeze(['blue', 'red', 'neutrals']);
export const CATEGORIES = Object.freeze(['vehicle', 'static', 'plane', 'helicopter', 'ship']);

/**
 * @param {{ theatre: string, docs: Docs, files: object[], meta?: object, archive?: object | null }} parts
 * @returns {State}
 */
export function newState({ theatre, docs, files, meta = emptyMeta(), archive = null }) {
  return Object.freeze({ theatre, docs: Object.freeze(docs), files: Object.freeze(files), meta, archive });
}

/** The state with another root for one of its documents; the same state if the root is the same. */
export function withRoot(state, doc, root) {
  if (state.docs[doc].root === root) return state;
  const docs = Object.freeze({ ...state.docs, [doc]: Object.freeze({ ...state.docs[doc], root }) });
  return Object.freeze({ ...state, docs });
}

/** The state with some fields of its meta changed. */
export function withMeta(state, changes) {
  return Object.freeze({ ...state, meta: Object.freeze({ ...state.meta, ...changes }) });
}

/** The state that remembers what a group was, or forgets it (`origin` undefined). */
export function withOrigin(state, groupId, origin) {
  const { [groupId]: known, ...others } = state.origins ?? {};
  if (known === origin) return state;
  return Object.freeze({ ...state, origins: Object.freeze(origin ? { ...others, [groupId]: origin } : others) });
}

/**
 * The state whose new things are numbered above `floor`: what is prepared beside a mission never takes the number of something that is put
 * in the mission meanwhile. Without one, the first free number. Never saved.
 * @param {State} state @param {number | null} [floor]
 */
export function withFloor({ floor: _, ...state }, floor) {
  return Object.freeze(floor ? { ...state, floor } : state);
}

/** The state with some fields of the meta of a group changed. */
export function withGroupMeta(state, groupId, changes) {
  const { groups } = state.meta;
  return withMeta(state, { groups: Object.freeze({ ...groups, [groupId]: Object.freeze({ ...groups[groupId], ...changes }) }) });
}
