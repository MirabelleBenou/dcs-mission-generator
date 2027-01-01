/** An ensemble as the plan and the preview in 3D draw a group: a flat list of units, x ahead and y to the right. */
import { sideFor } from '../../../core/ensembles.js';

/** @param {import('../../../core/ensembles.js').Ensemble} ensemble @param {string} [side]  the one that it is given to */
export const ensembleUnits = (ensemble, side = ensemble.side) => ensemble.groups.flatMap(({ category, of, units }) => units
  .map(({ type, ahead, right, headingDeg }) => ({ type, category, x: ahead, y: right, headingDeg, side: sideFor(of, side) })));
