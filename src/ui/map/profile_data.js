/**
 * What the ground profile of the Route Planner is given to read: the route of a group of ours, what fires on it, and our own terrain when
 * the relief of DCS does not answer. Pure: rp.js knows the Route Planner, profile.js follows the page.
 *
 * @typedef {{ lat: number, lon: number }} Spot
 * @typedef {{ m: number, brg: number, n: number, lat: ArrayLike<number>, lon: ArrayLike<number>, g: ArrayLike<number>, hi: number,
 *   cum: number, safe: Object | null }} Leg  the ground under a leg: `n` steps of the same length, `hi` the place of the highest, NaN in
 *   `g` where it is not known
 */
import { lengthInCircle } from '../../core/geo.js';
import { isAircraft } from '../../core/kinds.js';
import { linesOf } from '../../core/power-lines.js';
import { roadLegs } from '../../core/route.js';
import { groups } from '../../core/views.js';
import { systemsOf } from '../../export/systems.js';
import { mainFlightOf, teamOf } from '../../core/team.js';
import { groupOfRef, groupTitle } from '../titles.js';

const TILE_PX = 256;
const FOE = { blue: 'red', red: 'blue' };

/** Every other point of a flight is on the ground: its start from a stand, a runway or a field, and its landing. */
const IN_THE_AIR = ['turningPoint', 'flyOver'];

const isFlight = ({ category }) => isAircraft(category);
const goesSomewhere = ({ category, route }) => route.length > 1 && (isAircraft(category) || category === 'vehicle');

/** How many groups have a route on the map. */
export const countRoutes = state => groups(state).filter(({ route }) => route.length > 1).length;

/** The flight of players that the hour of a mission is set by, or else the first one that has a route; null without any. */
export function mainFlight(state) {
  const all = groups(state);
  return mainFlightOf(teamOf(state, all), all.filter(group => group.players > 0 && isFlight(group) && goesSomewhere(group)));
}

/** The group whose route is shown: the chosen one, or else the first one over the objective. */
export function groupToShow(state, chosen) {
  const group = chosen && groupOfRef(state, chosen);
  return group && goesSomewhere(group) ? group : mainFlight(state);
}

const wayKey = (from, to) => [from, to].map(({ lat, lon }) => `${lat},${lon}`).join('>');

/**
 * @param {import('../../core/views.js').GroupView} group @param {Object | null} terrain
 * @param {(point: { x: number, y: number }) => Spot} toSpot
 * @returns {{ key: string, name: string, rolls: boolean, points: Object[], lines: { leg: number, share: number }[],
 *   wayOf: (from: Spot, to: Spot) => Spot[] | undefined }}
 *   `rolls`: it stays on the ground; `wayOf`: the road between two of its points, when they are joined by one
 */
export function routeOf(group, terrain, toSpot) {
  const rolls = !isFlight(group), ways = new Map();
  // a file gives no altitude, or that of the sea, to what stands on the ground: it is as high as the ground there
  const points = group.route.map(({ x, y, name, type, altM, altRef }) => ({ ...toSpot({ x, y }), name,
    ...(rolls || !IN_THE_AIR.includes(type) ? { alt: 0, altRef: 'AGL' } : { alt: altM, altRef }) }));
  for (const { from, to, points: road } of rolls ? roadLegs(group.route, terrain) : []) {
    if (road) ways.set(wayKey(points[from], points[to]), [points[from], ...road.map(toSpot), points[to]]);
  }
  const lines = rolls ? [] : linesUnder(group.route, terrain);
  return { key: `group ${group.id}`, name: groupTitle(group), rolls, points, lines, wayOf: (from, to) => ways.get(wayKey(from, to)) };
}

/** Where a route passes a power line that we know: on which leg, as `heightAlong` counts them, and how much of it is behind. */
function linesUnder(route, terrain) {
  return route.slice(1).flatMap((to, i) => {
    const lengthM = Math.hypot(to.x - route[i].x, to.y - route[i].y);
    return (linesOf(terrain)?.crossings(route[i], to) ?? []).map(({ alongM }) => ({ leg: i + 1, share: alongM / lengthM }));
  });
}

/**
 * The groups of the other side that can fire on a flight on its way.
 * @returns {{ key: string, name: string, system: string, x: number, y: number }[]}  `system`: an id of src/export/systems.js
 */
export function threatsOn(state, flight) {
  const legs = flight.route.slice(1).map((to, i) => [flight.route[i], to]);
  return groups(state).filter(({ side, category }) => side === FOE[flight.side] && category === 'vehicle').flatMap(({ x, y, units }) => {
    const [system] = systemsOf(units.map(({ type }) => type));
    if (!system?.fireM || !legs.some(([from, to]) => lengthInCircle(from, to, { x, y }, system.fireM) > 0)) return [];
    return [{ key: `${system.id} ${x} ${y}`, name: system.label, system: system.id, x, y }];
  });
}

/**
 * The leg of a road: its pieces are read one after the other, then put in steps of one length.
 * @param {Spot[]} way @param {(from: Spot, to: Spot) => Promise<Leg>} read
 * @returns {Promise<Leg>}
 */
export async function readAlong(way, read) {
  const pieces = [];
  for (let i = 1; i < way.length; i++) pieces.push(await read(way[i - 1], way[i]));
  const total = key => pieces.reduce((sum, piece) => sum + piece[key], 0), m = total('m'), n = total('n');
  const leg = { m, brg: pieces[0].brg, n, lat: new Float64Array(n + 1), lon: new Float64Array(n + 1), g: new Float32Array(n + 1), hi: -1,
    cum: 0, safe: null };
  let at = 0, before = 0;
  for (let j = 0; j <= n; j++) {
    const far = m * j / n;
    while (at < pieces.length - 1 && far >= before + pieces[at].m) before += pieces[at++].m;
    const piece = pieces[at], k = piece.m ? Math.min(piece.n, Math.round((far - before) / piece.m * piece.n)) : 0;
    for (const key of ['lat', 'lon', 'g']) leg[key][j] = piece[key][k];
    if (leg.g[j] > (leg.hi < 0 ? -Infinity : leg.g[leg.hi])) leg.hi = j;
  }
  return leg;
}

/**
 * How high the flight is at each sample of the ground under its route. Between two points that are counted from the ground, it goes over
 * the relief as DCS makes it do: what it keeps is its height above the ground. Between two others, it is a straight line.
 * @param {{ legs: (Leg | null)[], flat: { N: number, d: ArrayLike<number>, g: ArrayLike<number>, leg: ArrayLike<number> }, gp: number[] }}
 *   read  the ground under the route: `flat` holds the samples of all its legs, `gp` the ground at each point
 * @param {{ alt: number, altRef: string }[]} points
 * @returns {(sample: number) => number} metres above the sea
 */
export function heightAlong({ legs, flat, gp }, points) {
  const heights = points.map(({ alt, altRef }, i) => alt + (altRef === 'AGL' ? gp[i] || 0 : 0));
  return k => {
    const i = flat.leg[k], { cum, m } = legs[i], share = m ? (flat.d[k] - cum) / m : 0, [from, to] = [points[i - 1], points[i]];
    const hugs = from.altRef === 'AGL' && to.altRef === 'AGL' && Number.isFinite(flat.g[k]);
    return hugs ? flat.g[k] + from.alt + (to.alt - from.alt) * share : heights[i - 1] + (heights[i] - heights[i - 1]) * share;
  };
}

/**
 * The parts of a route that a threat sees and can fire on, at the altitude of the flight.
 * @param {Object} read @param {{ alt: number, altRef: string }[]} points  as for heightAlong()
 * @param {(sample: number, altitudeM: number) => boolean} isSeen
 * @returns {{ d0: number, d1: number }[]}  in metres from the start
 */
export function seenParts(read, points, isSeen) {
  const { flat } = read, parts = [], heightAt = heightAlong(read, points);
  let open = null;
  for (let k = 0; k < flat.N; k++) {
    const seen = isSeen(k, heightAt(k));
    if (seen && !open) parts.push(open = { d0: flat.d[k], d1: flat.d[k] });
    else if (seen) open.d1 = flat.d[k];
    else open = null;
  }
  return parts;
}

/**
 * Our terrain in the form of a tile of the relief: its altitudes, row after row from the north-west corner; NaN where it is not known.
 * @param {{ z: number, x: number, y: number }} tile @param {(spot: Spot) => number | null} altitudeAt
 */
export function groundTile({ z, x, y }, altitudeAt) {
  const altitudes = new Float32Array(TILE_PX * TILE_PX), side = TILE_PX * 2 ** z;
  for (let row = 0; row < TILE_PX; row++) {
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y * TILE_PX + row + 0.5) / side))) * 180 / Math.PI;
    for (let column = 0; column < TILE_PX; column++) {
      const lon = (x * TILE_PX + column + 0.5) / side * 360 - 180;
      altitudes[row * TILE_PX + column] = altitudeAt({ lat, lon }) ?? NaN;
    }
  }
  return altitudes;
}
