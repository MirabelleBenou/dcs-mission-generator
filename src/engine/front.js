/**
 * Whose airfields are whose, on a map where nobody said: each is that of the ground where it stands when a line parts the two sides;
 * otherwise the front runs between the base of the players and the objective.
 */

import { distance } from '../core/geo.js';
import { FOREIGN_AIRFIELD_M, FRONT_M } from '../core/limits.js';

const OTHER = { blue: 'red', red: 'blue' };
/** Of airfields that nobody gave to a side: those that the draw may give to one. */
const areFree = ({ heldSides }) => {
  const chosen = new Set(heldSides.map((a) => a.airbaseId));
  return (a) => a.isKnown && !chosen.has(a.id);
};
/** Troops of the other side are there: it stays neutral. */
const isHeldAgainst = ({ groups }, airfield, side) => groups.some((g) => g.side === OTHER[side] && g.category === 'vehicle'
  && distance(g, airfield) < FOREIGN_AIRFIELD_M);

/** The mission as every stage reads it. On a map with a line, the airfields that nobody gave have the side of their ground: `isByLine`. */
export function withLine(mission, line) {
  if (!line) return mission;
  const isFree = areFree(mission);
  const byLine = (a) => {
    const side = line.depthM(a, 'blue') >= 0 ? 'blue' : 'red';
    return a.side === null && isFree(a) && !isHeldAgainst(mission, a, side) ? { ...a, side, isByLine: true } : a;
  };
  return { ...mission, airfields: mission.airfields.map(byLine) };
}

/**
 * The base of the players is theirs, and the airfield that is attacked is the enemy's. The others are of the side that the line gives them;
 * without one, those closer to the base than to the objective are ours, those beyond are the enemy's, and far away they stay neutral. An
 * airfield whose side the file or the user chose is not in the list.
 *
 * @returns {{ airbaseId: number, side: 'blue'|'red' }[]}
 */
export function drawFront({ mission, line, order, enemy }, { bases, objective }) {
  // men are taken to our own side: the front runs just beyond the place, and not halfway to it
  const [base] = bases, foe = objective.foe ?? objective;
  const homes = new Set(bases.map((b) => b.airfield && b.airfield.id));
  const isFree = areFree(mission);
  const sideOf = (airfield) => {
    if (homes.has(airfield.id)) return order.side;
    if (objective.airfield && objective.airfield.id === airfield.id) return enemy;
    if (line) return airfield.isByLine ? airfield.side : null;
    const [fromBase, fromObjective] = [distance(airfield, base), distance(airfield, foe)];
    return Math.min(fromBase, fromObjective) > FRONT_M ? null : fromBase < fromObjective ? order.side : enemy;
  };
  return mission.airfields.filter((a) => (a.side === null || a.isByLine) && a.isKnown && (isFree(a) || homes.has(a.id)))
    .map((a) => ({ airbaseId: a.id, side: sideOf(a), airfield: a }))
    .filter(({ side, airfield }) => side && !isHeldAgainst(mission, airfield, side)).map(({ airbaseId, side }) => ({ airbaseId, side }));
}

/** The mission with its front: from here on, each airfield is on its side. */
export function withFront(mission, front) {
  const sides = new Map(front.map(({ airbaseId, side }) => [airbaseId, side]));
  return { ...mission, airfields: mission.airfields.map((a) => (sides.has(a.id) ? { ...a, side: sides.get(a.id) } : a)) };
}
