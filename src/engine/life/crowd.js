/**
 * Never more than so many things in one sight. DCS on 1 January 2027, one view, 60 pictures a second at most: 53 with 100 things in it, 34
 * with 200, and 60 again with 400 of them behind one's back. Only what is seen at one time costs, whatever the whole mission has.
 */
import { distance } from '../../core/geo.js';
import { groupOfUnit, groups } from '../../core/views.js';

export const MOST_IN_SIGHT = 100;
const IN_SIGHT_M = 1500;

/**
 * The operations without those that would make a crowd, with the statics that the mission has already; what stands around an aircraft
 * that is
 * not put is not put either.
 * @param {{ op: string, input: object }[]} operations as they are put, one static each but for what moves @param {object} state the mission
 * @returns {{ operations: object[], left: Map<string, number> }} `left`: how many were left out, by the code of their base
 */
export function withoutCrowd(operations, state) {
  const standing = groups(state).filter(({ category }) => category === 'static').map(({ x, y }) => ({ x, y }));
  const placeOf = ({ pos, onShip }) => pos ?? groupOfUnit(state, onShip.shipId).units.find(({ id }) => id === onShip.shipId);
  const isBeside = (at) => (one) => distance(one, at) <= IN_SIGHT_M;
  const kept = [], put = [], left = new Map(), now = new Map();
  operations.forEach((operation, index) => {
    if (operation.op !== 'add_static') {
      // what flies or fights is not part of the sight of a base, and comes before all that stands
      kept.push(operation);
      return;
    }
    const { input } = operation, at = placeOf(input), around = put.filter(isBeside(at)), main = mainOf(input);
    const n = 1 + around.length + standing.filter(isBeside(at)).length;
    // it counts in the sight of each of its neighbours, as they do in its own
    if (n > MOST_IN_SIGHT || around.some((one) => one.n >= MOST_IN_SIGHT) || (main !== null && !now.has(main))) {
      left.set(input.meta.site, (left.get(input.meta.site) ?? 0) + 1);
      return;
    }
    around.forEach((one) => one.n++);
    put.push({ x: at.x, y: at.y, n });
    now.set(index, kept.length);
    kept.push(main === null ? operation : { ...operation, input: { ...input, meta: { ...input.meta, set: `$${now.get(main)}.groupId` } } });
  });
  return { operations: kept, left };
}

/** Which operation puts the aircraft that this thing stands around: its place in the list, or null. */
function mainOf({ meta: { set } }) {
  const [, index] = /^\$(\d+)\./.exec(set ?? '') ?? [];
  return index === undefined ? null : Number(index);
}
