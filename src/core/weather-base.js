/**
 * The base that the wind is said for: that of the players. DCS sets the wind for the level of the sea, so the same setting blows harder
 * over a higher base.
 *
 * @typedef {{ airbaseId: number | null, x: number, y: number, groundM: number | null }} Base  `groundM`: its altitude, null when nobody
 *   knows it; 0 for a deck
 */
import { get } from './lua.js';
import { isAircraft } from './kinds.js';
import { groupOfUnit, groups, startsFrom, weather } from './views.js';
import { turnBetween, windAt } from './wind.js';

const FLYING = 'turningPoint';
const KNOT = 1.852;
/** Over this, a helicopter has trouble to hover and to land. */
const STRONG_KMH = 20 * KNOT;
/** Where helicopters fly between two places. */
export const LOW_FLIGHT_M = 300;
/** When two layers differ by more, DCS goes through a wind of almost nothing between them. */
const TURN_DEG = 30;
const CALM_KMH = 5 * KNOT; // the direction of a light wind does not count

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
  const flight = groups(state).find(
    (group) => group.players && isAircraft(group.category) && group.route[0]?.type !== FLYING && (!side || group.side === side),
  );
  if (!flight) return null;
  const { x, y, units, route } = flight,
    onDeck = groupOfUnit(state, units[0].linkedTo ?? route[0].padUnitId)?.category === 'ship';
  return { airbaseId: startsFrom(flight) || null, x, y, groundM: onDeck ? 0 : groundOf(terrain, { x, y }) };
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
 * What is to be looked at in the winds, in the form of the checks: `[{ params, refs }]`. Nothing of a weather that came with the file and
 * that nobody touched.
 * @param {{ state: import('./state.js').State, terrain: object | null }} ctx
 */
export function windProblems({ state, terrain }) {
  const opened = state.archive?.docs.mission.root,
    now = weather(state);
  if (now.dynamic || (opened && get(opened, 'weather') === get(state.docs.mission.root, 'weather'))) return [];
  const refs = helicopters(state).map(({ id }) => ({ kind: 'group', id }));
  return windWarnings(state, now.winds, baseOfPlayers(state, terrain)?.groundM ?? 0).map((params) => ({
    params,
    refs: params.code === 'WIND_STRONG' ? refs : [],
  }));
}

/**
 * WIND_STRONG: `knots` at 300 m above the base, too much for the helicopters of the players. WIND_TURNS: `deg` between two layers; `why`
 * says which, `low` under 2000 m or `high` over it.
 * @returns {{ code: string }[]}
 */
export function windWarnings(state, winds, groundM) {
  const { speedKmh } = windAt(winds, groundM, LOW_FLIGHT_M),
    strong = speedKmh > STRONG_KMH && helicopters(state).length > 0;
  const turns = ['low', 'high'].flatMap((why, i) => {
    const [below, above] = winds.slice(i),
      deg = Math.round(turnBetween(below, above));
    return Math.min(below.speedKmh, above.speedKmh) >= CALM_KMH && deg > TURN_DEG ? [{ code: 'WIND_TURNS', why, deg }] : [];
  });
  return [...(strong ? [{ code: 'WIND_STRONG', knots: Math.round(speedKmh / KNOT) }] : []), ...turns];
}

const helicopters = (state) => groups(state).filter((group) => group.players && group.category === 'helicopter');
