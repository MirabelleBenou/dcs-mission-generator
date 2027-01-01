/**
 * The stand where each aircraft of a flight goes once it has landed, as the DCS editor writes it: in the unit, the number of the stand and
 * the name painted on it. It means something only for the airfield where the route ends: route.js takes it away with that end.
 */
import { isAircraft } from './kinds.js';
import { LANDS } from './route.js';
import { groups } from './views.js';

/** The fields of an aircraft that goes to this stand. */
export const landsOn = (stand) => ({ parking_landing: String(stand.id), parking_landing_id: stand.name });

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
