/** No more than a hundred things in one sight: what DCS showed of one view, whatever the whole mission has. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { lifeOf } from '../../../src/core/life.js';
import { groups } from '../../../src/core/views.js';
import { lifeFor } from '../../../src/engine/life/index.js';
import { apply, blank, tables } from './mission_kit.js';
import { clearNear, largeBases, terrain } from './theatre.js';

const SIGHT_M = 1500, MOST = 100;
const [at] = largeBases;
const ASKED = { level: 'rich', kinds: ['stands'], where: 'players', seed: 'A' };
/** Players on an airfield, and so many things that somebody has put beside it. */
function scene(many) {
  const beside = clearNear(at), put = (_, i) => ({ op: 'add_static', input: { side: 'red', country: 'USSR', type: 'Cone01',
    pos: { x: beside.x + (i % 20), y: beside.y + Math.floor(i / 20) } } });
  return apply(blank(), [{ op: 'set_date_time', input: { date: '1985-06-15' } }, { op: 'add_flight', input: { side: 'red', country: 'USSR',
    type: 'Mi-24P', count: 2, start: 'parkingCold', airbaseId: at.id, player: true } }, ...Array.from({ length: many }, put)], terrain);
}
const lifeOn = (state) => apply(state, lifeFor(ASKED, { state, terrain, tables }).operations, terrain);
const statics = (state) => groups(state).filter(({ category }) => category === 'static');
const isLife = ({ meta }) => meta?.source === 'life';

test('a base that is full of things already gets fewer, and it is said how many', () => {
  const alone = lifeOn(scene(0)), whole = statics(alone).filter(isLife).length;
  assert.ok(!lifeOf(alone).told?.some(({ code }) => code === 'CROWDED'));
  for (const many of [80, 200]) {
    const before = scene(many), lived = lifeOn(before), all = statics(lived), put = all.filter(isLife), { told, count } = lifeOf(lived);
    for (const one of put) {
      const n = all.filter((other) => distance(one, other) <= SIGHT_M).length;
      assert.ok(n <= MOST, `${one.name}: ${n} things around it`);
    }
    const [{ params }] = told.filter(({ code }) => code === 'CROWDED');
    assert.deepEqual([params.n, params.most, count.statics], [whole - put.length, MOST, put.length]);
    assert.ok(many > MOST || put.length > 0);
    // what stands around an aircraft is not there without it
    const ids = new Set(put.map(({ id }) => id));
    assert.ok(put.every(({ meta }) => meta.set === undefined || ids.has(meta.set)));
  }
});
