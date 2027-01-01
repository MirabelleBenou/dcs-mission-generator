/** A forward pad, for helicopters whose airfields are all too far: behind our lines, with the trucks that refuel and arm them. */

import { distance, headingTo } from '../core/geo.js';
import { LINE_M, isNearLine } from '../core/power-lines.js';
import { circleOf, covers } from '../core/threats.js';
import { ourGround } from './line.js';
import { createNamer } from './names.js';
import { findSite } from './place.js';
import { createRandom } from './random.js';

/** From the objective: far enough to be behind the lines, near enough to come back there twice in a session. */
const AWAY_M = [30000, 45000];
/** The way there and back fits in the session with some room left. */
const SHARE_OF_REACH = 0.9;
const SPREAD_DEG = 70;
/** With a front line in between, the pad is behind it all the same, as far as the session allows. */
const BEHIND_LINE_M = 12000;
const ROAD_WITHIN_M = 2500;
/** Nobody of the enemy is close enough to shell it, nor to take it. */
const ENEMY_M = 15000;
/** Its pads, and the trucks behind them where `add_farp` looks first. */
const PADS_M = [[0, 0], [50, 50], [50, -50], [-50, 50], [-50, -50]];
const TRUCKS = { behindM: -80, acrossM: [-25, -10, 10, 25] };
const PIECES = [
  ...PADS_M.map(([x, y]) => ({ type: 'FARP', category: 'static', part: 'static', x, y, headingDeg: 0 })),
  ...TRUCKS.acrossM.map((y) => ({ type: 'Ural-375', category: 'vehicle', part: 'support', x: TRUCKS.behindM, y, headingDeg: 0 })),
];
const RADIUS_M = 130;
/** From its middle to its furthest pad. */
const PADS_REACH_M = Math.max(...PADS_M.map(([x, y]) => Math.hypot(x, y)));
/** The places that a pad has for a flight: `add_flight` puts it there with `padId`. */
export const PAD_PLACES = 4;

/**
 * @param {object} world
 * @param {{ x: number, y: number }} target the objective, or the place that was asked
 * @param {{ x: number, y: number }|undefined} home the airfield that is too far: the pad is on its side
 * @returns {{ x: number, y: number, airfield: null, pad: { x: number, y: number, name: string, isNew: true, headingDeg: number } }|null} a
 *   base, or null when no ground holds it
 */
export function forwardPad(world, target, home) {
  const { mission, order, enemy, players: { reach } } = world;
  const [nearest, farthest] = AWAY_M;
  const lineM = world.line ? world.line.depthM(target, enemy) + BEHIND_LINE_M : 0;
  const maxM = Math.min(Math.max(farthest, lineM), reach.maxM * SHARE_OF_REACH);
  const foes = mission.groups.filter((g) => g.side === enemy && g.category === 'vehicle' && !g.dead);
  const isOurs = ourGround(world);
  const accept = (p) => isOurs(p) && !foes.some((g) => distance(g, p) < ENEMY_M)
    && !mission.threats.some((t) => covers(circleOf(t), p, ENEMY_M)) && !isNearLine(world.terrain, p, LINE_M.clearM + PADS_REACH_M);
  const area = {
    centre: target, minM: Math.min(nearest, maxM * 0.8), maxM, ...(home && { headingDeg: headingTo(target, home), spreadDeg: SPREAD_DEG }),
  };
  const rules = { side: order.side, face: target, roadWithinM: ROAD_WITHIN_M, accept };
  const site = findSite(createRandom(order.seed, 'farp', 0), world, { units: PIECES, radiusM: RADIUS_M }, area, rules);
  if (!site) return null;
  const { x, y, headingDeg } = site;
  return { x, y, airfield: null, pad: { x, y, headingDeg, name: createNamer(mission.names)('farp'), isNew: true } };
}

/** The ground that a new pad takes: whoever starts beside it, and whoever is placed later, stays off it. */
export const groundOf = ({ x, y }) => ({ x, y, radiusM: RADIUS_M, units: PIECES.map((u) => ({ ...u, x: x + u.x, y: y + u.y })) });
