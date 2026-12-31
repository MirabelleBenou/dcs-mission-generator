/**
 * Where a radar aircraft or a tanker goes when nobody says all of it: its circuit, its height and its speed, a channel and a frequency that
 * nobody has. `supportInput` makes the whole input of `add_support`: the screen and the generator both take it from here.
 */
import { distance, headingTo, normalDeg, offset } from './geo.js';
import { shipRadio } from './ships.js';
import { postOf, supportOf, supportTypes, supports, trueKmh } from './support.js';
import { groupById, groups } from './views.js';

const OTHER_SIDE = { blue: 'red', red: 'blue' };
/** The length of a circuit that nobody measured: some 32 nautical miles, five minutes or so for each leg. */
export const USUAL_LENGTH_M = 60000;
const SHORTER = [1, 2 / 3, 1 / 2, 1 / 3, 1 / 5, 1 / 10];

const isOnMap = (terrain, place) => !terrain || terrain.ground(place) !== 'outside';

/** Where the other side is, seen from a place: its objective, else the middle of its groups, or null. */
function foeOf(state, side) {
  const { objective } = state.meta,
    aim = objective?.group && groupById(state, objective.group);
  if (aim?.side === OTHER_SIDE[side]) return aim;
  const theirs = groups(state).filter((group) => group.side === OTHER_SIDE[side]);
  if (!theirs.length) return null;
  const mean = (axis) => theirs.reduce((sum, group) => sum + group[axis], 0) / theirs.length;
  return { x: mean('x'), y: mean('y') };
}

/**
 * The other end of a circuit, from the first one: along the front, which is across the way to the other side; to the east when there is
 * nobody. Of the two ways, the first one that stays on the map; near its edge, a shorter circuit does.
 * @returns {{ x: number, y: number }}
 */
export function otherEnd({ state, terrain }, { side, from, lengthM = USUAL_LENGTH_M }) {
  const foe = foeOf(state, side),
    across = foe && distance(from, foe) > 1 ? normalDeg(headingTo(from, foe) + 90) : 90,
    ends = SHORTER.flatMap((share) => [across, normalDeg(across + 180)].map((heading) => offset(from, heading, lengthM * share)));
  return ends.find((end) => isOnMap(terrain, end)) ?? ends[0];
}

// ---------------------------------------------------------------- what nobody has

/**
 * The channels that a new tanker tries, in this order. In Y first: the airfields and the ships of DCS are in X. Not 1 to 16 nor 60 to 69,
 * that real beacons leave to the transponders.
 */
const range = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => first + i);
const CHANNELS = [...range(51, 59), ...range(17, 50), ...range(70, 126)];

/** The channels of the tankers and of the ships of the mission, whatever their band. */
export function channelsInUse({ state, tables }, exceptId = null) {
  const ofTankers = supports(state).filter(({ id }) => id !== exceptId).map((group) => supportOf({ state, tables }, group).tacan?.channel),
    ofShips = groups(state).filter(({ category }) => category === 'ship')
      .flatMap(({ units }) => units.map(({ id }) => shipRadio(state, id).tacan?.channel));
  return new Set([...ofTankers, ...ofShips].filter(Number.isFinite));
}

/** A channel that no other tanker and no ship has. */
export function freeTacan(ctx, exceptId = null) {
  const taken = channelsInUse(ctx, exceptId);
  return { channel: CHANNELS.find((channel) => !taken.has(channel)) ?? CHANNELS[0], band: 'Y' };
}

/** Past the towers of the maps, in the band that nearly every aircraft has: the first whole megahertz that nobody speaks on. */
const FIRST_MHZ = 270,
  LAST_MHZ = 398;
export function freeMhz({ state }) {
  const taken = groups(state).flatMap(({ frequencyMhz, category, units }) => [frequencyMhz,
    ...(category === 'ship' ? units.map(({ id }) => shipRadio(state, id).towerMhz) : [])]).filter(Number.isFinite);
  const isFree = (mhz) => taken.every((other) => Math.abs(other - mhz) >= 1);
  return range(FIRST_MHZ, LAST_MHZ).find(isFree) ?? FIRST_MHZ;
}

// ---------------------------------------------------------------- the whole of it

/**
 * The input of `add_support` for a radar aircraft or a tanker, or null when the side has no such aircraft.
 * @param {{ state: object, tables: object, terrain: object | null }} ctx
 * @param {{ side: 'blue' | 'red', kind: import('./support.js').SupportKind, from: { x: number, y: number }, to?: { x: number, y: number },
 *   type?: string, country?: string }} wanted  `from`: one end of the circuit; `to`: the other one, along the front when it is not said;
 *   `type`: the first of those of the year; what else `add_support` takes goes with it as it is
 */
export function supportInput(ctx, { side, kind, from, to, type, country, ...more }) {
  const types = supportTypes(ctx, { side, kind, country }),
    chosen = type === undefined ? types[0] : types.find((one) => one.type === type);
  if (!chosen) return null;
  return { side, country: chosen.country, type: chosen.type, from, to: to ?? otherEnd(ctx, { side, from }), ...more };
}

/** The height and the true speed that a type starts from. */
export function usualLevel(tables, type) {
  const { altM, knots } = postOf(tables, type);
  return { altM, speedKmh: Math.round(trueKmh(knots, altM)) };
}
