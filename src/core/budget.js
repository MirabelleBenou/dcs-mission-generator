/** The threat budget: what the players can bear, and what each group costs. */

const EPSILON = 1e-9;
const DEFAULT_WEIGHT = { plane: 3, helicopter: 2 };
const DEFAULT_CRUISE = { plane: 780, helicopter: 220 };
const DEFAULT_PLAYERS = 6;

/** What we know of an aircraft type; a type we do not know counts as an average one of its kind. */
export function aircraftFacts(type, tables, category = 'plane') {
  return tables.threatWeights.aircraft[type] || { weight: DEFAULT_WEIGHT[category], category, cruiseKmh: DEFAULT_CRUISE[category] };
}

/** What a ship is worth by the reach of its weapons, from the longest: as a missile site of the same reach; less than 4 km, its guns. */
const SHIP_POINTS = [[50000, 14], [10000, 8], [4000, 6], [1, 1]];
const shipPoints = (rangeM = 0) => SHIP_POINTS.find(([from]) => rangeM >= from)?.[1] ?? 0;

/** Threat points of a set of units at a level. */
export function threatPoints(units, level, tables) {
  const { units: weights, skill } = tables.threatWeights;
  const sum = units.reduce((total, u) => total + (weights[u.type]?.points ?? shipPoints(tables.ships?.types[u.type]?.rangeM)), 0);
  return Math.max(0, Math.ceil(sum * skill[level] - EPSILON));
}

/** The longest weapon range in a set of units, in metres. */
export function rangeOf(units, tables) {
  const { units: land } = tables.threatWeights,
    reachOf = ({ type }) => (land[type] || tables.ships?.types[type] || {}).rangeM || 0;
  return units.reduce((longest, u) => Math.max(longest, reachOf(u)), 0);
}

/** Two flights count in full, each other aircraft for half: thirty players do not meet four times what eight do in the same place. */
const FULL_WEIGHT_UP_TO = 8;
const beyondCounts = (aircraft) => Math.min(1, (aircraft + FULL_WEIGHT_UP_TO) / (2 * aircraft));

/**
 * The points the enemy may spend: the weight of the players' aircraft times the difficulty. Past eight aircraft, the others count for half,
 * whatever the order of the flights.
 * @param {{ type: string, count: number, category?: string }[]} flights
 * @param {{ expected?: number, kind?: string }} players used when no flight is placed
 */
export function threatBudget(flights, players, difficulty, tables) {
  const weight = flights.length
    ? flights.reduce((sum, f) => sum + f.count * aircraftFacts(f.type, tables, f.category).weight, 0)
    : (players.expected || DEFAULT_PLAYERS) * DEFAULT_WEIGHT[players.kind || 'helicopter'];
  return Math.floor(weight * beyondCounts(countAircraft(flights, players)) * tables.threatWeights.difficulty[difficulty] + EPSILON);
}

/** How many aircraft the enemy will meet. */
export const countAircraft = (flights, players) =>
  flights.length ? flights.reduce((sum, f) => sum + f.count, 0) : players.expected || DEFAULT_PLAYERS;

/** Can one of these flights deal with a radar site? */
export function canSuppress(flights, players, tables) {
  if (!flights.length) return players.kind === 'plane';
  return flights.some((f) => aircraftFacts(f.type, tables, f.category).sead === true);
}

/** Slowest cruise speed of the players, which sets how far the objective may be. */
export function cruiseKmh(flights, players, tables) {
  if (!flights.length) return DEFAULT_CRUISE[players.kind || 'helicopter'];
  return Math.min(...flights.map((f) => aircraftFacts(f.type, tables, f.category).cruiseKmh));
}
