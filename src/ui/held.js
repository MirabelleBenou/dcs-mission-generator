/**
 * What the hand holds: a site that stands in several groups, one group, or one unit. The whole comes first, always; a step closer is asked
 * for, and one step back is at hand everywhere: a button of the bar, Escape, a tap beside.
 *
 * @typedef {'site' | 'group' | 'unit'} Level
 * @typedef {{ kind: string, id: number, point?: number | null, alone?: boolean }} Ref  what `session.selection.set` takes
 * @typedef {{ level: Level, group: import('../core/views.js').GroupView, unitId: number | null, inSite: boolean }} Held
 */
import { isTogether, setOf, setTitle } from './sets.js';
import { groupOfRef, groupTitle } from './titles.js';

const inSite = (state, groupId) => setOf(state, groupId).members.length > 1;

/** A group without the rest of its site. @returns {Ref} */
export const groupRef = (state, id) => ({ kind: 'group', id, alone: inSite(state, id) });

/** All that a group belongs to: its site, known by its main group, or the group itself. @returns {Ref} */
export const wholeRef = (state, id) => ({ kind: 'group', id: setOf(state, id).main.id, alone: false });

/**
 * @param {import('./session.js').Session} session
 * @returns {Held | null}  null without a group: nothing is chosen, or a target
 */
export function heldBy({ store: { state }, selection }) {
  const chosen = selection.get(), group = chosen && groupOfRef(state, chosen);
  if (!group) return null;
  const unit = chosen.kind === 'unit', site = !unit && isTogether({ store: { state }, selection }, group.id);
  return { level: unit ? 'unit' : site ? 'site' : 'group', group, unitId: unit ? chosen.id : null, inSite: inSite(state, group.id) };
}

/** What is in hand, by its name. The groups of a site come from one template: one that is in hand without the others says its own name. */
export function heldName(state, { level, group, inSite: parted }) {
  if (level === 'site') return setTitle(setOf(state, group.id));
  return parted ? group.name : groupTitle(group);
}

/** One step back: from a point of the route or a unit to its group, from a group to its site, then to nothing. @returns {Ref | null} */
export function stepBack(session) {
  const held = heldBy(session), { state } = session.store;
  if (!held) return null;
  if (held.level === 'unit' || session.selection.get().point !== null) return pointRef(session, null);
  return held.level === 'group' && held.inSite ? wholeRef(state, held.group.id) : null;
}

/**
 * What a touch on a thing chooses. The first one gives the whole, wherever it lands; the next one, on what is already in hand, goes one
 * step closer, to what is under the finger.
 * @param {import('./session.js').Session} session
 * @param {{ groupId: number, unitId: number | null, again: boolean, apart: boolean }} touch  `again`: what is chosen was chosen by a touch;
 *   `apart`: the groups of its site can be told from each other
 * @returns {Ref}
 */
export function touched(session, { groupId, unitId, again, apart }) {
  const { state } = session.store, held = heldBy(session), group = groupRef(state, groupId), whole = wholeRef(state, groupId);
  if (!held || setOf(state, held.group.id).key !== setOf(state, groupId).key) return whole;
  if (held.level === 'site') return again && apart ? group : whole;
  const own = held.group.id === groupId, closer = held.level === 'unit' || again;
  return own && unitId !== null && closer ? { kind: 'unit', id: unitId } : group;
}

/** What a hand takes along from this group: the chosen part of a site when it is in there, or else all of it. @returns {Ref} */
export function takenBy(session, groupId) {
  const { state } = session.store, held = heldBy(session);
  const parted = held && held.level !== 'site' && setOf(state, held.group.id).key === setOf(state, groupId).key;
  return parted ? groupRef(state, groupId) : wholeRef(state, groupId);
}

/** A point of the route of the group in hand, or the group itself with null: its site stays in hand if it was. @returns {Ref} */
export function pointRef(session, point) {
  const { level, group, inSite: parted } = heldBy(session);
  return { kind: 'group', id: group.id, point, alone: level !== 'site' && parted };
}
