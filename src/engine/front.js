/** Whose airfields are whose, on a map where nobody said: the front runs between the base of the players and the objective. */

import { distance } from '../core/geo.js';
import { FOREIGN_AIRFIELD_M, FRONT_M } from '../core/limits.js';

/**
 * The base of the players and the airfields closer to it than to the objective are theirs; the one that is attacked and those beyond are
 * the enemy's; far away, they stay neutral. An airfield whose side the file or the user chose is not in the list.
 *
 * @returns {{ airbaseId: number, side: 'blue'|'red' }[]}
 */
export function drawFront({ mission, order, enemy }, { bases, objective }) {
  const [base] = bases;
  const homes = new Set(bases.map((b) => b.airfield && b.airfield.id));
  const chosen = new Set(mission.heldSides.map((a) => a.airbaseId));
  const other = { [order.side]: enemy, [enemy]: order.side };
  const sideOf = (airfield) => {
    if (homes.has(airfield.id)) return order.side;
    if (objective.airfield && objective.airfield.id === airfield.id) return enemy;
    const [fromBase, fromObjective] = [distance(airfield, base), distance(airfield, objective)];
    return Math.min(fromBase, fromObjective) > FRONT_M ? null : fromBase < fromObjective ? order.side : enemy;
  };
  const isHeldBy = (airfield, side) => mission.groups.some((g) => g.side === side && g.category === 'vehicle'
    && distance(g, airfield) < FOREIGN_AIRFIELD_M);
  return mission.airfields.filter((a) => a.side === null && a.isKnown && (!chosen.has(a.id) || homes.has(a.id)))
    .map((a) => ({ airbaseId: a.id, side: sideOf(a), airfield: a }))
    .filter(({ side, airfield }) => side && !isHeldBy(airfield, other[side])).map(({ airbaseId, side }) => ({ airbaseId, side }));
}

/** The mission with its front: from here on, each airfield is on its side. */
export function withFront(mission, front) {
  const sides = new Map(front.map(({ airbaseId, side }) => [airbaseId, side]));
  return { ...mission, airfields: mission.airfields.map((a) => (sides.has(a.id) ? { ...a, side: sides.get(a.id) } : a)) };
}
