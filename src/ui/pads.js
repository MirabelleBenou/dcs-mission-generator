/** The pads where a flight of helicopters can come down, and the decks of the ships. */
import { distance } from '../core/geo.js';
import { deckTakes } from '../core/hulls.js';
import { loadTables } from '../core/tables.js';
import { groups } from '../core/views.js';
import { message } from './kit.js';
import { warningText } from './refusals.js';
import { groupTitle } from './titles.js';

const NEAR_M = 300;          // a point that is put by hand on a pad

/**
 * The pad or the deck of its side that lies under a point of a flight, the closest one; null without any that takes it.
 * @param {Object} state @param {import('../core/views.js').GroupView} flight @param {{ x: number, y: number }} point
 * @param {number} [withinM]
 * @returns {{ id: number, name: string } | null}
 */
export function padUnder(state, { side, category, units: [{ type }] }, point, withinM = 0) {
  const tables = loadTables(), takes = (group, unit) => (group.category === 'ship' ? deckTakes(tables, unit.type, category, type)
    : unit.kind === 'Heliports' && category === 'helicopter');
  const [closest] = groups(state).filter(group => ['static', 'ship'].includes(group.category) && group.side === side)
    .flatMap(group => group.units.filter(unit => takes(group, unit))
      .map(unit => ({ id: unit.id, name: group.category === 'ship' ? unit.name : groupTitle(group), far: distance(unit, point) })))
    .filter(({ far }) => far <= Math.max(NEAR_M, withinM)).sort((a, b) => a.far - b.far);
  return closest ? { id: closest.id, name: closest.name } : null;
}

/** The flight comes down on the pad at this point, fills up and arms. @returns {boolean} was it done? */
export function landOn(session, groupId, index, padId) {
  const result = session.run('set_waypoint', { groupId, index, type: 'landRefuelRearm', padId }, 'op.landing');
  if (result.ok && result.warnings.length) message(`⚠ ${warningText(result.warnings[0])}`);
  return result.ok;
}
