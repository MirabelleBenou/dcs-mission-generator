/** The pads that the flights of a side leave and come back to, by the names of the briefing: « FARP-01 », « FARP Paris ». */
import { distance } from '../core/geo.js';

/** A flight that finds no room on a pad starts next to it. */
const BESIDE_M = 500;
const PAD = 'Heliports';

const nameOf = ({ name }, isShip) => (isShip || /FARP|pad/i.test(name) ? name.trim() : `FARP ${name.trim()}`);

/**
 * @param {import('../core/views.js').GroupView[]} all
 * @param {'blue' | 'red'} side
 * @returns {(group: import('../core/views.js').GroupView, point?: import('../core/views.js').PointView) => string | null}  the name of the
 *   pad, or of the ship, that a flight has under it or beside it at a point of its route; null where there is none, or none with a name
 */
export function padsOf(all, side) {
  const ours = all.filter((group) => group.side === side && !group.dead);
  const standing = ours.flatMap(({ category, units }) =>
      units.map((unit) => ({ ...unit, name: unit.name.trim() && nameOf(unit, category === 'ship') })),
    ),
    pads = standing.filter(({ kind }) => kind === PAD);
  const beside = (point) =>
    pads.filter((pad) => distance(pad, point) < BESIDE_M).sort((a, b) => distance(a, point) - distance(b, point))[0];
  return ({ category }, point) => {
    if (!point || point.airbaseId !== null) return null;
    if (point.padUnitId !== null) return standing.find(({ id }) => id === point.padUnitId)?.name || null;
    return (category === 'helicopter' && beside(point)?.name) || null;
  };
}
