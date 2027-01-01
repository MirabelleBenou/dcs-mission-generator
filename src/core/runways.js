/** Is a runway long enough for an aircraft, to leave and to come down? The lengths are ours: `runwayM` of threat_weights.json. */

/** @returns {number} in metres; a type that has no line of its own needs what a jet does, and a helicopter nothing */
export function runwayNeedM({ type, category }, { threatWeights: { runwayM } }) {
  return category === 'helicopter' ? 0 : runwayM.types[type] ?? runwayM.usual;
}

/** The longest one, 0 when there is none. @param {{ runways: { lengthM: number }[] }} airfield */
export const longestRunwayM = ({ runways }) => Math.max(0, ...runways.map(({ lengthM }) => lengthM));

/** @param {{ type?: string, category: string }} flight */
export const hasRunwayFor = (airfield, flight, tables) => longestRunwayM(airfield) >= runwayNeedM(flight, tables);

/** How long the runway of an airfield is when it is too short for a flight, else null; nobody judges an airfield that has none. */
export function shortRunwayM(airfield, flight, tables) {
  const metres = airfield ? Math.round(longestRunwayM(airfield)) : 0;
  return metres > 0 && !hasRunwayFor(airfield, flight, tables) ? metres : null;
}

/** A plane on an airfield of which no runway is known: nobody can tell whether it is long enough. */
export const isRunwayUnknown = (airfield, { category }) => category === 'plane' && airfield?.runways.length === 0;
