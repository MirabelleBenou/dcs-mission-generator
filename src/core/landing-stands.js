/**
 * The stand where each aircraft of a flight goes once it has landed, as the DCS editor writes it: in the unit, the number of the stand and
 * the name painted on it. It means something only for the airfield where the route ends.
 */
import { get, list } from './lua.js';
import { mapUnits } from './edit.js';
import { isAircraft } from './kinds.js';
import { LANDS } from './route.js';
import { groups } from './views.js';

const LANDINGS = ['Landing', 'LandingReFuAr']; // the actions of DCS that LANDS names

/** The fields of an aircraft that goes to this stand, and those of one that goes where DCS sends it. */
export const landsOn = (stand) => ({ parking_landing: String(stand.id), parking_landing_id: stand.name });
export const LANDS_ANYWHERE = { parking_landing: undefined, parking_landing_id: undefined };

/** The airfield where a route comes down for the last time, or undefined. @param {object[]} points the tables of its points */
export const landsAt = (points) => get(points.findLast((point, i) => i > 0 && LANDINGS.includes(get(point, 'action'))), 'airdromeId');

/** The table of a flight without its stands, when it has some. */
export const withoutLandingStands = (table) => (list(get(table, 'units')).some((unit) => get(unit, 'parking_landing') !== undefined)
  ? mapUnits(table, () => LANDS_ANYWHERE) : table);

/** The airfield where a flight lands for good, from its view, or null. @param {import('./views.js').GroupView} group */
export const endsAt = ({ category, route }) => (isAircraft(category)
  ? route.findLast(({ type }, i) => i > 0 && LANDS.includes(type))?.airbaseId ?? null : null);

/**
 * The stands of an airfield that are kept for whoever lands there: a Map from the id of a stand, as a text, to that of its flight.
 * @param {number} [butId] a flight that does not count
 */
export function keptForLanding(state, airbaseId, butId) {
  const coming = groups(state).filter((group) => group.id !== butId && endsAt(group) === airbaseId);
  return new Map(coming.flatMap(({ id, units }) => units.filter(({ landingStandId }) => landingStandId !== null)
    .map(({ landingStandId }) => [landingStandId, id])));
}
