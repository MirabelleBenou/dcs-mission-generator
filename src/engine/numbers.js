/**
 * The numbers of the flights that go from a mission into its training. DCS and our core count on from the last one given: that of a flight
 * says how many groups and vehicles were there before it, and so do the number on its side and its callsign.
 */

import { callsignsOfFlight } from '../core/callsigns.js';
import { citationsOfGroup, mentionedNumbers, referencesTo } from '../core/references.js';
import { assign, get, list, relist, setIn } from '../core/lua.js';
import { groups } from '../core/views.js';

/** The number that the core paints on an aircraft, as long as nobody chooses one. */
const usualOnboard = (id) => String(id).padStart(3, '0').slice(-3);

/**
 * The first numbers that nobody who stays has, and that nothing there still says: the task of a group whose target is gone would go for
 * the players. A flight that a trigger or a stock of the file names by its number keeps its own: it would no longer be found.
 * @param {object} state the mission without its draw, its flights with nothing to do yet
 * @param {{ wasId: number }[]} flights
 * @returns {Map<number, { group: number, units: Map<number, number> }>} by the number that the flight had
 */
export function newNumbers(state, flights) {
  const all = groups(state), isOurs = new Set(flights.map(({ wasId }) => wasId));
  const isNamed = ({ id }) => referencesTo(state, [{ kind: 'group', id }])
    .some(({ by, breaks }) => breaks && !(by.kind === 'group' && isOurs.has(by.id)));
  const views = flights.map(({ wasId }) => all.find((g) => g.id === wasId)), held = new Set(views.filter(isNamed));
  const others = all.filter((g) => !isOurs.has(g.id) || held.has(g));
  const [groupIds, unitIds] = [new Set(others.map((g) => g.id)), new Set(others.flatMap((g) => g.units.map((u) => u.id)))];
  const said = mentionedNumbers(state);
  const next = (taken) => {
    let id = 1;
    while (taken.has(id) || said.has(id)) id++;
    taken.add(id);
    return id;
  };
  return new Map(views.map((view) => [view.id, held.has(view)
    ? { group: view.id, units: new Map(view.units.map(({ id }) => [id, id])) }
    : { group: next(groupIds), units: new Map(view.units.map(({ id }) => [id, next(unitIds)])) }]));
}

/** The table of a flight under its new numbers: what its aircraft name of each other follows, and so does the number on their side. */
export function renumbered(table, { group, units }) {
  const ids = { group: new Map([[get(table, 'groupId'), group]]), unit: units };
  const cited = citationsOfGroup(table).filter(({ kind, id }) => ids[kind]?.has(id))
    .reduce((next, { kind, id, path }) => setIn(next, path, ids[kind].get(id)), table);
  const own = get(cited, 'units');
  return assign(cited, { groupId: group, units: relist(own, list(own).map((unit) => {
    const was = get(unit, 'unitId'), id = units.get(was);
    return assign(unit, { unitId: id, ...(get(unit, 'onboard_num') === usualOnboard(was) && { onboard_num: usualOnboard(id) }) });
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
