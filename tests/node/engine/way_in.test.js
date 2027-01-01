/** The short range is on the way that the players fly, though they turn away from it; where that cannot be, it is not placed. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { offset } from '../../../src/core/geo.js';
import { onTheWayIn } from '../../../src/engine/way-in.js';

const objective = { x: 1000, y: 2000 };
/** Defences whose short range stands `offDeg` from the way that is expected, and players who turn by `turnDeg` when they see it. */
function game({ offDeg, turnDeg, slot = 'short' }) {
  const asked = [];
  const defended = ({ objective: met, approach }, leftOut) => {
    asked.push({ from: approach.arrivalDeg, leftOut });
    const isThere = !leftOut.includes(slot), arrivalDeg = approach.arrivalDeg + (isThere ? turnDeg[asked.length - 1] ?? turnDeg.at(-1) : 0);
    const groups = isThere ? [{ slot, units: [offset(objective, approach.arrivalDeg - offDeg, 2500)] }] : [];
    const flights = [{ part: 'support' }, { part: 'main', route: { arrivalDeg } }];
    return { forces: { groups }, met: { objective: met }, routed: { flights } };
  };
  return { asked, defended };
}
const goal = { objective, approach: { arrivalDeg: 80 } };

test('a site that is in front of the players is left where it is', () => {
  const { asked, defended } = game({ offDeg: 50, turnDeg: [35] });
  assert.equal(onTheWayIn(goal, defended).forces.groups.length, 1);
  assert.deepEqual(asked, [{ from: 80, leftOut: [] }]);
});

test('when they turn away from it, it waits for them on the way that they fly', () => {
  const { asked, defended } = game({ offDeg: 50, turnDeg: [45, 10] });
  const { routed: { flights: [, { route }] }, forces: { groups } } = onTheWayIn(goal, defended);
  assert.deepEqual([asked.map(({ from }) => from), route.arrivalDeg, groups.length], [[80, 125], 135, 1]);
});

test('when they always turn away, there is none, rather than one that guards nothing', () => {
  const { asked, defended } = game({ offDeg: 50, turnDeg: [45] });
  assert.equal(onTheWayIn(goal, defended).forces.groups.length, 0);
  assert.deepEqual(asked.at(-1), { from: 80, leftOut: ['short'] });
  assert.equal(asked.length, 5);
});

test('guns all around, and a site behind the friends who face the enemy, stay where they are', () => {
  const guns = game({ offDeg: 170, turnDeg: [0], slot: 'guns' }), line = game({ offDeg: 170, turnDeg: [0] });
  onTheWayIn(goal, guns.defended);
  onTheWayIn({ ...goal, objective: { ...objective, friends: { x: 0, y: 0 } } }, line.defended);
  assert.deepEqual([guns.asked.length, line.asked.length], [1, 1]);
});
