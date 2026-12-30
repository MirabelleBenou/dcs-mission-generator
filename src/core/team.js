/**
 * Who does what: the flights that the draw set to work together, each at its hour. They are read from `meta.generator.summary.package`,
 * which is a note like any other: a file may hold anything there, and somebody may have changed a flight since.
 *
 * @typedef {{ group: import('./views.js').GroupView, role: import('./roles.js').FlightRole, crew: 'players' | 'ai',
 *   startS: number, takeOffS: number, onStationS: number, untilS: number, atS: number | null, targetId: number | null,
 *   lateS: number, isOld: boolean, isMain: boolean, wantedS: number, gapS: number, key: number | null, noted: number,
 *   served: import('./views.js').GroupView | null }} Member  in seconds
 *   from the start of the mission: the engines, the take-off, over its place, away from it; `atS`: over the objective, for those that go
 *   there; `targetId`: the group that it goes for, when it does not go over the objective; `lateS`: what the hours of its route lack to
 *   be these; `isOld`: it no longer flies at these hours; `isMain`: the hour of the others is set by it; `wantedS`: when it was to be in
 *   its place, `gapS`: how much later it is there; `key`: the point of its route where that is; `noted`: its place in the notes;
 *   `served`: the flight that it is the support of, when that one is still there
 * @typedef {{ side: string, atS: number, commonMhz: number | null, isOld: boolean, members: Member[] }} Team  `atS`: the hour that all the
 *   others are set by, that of the first flight over the objective; `commonMhz`: the frequency that they share; the members come in the
 *   order in which they arrive
 */
import { isAircraft } from './kinds.js';
import { FLIGHT_ROLES } from './roles.js';

const SAME_HOUR_S = 60;
/** What a flight can do for another one. */
const SUPPORTS = ['cap', 'sead', 'escort'];
const HOURS = ['startS', 'takeOffS', 'onStationS', 'untilS'];

/** @param {import('./state.js').State} state @param {import('./views.js').GroupView[]} all @returns {Team | null} */
export function teamOf(state, all) {
  const { order, slots, summary } = state.meta.generator ?? {},
    { atS, flights, commonMhz } = summary?.package ?? {},
    side = order?.side ?? 'blue';
  if (!Number.isFinite(atS) || !Array.isArray(flights)) return null;
  const ours = all.filter((group) => group.side === side && isAircraft(group.category)),
    found = flights.map((flight, noted) => memberOf(flight, ours, { slots: slots ?? {}, noted, atS })).filter(Boolean),
    members = found.map(({ forId, ...member }) => ({ ...member, served: servedIn(found, member, forId) }));
  if (members.length < 2) return null; // alone, a flight says it all in its own lines
  members.sort((a, b) => a.onStationS - b.onStationS || a.group.id - b.group.id);
  const main = members.filter(({ isMain }) => isMain),
    // patrols alone have nobody over the objective: their hours are all that there is
    hasMain = flights.some((flight) => Number.isFinite(flight?.atS) && wantedOf(flight) === atS),
    isOld = (hasMain ? main : members).every((member) => member.isOld);
  return { side, atS, commonMhz: Number.isFinite(commonMhz) ? commonMhz : null, isOld, members };
}

/** Only a flight of the team can be served, by one that keeps the sky, hunts radars or goes along, and that serves nobody itself. */
function servedIn(found, { group: { id }, role }, forId) {
  const served = found.find(({ group }) => group.id === forId);
  return served && forId !== id && SUPPORTS.includes(role) && !Number.isInteger(served.forId) ? served.group : null;
}

/**
 * The members as they are read: in the order in which they arrive, each one followed by those that serve it.
 * @template {{ served?: { id: number } | null, id?: number, group?: { id: number } }} One
 * @param {One[]} members
 * @returns {One[]}
 */
export const inRanks = (members) => members.filter(({ served }) => !served)
  .flatMap((member) => [member, ...members.filter(({ served }) => served?.id === (member.group ?? member).id)]);

/**
 * The flight that the hour of the others is set by, or else the first one: the one whose way is shown first.
 * @template {{ id: number }} Flight
 * @param {{ members: { isMain: boolean, id?: number, group?: { id: number } }[] } | null} team
 * @param {Flight[]} flights  those that may be it
 * @returns {Flight | null}
 */
export function mainFlightOf(team, flights) {
  const mains = (team?.members ?? []).filter(({ isMain }) => isMain).map(({ id, group }) => group?.id ?? id);
  return mains.map((id) => flights.find((flight) => flight.id === id)).find(Boolean) ?? flights[0] ?? null;
}

/** When a flight was to be in its place, whenever it is there now. */
const wantedOf = ({ wantedS, atS, onStationS }) => [wantedS, atS, onStationS].find(Number.isFinite);

function memberOf(flight, ours, { slots, noted, atS: teamS }) {
  if (!HOURS.every((name, i) => Number.isFinite(flight?.[name]) && (i === 0 || flight[name] >= flight[HOURS[i - 1]]))) return null;
  if (!FLIGHT_ROLES.includes(flight.role)) return null;
  const ids = [slots[flight.slot]].flat(),
    // by its slot when somebody gave it another name
    isIt = [
      ({ id }) => ids.includes(id),
      ({ name }) => name === flight.name,
      ({ meta }) => Boolean(meta?.slot) && meta.slot === flight.slot,
    ],
    group = isIt.map((test) => ours.find(test)).find(Boolean);
  if (!group) return null;
  const { role, startS, takeOffS, onStationS, untilS } = flight,
    atS = Number.isFinite(flight.atS) ? flight.atS : null,
    // the hours of a route that nobody locked leave out the engines, and ours do not
    enginesS = Number.isFinite(flight.lateS) ? flight.lateS : 0,
    hour = atS ?? onStationS,
    reached = flight.key === null ? null : pointAt(group, hour - enginesS, flight.key),
    isOld = !reached && (atS !== null || flight.key === null || Boolean(group.meta?.touched)),
    wantedS = wantedOf(flight);
  return {
    group,
    role,
    crew: group.players ? 'players' : 'ai',
    ...{ startS, takeOffS, onStationS, untilS, atS },
    targetId: Number.isInteger(flight.targetId) ? flight.targetId : null,
    forId: flight.forId,
    // to the second: a point that somebody moved a little would else be told a minute away from the hour of its flight
    lateS: reached ? hour - reached.etaS : enginesS,
    isOld,
    ...{ isMain: atS !== null && wantedS === teamS, wantedS, gapS: isOld ? 0 : hour - wantedS },
    ...{ key: reached ? group.route.indexOf(reached) : null, noted },
  };
}

/** The point that a flight reaches at an hour that was given to it, if its route still has one: the one that was noted, if it does. */
function pointAt({ route }, hour, key) {
  const away = ({ etaS }) => Math.abs(etaS - hour);
  if (key > 0 && route[key] && away(route[key]) <= SAME_HOUR_S) return route[key];
  const
    [nearest] = [...route].sort((a, b) => away(a) - away(b));
  return nearest && away(nearest) <= SAME_HOUR_S ? nearest : null;
}
