/**
 * Zones that go with a unit, as the DCS editor writes them: `linkUnit`, the place counted from that unit, and its heading. Once its unit is
 * gone, the numbers of such a zone would be read as a place in the middle of the map.
 */
import { assign, get, list } from './lua.js';
import { mission, putZone } from './edit.js';
import { groupById, groupOfUnit } from './views.js';
import { indexOf, zoneTables } from './walk.js';

const radians = (deg) => ((deg > 180 ? deg - 360 : deg) * Math.PI) / 180;

/** What a zone at a place says when it goes with a unit. */
export const linkedTo = (unit, { x, y }) => ({ linkUnit: unit.id, x: x - unit.x, y: y - unit.y, heading: radians(unit.headingDeg) });
/** What it says when it stays where it is. */
export const heldAt = ({ x, y }) => ({ linkUnit: undefined, x, y, heading: 0 });

const moved = (zone, by) => list(get(zone, 'verticies')).map((c) => ({ x: get(c, 'x') + by.x, y: get(c, 'y') + by.y }));

/**
 * The state after some units went away. A zone that went with one of them stays where the unit was; one of `own` goes on with the first
 * unit of the group, when there is one left.
 * @param {import('./state.js').State} before
 * @param {import('./state.js').State} after
 * @param {Set<number>} own  the zones that go with a group, whichever of its units is there
 */
export function withZonesHeld(before, after, own) {
  const there = indexOf(mission(after)).units;
  const lost = zoneTables(mission(after)).filter((zone) => get(zone, 'linkUnit') !== undefined && !there.has(get(zone, 'linkUnit')));
  return lost.reduce((state, zone) => {
    const group = groupOfUnit(before, get(zone, 'linkUnit'));
    if (!group) return state;
    const unit = group.units.find(({ id }) => id === get(zone, 'linkUnit')),
      left = own.has(get(zone, 'zoneId')) ? groupById(state, group.id)?.units[0] : null;
    if (left) return putZone(state, zone, assign(zone, linkedTo(left, left)));
    const at = { x: unit.x + get(zone, 'x'), y: unit.y + get(zone, 'y') };
    const corners = get(zone, 'verticies') !== undefined && { verticies: moved(zone, unit) };
    return putZone(state, zone, assign(zone, { ...heldAt(at), ...corners }));
  }, after);
}
