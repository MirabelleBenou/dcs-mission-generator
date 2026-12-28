import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { namesFor } from '../../../src/export/names.js';
import { GOAL, Mission, ROUTE } from './missions.js';

const SA6 = ['Kub 1S91 str', 'Kub 2P25 ln'];
const titleOf = ({ name, category }) => (category === 'static' ? 'A depot' : name);

/** A strike, with an SA-6 that everybody knows and an SA-8 that is hidden on the F10 map. */
function mission() {
  const m = new Mission();
  m.objective({ group: m.building('red', GOAL, 'Tank') });
  m.vehicles('red', { x: GOAL.x + 4000, y: GOAL.y }, SA6, { name: 'North wall' });
  m.vehicles('red', { x: GOAL.x - 4000, y: GOAL.y }, ['Osa 9A33 ln'], { name: 'Trapdoor', hidden: true });
  m.flight('blue', 'HIND 1', 'UH-1H', 2, ROUTE, { base: 38 });
  return m.state;
}

function told(intel) {
  const state = mission(),
    { toldAs, untold } = namesFor(state, { intel, side: 'blue' }, titleOf);
  const nameOf = (name) => toldAs(groups(state).find((group) => group.name === name));
  return { known: nameOf('North wall'), hidden: nameOf('Trapdoor'), side: untold.side, names: new Set(untold.names) };
}

test('what the briefing gives is called by its weapon, what it hides has no name', () => {
  const { known, hidden, side, names } = told('known');
  assert.deepEqual([known, hidden, side], ['SA-6', null, 'blue']);
  // the name of a group is a secret even when its weapon is known: it may say where it is
  assert.deepEqual([...['North wall', 'Trapdoor', 'SA-8'].map((name) => names.has(name)), names.has('SA-6')], [true, true, true, false]);
});

test('without intelligence, no weapon has a name; the objective keeps its own', () => {
  const { known, hidden, names } = told('none');
  assert.deepEqual([known, hidden, names.has('SA-6'), names.has('SA-8'), names.has('A depot')], [null, null, true, true, false]);
});

test('when everything is told, nothing is a secret', () => {
  const { known, hidden, names } = told('exact');
  assert.deepEqual([known, hidden, names.size], ['SA-6', 'SA-8', 0]);
});
