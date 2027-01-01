/** Where a new group looks. No DOM: the tests and the assistant ask it in Node. */
import { headingTo } from '../../core/geo.js';
import { groupById, groups } from '../../core/views.js';

const OTHER = { blue: 'red', red: 'blue' };

/**
 * Where a new group looks: to the objective when it is of the other side, or to the first flight of players of the other side; north when
 * there is neither.
 */
export function facing(state, side, point) {
  const { objective } = state.meta, aim = objective?.group && groupById(state, objective.group);
  const foe = aim?.side === OTHER[side] ? aim : groups(state).find(group => group.side === OTHER[side] && group.players);
  return foe ? Math.round(headingTo(point, foe)) : 0;
}
