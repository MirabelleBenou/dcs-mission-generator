import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../../src/core/geo.js';
import { headingOf, placeNamed, pointOf, spotReport, wayReport, whereabouts, withPoints } from '../../../../src/ui/assistant/places.js';
import { blankDraft, change, env, syria } from './kit.js';

const where = { state: blankDraft().state, ...env };
const refusal = (run) => {
  try {
    run();
  } catch ({ code, params }) {
    return { code, params };
  }
  return null;
};

test('a place answers to its name in French, in English, and to what sounds like it', () => {
  const named = (name) => placeNamed(where, name).name;
  assert.deepEqual(['Alep', 'aleppo', 'Lattaquié', 'Damas', 'Homs', 'Kuweires'].map(named),
    ['Aleppo', 'Aleppo', 'Latakia', 'Damascus', 'Homs', 'Kuweires']);
  assert.deepEqual(refusal(() => named('Nowhereville')), { code: 'PLACE_NOT_FOUND', params: { place: 'Nowhereville' } });
});

test('a distance and a direction go from the place', () => {
  const homs = placeNamed(where, 'Homs');
  for (const towards of ['N', 'north', 0, '0']) {
    const point = pointOf(where, { place: 'Homs', towards, km: 12 });
    assert.ok(Math.abs(point.x - homs.x - 12000) < 2 && Math.abs(point.y - homs.y) < 2, String(towards));
  }
  assert.deepEqual(['NE', 'north-east', 'so', 'O', 'SOUTH', 'up', ''].map(headingOf), [45, 45, 225, 270, 180, undefined, undefined]);
  assert.equal(refusal(() => pointOf(where, { place: 'Homs', km: 12 })).code, 'BAD_VALUE', 'a distance says where to');
});

test('the things of the mission are places too, and a latitude with a longitude', () => {
  const { draft } = change(blankDraft(), ['add_group', { side: 'red', pos: { place: 'Homs', towards: 'E', km: 15 }, name: 'Alpha',
    units: [{ type: 'T-55', count: 2 }] }], ['set_objective', { groupId: '$0.groupId' }]);
  const on = { ...where, state: draft.state }, { x, y } = placeNamed(on, 'group 1');
  for (const name of ['group "Alpha"', 'objective', 'the objective', 'Alpha']) {
    const found = placeNamed(on, name);
    assert.deepEqual({ x: found.x, y: found.y }, { x, y }, name);
  }
  assert.equal(refusal(() => placeNamed(where, 'objective')).code, 'NO_OBJECTIVE');
  assert.equal(refusal(() => placeNamed(where, 'group 99')).code, 'NOT_FOUND');
  assert.ok(distance(placeNamed(where, '34.73, 36.72'), placeNamed(where, 'Homs')) < 3000);
});

test('only what says a place becomes metres, wherever it is in an input', () => {
  const given = { pos: { place: 'Homs' }, route: [{ pos: { place: 'Hama' }, altM: 5000 }, { pos: { x: 1, y: 2 } }], name: 'place' };
  const { pos, route, name } = withPoints(where, given);
  assert.ok(Number.isInteger(pos.x) && Number.isInteger(route[0].pos.y));
  assert.deepEqual([route[0].altM, route[1].pos, name], [5000, { x: 1, y: 2 }, 'place']);
});

test('a point is told by what is around it', () => {
  const point = pointOf(where, { place: 'Homs', towards: 'NE', km: 15 });
  const { ground, slopeDeg, nearestRoadM, airfields } = spotReport(where, point);
  assert.match(whereabouts(syria, point), /^[\d.]+ km (N|NE|E|SE|S|SW|W|NW) of /);
  assert.ok(ground && slopeDeg >= 3 && nearestRoadM >= 0 && Array.isArray(airfields));
  const way = wayReport(where, placeNamed(where, 'Homs'), placeNamed(where, 'Hama'));
  assert.ok(way.byRoadKm >= way.straightKm && way.byRoadKm < way.straightKm * 1.5, JSON.stringify(way));
});
