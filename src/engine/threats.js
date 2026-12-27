/** What the players should keep out of. One way to say whether a site counts and how far it reaches, for every stage. */

import { distance } from '../core/geo.js';
import { SHORT_ARM_M } from './limits.js';

/** Does this range shape a route, or is it only met on the objective? */
export const isLongArm = (rangeM) => rangeM > SHORT_ARM_M;

/**
 * The circle that a site covers: the range of its weapons, from its outermost piece.
 * @param {{ x: number, y: number, rangeM: number, radiusM?: number }} site
 * @returns {{ x: number, y: number, reachM: number }}
 */
export const circleOf = ({ x, y, rangeM, radiusM = 0 }) => ({ x, y, reachM: rangeM + radiusM });

/** Is this point in the circle, or less than a margin from it? */
export const covers = (circle, point, marginM = 0) => distance(circle, point) < circle.reachM + marginM;
