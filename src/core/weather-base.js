/**
 * The base that the wind is said for: that of the players. DCS sets the wind for the level of the sea, so the same setting blows harder
 * over a higher base.
 *
 * @typedef {{ airbaseId: number | null, x: number, y: number, groundM: number | null }} Base  `groundM`: its altitude, null when nobody
 *   knows it; 0 for a deck
 */
import { isAircraft } from './kinds.js';
import { HELICOPTER_WIND_KMH } from './limits.js';
import { groupOfUnit, groups, startsFrom, weather } from './views.js';
import { turnBetween, windAt } from './wind.js';

const FLYING = 'turningPoint';
/** When two layers differ by more, DCS goes through a wind of almost nothing between them. */
const TURN_DEG = 30;
const CALM_KMH = 9; // the direction of a light wind does not count

/** The altitude of a place, or null. @param {object | null} terrain @param {{ x: number, y: number }} point */
export const groundOf = (terrain, point) => terrain?.altitudeM?.(point) ?? null;

/**
 * Where the first flight of players starts from the ground, or null.
 * @param {import('./state.js').State} state
 * @param {object | null} terrain
 * @param {string} [side]  that of the players, when there are some on both
 * @returns {Base | null}
 */
export function baseOfPlayers(state, terrain, side) {
  const [flight] = onTheGround(state, side);
  return flight ? baseOf(state, terrain, flight) : null;
}

/** The flights of players that start from the ground. */
const onTheGround = (state, side) =>
  groups(state).filter(
    (group) => group.players && isAircraft(group.category) && group.route[0]?.type !== FLYING && (!side || group.side === side),
  );

function baseOf(state, terrain, flight) {
  const { x, y, units, route } = flight,
    onDeck = groupOfUnit(state, units[0].linkedTo ?? route[0].padUnitId)?.category === 'ship';
  return { airbaseId: startsFrom(flight) || null, x, y, groundM: onDeck ? 0 : groundOf(terrain, { x, y }) };
}

/**
 * The wind that really blows at 10 m where each flight of players starts. Nothing at the level of the sea, where it is that of the
 * setting, nor where nobody knows the altitude, nor in a dynamic weather.
 * @returns {{ groupId: number, airbaseId: number | null, fromDeg: number, speedKmh: number }[]}
 */
export function windsAtStarts(state, terrain, side) {
  const now = weather(state);
  if (now.dynamic) return [];
  const starts = onTheGround(state, side).map((flight) => ({ flight, base: baseOf(state, terrain, flight) }));
  return starts
    .filter(({ base }) => base.groundM)
    .map(({ flight, base }) => ({ groupId: flight.id, airbaseId: base.airbaseId, ...windAt(now.winds, base.groundM) }));
}

/** The weather with the wind that really blows at 10 m on the base of the players, in the place of the lowest setting. */
export function weatherOnBase(state, terrain, side) {
  const now = weather(state),
    groundM = baseOfPlayers(state, terrain, side)?.groundM;
  if (now.dynamic || !groundM) return now;
  const [low, ...high] = now.winds;
  return { ...now, winds: [{ ...low, ...windAt(now.winds, groundM) }, ...high] };
}

/**
 * What to look at in the winds before one flies. WIND_STRONG: on the base, for the helicopters of the players. WIND_TURNS: `deg` between
 * two layers; `why` says which, `low` under 2000 m or `high` over it.
 * @param {import('./state.js').State} state
 * @param {import('./wind.js').Setting[]} winds
 * @param {number} groundM  the altitude of the base
 * @returns {{ code: string }[]}
 */
export function windWarnings(state, winds, groundM) {
  const isStrong = windAt(winds, groundM).speedKmh > HELICOPTER_WIND_KMH,
    fly = groups(state).some((group) => group.players && group.category === 'helicopter');
  const turns = ['low', 'high'].flatMap((why, i) => {
    const [below, above] = winds.slice(i),
      deg = Math.round(turnBetween(below, above));
    return Math.min(below.speedKmh, above.speedKmh) >= CALM_KMH && deg > TURN_DEG ? [{ code: 'WIND_TURNS', why, deg }] : [];
  });
  return [...(isStrong && fly ? [{ code: 'WIND_STRONG' }] : []), ...turns];
}
