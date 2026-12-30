/**
 * The numbers of what goes from a mission into its training. DCS and our core count on from the last one given: that of a flight, or of
 * what was placed after the draw, says how many groups and vehicles were there before it, and so do the number that an aircraft wears and
 * its callsign.
 */

import { callsignsOfFlight } from '../core/callsigns.js';
import { citationsOfGroup, mentionedNumbers, referencesTo } from '../core/references.js';
import { assign, get, list, relist, setIn } from '../core/lua.js';
import { withRoot } from '../core/state.js';
import { groups } from '../core/views.js';
import { indexOf } from '../core/walk.js';

/** The number that the core paints on an aircraft, as long as nobody chooses one. */
const usualOnboard = (id) => String(id).padStart(3, '0').slice(-3);

/**
 * The first numbers that nobody who stays has, and that nothing there still says: the task of a group whose target is gone would go for
 * the players. A number that a trigger, a script or the stock of another says stays: who has it would no longer be found.
 * @param {object} state the mission without its draw, its flights with nothing to do yet
 * @param {number[]} moving the groups that take new numbers, the flights first
 * @param {string[]} texts those of the scripts that stay: a number in one may be that of a group
 * @returns {{ group: Map<number, number>, unit: Map<number, number>, held: string[] }} the new number of each that has another; held: the
 *   names of the groups that keep one all the same, their own or that of a vehicle
 */
export function newNumbers(state, moving, texts) {
  const all = groups(state), views = moving.map((id) => all.find((g) => g.id === id));
  const written = new Set(texts.flatMap((text) => text.match(/\b\d+\b/g) ?? []).map(Number));
  const mentioned = mentionedNumbers(withoutCitationsOf(state, views));
  // the tasks of the other groups follow, and its own stock does: only the rest holds a number
  const outside = (refs) => referencesTo(state, refs).filter(({ by, breaks }) => breaks && by.kind !== 'group').length;
  const unitRefs = (g) => g.units.map(({ id }) => ({ kind: 'unit', id }));
  // what names one of its vehicles is said to name the group too
  const isGroupHeld = (g) => written.has(g.id) || outside([{ kind: 'group', id: g.id }]) > outside(unitRefs(g));
  const held = { group: views.filter(isGroupHeld).map((g) => g.id),
    unit: views.flatMap(unitRefs).filter((ref) => written.has(ref.id) || outside([ref])).map(({ id }) => id) };
  const idsOf = { group: (those) => those.map((g) => g.id), unit: (those) => those.flatMap((g) => g.units.map((u) => u.id)) };
  const numbered = (kind) => {
    const there = new Set(idsOf[kind](all)), taken = new Set([...idsOf[kind](all.filter((g) => !views.includes(g))), ...held[kind]]);
    // what is said of somebody who is there follows him
    const isFree = (id) => !taken.has(id) && (there.has(id) || !(mentioned.has(id) || written.has(id)));
    let next = 0;
    return new Map(idsOf[kind](views).filter((id) => !held[kind].includes(id)).map((id) => {
      do next++; while (!isFree(next));
      return [id, next];
    }));
  };
  const isHeld = (g) => held.group.includes(g.id) || g.units.some(({ id }) => held.unit.includes(id));
  return { group: numbered('group'), unit: numbered('unit'), held: views.filter(isHeld).map(({ name }) => name) };
}

/** What names one of these groups follows it: its old number is then said by nobody, and to step over it would tell what it was. */
function withoutCitationsOf(state, views) {
  const { root } = state.docs.mission;
  const moving = { group: new Set(views.map(({ id }) => id)), unit: new Set(views.flatMap((g) => g.units.map(({ id }) => id))) };
  return withRoot(state, 'mission', indexOf(root).all.reduce((next, { path, table }) => {
    const cited = citationsOfGroup(table).filter(({ kind, id }) => moving[kind]?.has(id));
    return cited.length ? setIn(next, path, cited.reduce((left, one) => setIn(left, one.path, 0), table)) : next;
  }, root));
}

/** The table of a group under these numbers: its own, those that its tasks and its links name, and the one that its aircraft wear. */
export function renumbered(table, ids) {
  const cited = citationsOfGroup(table).filter(({ kind, id }) => ids[kind]?.has(id))
    .reduce((next, { kind, id, path }) => setIn(next, path, ids[kind].get(id)), table);
  const was = get(table, 'groupId'), own = get(cited, 'units'), isMoved = (unit) => ids.unit.has(get(unit, 'unitId'));
  if (!ids.group.has(was) && !list(own).some(isMoved)) return cited;
  return assign(cited, { groupId: ids.group.get(was) ?? was, units: relist(own, list(own).map((unit) => {
    if (!isMoved(unit)) return unit;
    const id = get(unit, 'unitId'), unitId = ids.unit.get(id);
    return assign(unit, { unitId, ...(get(unit, 'onboard_num') === usualOnboard(id) && { onboard_num: usualOnboard(unitId) }) });
  })) });
}

export const withoutCallsigns = (table) => assign(table, {
  units: relist(get(table, 'units'), list(get(table, 'units')).map((unit) => assign(unit, { callsign: undefined }))) });

/** The callsigns that the core would give to this flight, were it the next one of the mission. */
export function withUsualCallsigns(table, state, tables, { country, category }) {
  const units = list(get(table, 'units'));
  const said = callsignsOfFlight(tables, state, { country, category, type: get(units[0], 'type'), count: units.length });
  return assign(table, { units: relist(get(table, 'units'), units.map((unit, i) => assign(unit, { callsign: said[i] }))) });
}
