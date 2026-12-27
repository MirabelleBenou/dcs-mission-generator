/** Helicopter pads that the user put on the map: a flight of helicopters may start beside one, on the ground, engines off. */

import { travel } from './geometry.js';

/** Far enough from the pad and its tents for the rotors, near enough to walk. */
const AWAY_M = [90, 130, 170, 210, 260, 320, 400];
const HEADINGS_DEG = [90, 45, 135, 0, 180, 270, 315, 225];
/** The operation that adds the flight puts its aircraft in a row to the east of the first one, never further apart than this. */
const ROW = { eachM: 35, stepM: 10 };

/** The pads of a side, as the generator needs them. */
export const isPad = ({ category, dead, units }) => category === 'static' && !dead && units.some(({ kind }) => kind === 'Heliports');

/**
 * A base beside a pad for so many helicopters, on open ground, or null.
 * @param {{ x: number, y: number, name: string }} pad
 */
export function besidePad(ground, { x, y, name }, count) {
  for (const metres of AWAY_M) {
    for (const headingDeg of HEADINGS_DEG) {
      const lead = travel({ x, y }, headingDeg, metres);
      if (ground.holds(rowFrom(lead, count))) return { x: lead.x, y: lead.y, airfield: null, pad: { x, y, name } };
    }
  }
  return null;
}

/** Everything that the row may cover, whatever the size of the type. */
export const rowFrom = ({ x, y }, count) => Array.from({ length: (count - 1) * ROW.eachM / ROW.stepM + 1 }, (_, i) => (
  { x, y: y + i * ROW.stepM, category: 'vehicle', part: 'static' }));
