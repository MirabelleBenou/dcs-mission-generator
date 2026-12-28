/**
 * Who does what: the flights that the draw set to work together, each at its hour. They are read from `meta.generator.summary.package`,
 * which is a note like any other: a file may hold anything there, and somebody may have changed a flight since.
 *
 * @typedef {{ group: import('./views.js').GroupView, role: import('./roles.js').FlightRole, crew: 'players' | 'ai',
 *   startS: number, takeOffS: number, onStationS: number, untilS: number, atS: number | null, targetId: number | null,
 *   lateS: number, isOld: boolean }} Member  in seconds from the start of the mission: the engines, the take-off, over its place, away from
 *   it; `atS`: over the objective, for those that go there; `targetId`: the group that it goes for, when it does not go over the objective;
 *   `lateS`: what the hours of its route lack to be these; `isOld`: it no longer flies at these hours
 * @typedef {{ side: string, atS: number, commonMhz: number | null, isOld: boolean, members: Member[] }} Team  `atS`: the hour that all the
 *   others are set by, that of the main flight over the objective; `commonMhz`: the frequency that they share; the members come in the
 *   order in which they arrive
 */
import { isAircraft } from './kinds.js';
import { FLIGHT_ROLES } from './roles.js';

const SAME_HOUR_S = 60;
const HOURS = ['startS', 'takeOffS', 'onStationS', 'untilS'];

/** @param {import('./state.js').State} state @param {import('./views.js').GroupView[]} all @returns {Team | null} */
export function teamOf(state, all) {
  const { order, slots, summary } = state.meta.generator ?? {},
    { atS, flights, commonMhz } = summary?.package ?? {},
    side = order?.side ?? 'blue';
  if (!Number.isFinite(atS) || !Array.isArray(flights)) return null;
  const ours = all.filter((group) => group.side === side && isAircraft(group.category)),
    members = flights.map((flight) => memberOf(flight, ours, slots ?? {})).filter(Boolean);
  if (members.length < 2) return null; // alone, a flight says it all in its own lines
  members.sort((a, b) => a.onStationS - b.onStationS || a.group.id - b.group.id);
  const main = members.filter((member) => member.atS === atS),
    // patrols alone have nobody over the objective: their hours are all that there is
    isOld = flights.some((flight) => flight?.atS === atS) ? main.every((member) => member.isOld) : members.every((member) => member.isOld);
  return { side, atS, commonMhz: Number.isFinite(commonMhz) ? commonMhz : null, isOld, members };
}

/**
 * The flight that the hour of the others is set by, or else the first one: the one whose way is shown first.
 * @template {{ id: number }} Flight
 * @param {{ atS: number, members: { atS: number | null, id?: number, group?: { id: number } }[] } | null} team
 * @param {Flight[]} flights  those that may be it
 * @returns {Flight | null}
 */
export function mainFlightOf(team, flights) {
  const mains = (team?.members ?? []).filter(({ atS }) => atS === team.atS).map(({ id, group }) => group?.id ?? id);
  return mains.map((id) => flights.find((flight) => flight.id === id)).find(Boolean) ?? flights[0] ?? null;
}

function memberOf(flight, ours, slots) {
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
    reached = pointAt(group, hour - enginesS);
  return {
    group,
    role,
    crew: group.players ? 'players' : 'ai',
    ...{ startS, takeOffS, onStationS, untilS, atS },
    targetId: Number.isInteger(flight.targetId) ? flight.targetId : null,
    // to the second: a point that somebody moved a little would else be told a minute away from the hour of its flight
    lateS: reached ? hour - reached.etaS : enginesS,
    isOld: !reached && (atS !== null || Boolean(group.meta?.touched)),
  };
}

/** The point that a flight reaches at an hour that was given to it, if its route still has one. */
function pointAt({ route }, hour) {
  const away = ({ etaS }) => Math.abs(etaS - hour),
    [nearest] = [...route].sort((a, b) => away(a) - away(b));
  return nearest && away(nearest) <= SAME_HOUR_S ? nearest : null;
}
