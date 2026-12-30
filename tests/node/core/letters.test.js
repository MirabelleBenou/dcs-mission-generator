/** One letter for each flight, the same everywhere, and one pattern for its way. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lettersOf, markAt, withLetter } from '../../../src/core/letters.js';
import { groups } from '../../../src/core/views.js';
import { exportPackage } from '../../../src/export/packages.js';
import { exportWork } from '../../../src/export/work.js';
import { mapPicture } from '../../../src/export/map_picture.js';
import { GOAL, HOME, Mission, PLACES, ROUTE, strike } from '../export/missions.js';

/** Six flights of both sides, put in another order than that of their letters. */
function sixFlights() {
  const m = strike(),
    away = [PLACES.away ?? { x: GOAL.x, y: GOAL.y + 60000 }, GOAL];
  m.flight('red', 'MIG 1', 'MiG-21Bis', 2, away, { player: false, start: 'Turning Point' });
  m.flight('blue', 'ESCORT', 'F-5E-3', 2, ROUTE, { player: false, base: 38 });
  m.flight('blue', 'HIND 3', 'Mi-24P', 1, [HOME, GOAL], { base: 38 });
  m.flight('red', 'MIG 2', 'MiG-21Bis', 2, away, { player: false, start: 'Turning Point' });
  return m.state;
}

test('a letter never comes twice, and the patterns begin again after the eighth', () => {
  const marks = Array.from({ length: 800 }, (_, i) => markAt(i));
  assert.equal(new Set(marks.map(({ letter }) => letter)).size, 800);
  assert.deepEqual([0, 7, 8, 25, 26, 27, 51, 52, 702].map((i) => marks[i].letter), ['A', 'H', 'I', 'Z', 'AA', 'AB', 'AZ', 'BA', 'AAA']);
  assert.equal(new Set(marks.slice(0, 8).map(({ dash }) => dash)).size, 8);
  assert.equal(marks[8].dash, marks[0].dash);
});

test('the players of the side come first, then its AI, then the other side, each by its number', () => {
  const state = sixFlights(),
    all = groups(state),
    named = (side) => [...lettersOf(all, side)].map(([id, mark]) => withLetter(mark, all.find((g) => g.id === id).name));
  assert.deepEqual(named('blue'), ['A · HIND 1', 'B · HIND 2', 'C · HIND 3', 'D · ESCORT', 'E · MIG 1', 'F · MIG 2']);
  assert.deepEqual(named('red'), ['A · MIG 1', 'B · MIG 2', 'C · HIND 1', 'D · HIND 2', 'E · ESCORT', 'F · HIND 3']);
  assert.equal(withLetter(undefined, 'SA-8'), 'SA-8');
});

test('the files for Mission Plan have the flights in the order of the letters', () => {
  const state = sixFlights(),
    { file } = exportPackage(state),
    set = JSON.parse(exportWork(state).file.keys.flight_set_v1);
  for (const names of [file.flights.map((f) => f.groupName), set.flights.map((f) => f.name)])
    assert.deepEqual(names, ['HIND 1', 'HIND 2', 'HIND 3']);
});

test('the map of the briefing has the letters of its flights alone: what is not told has none, and leaves no hole', () => {
  const texts = (state) => [...mapPicture(state, {}).matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(([, text]) => text);
  const letters = (state) => [...new Set(texts(state).flatMap((text) => text.match(/^[A-Z](?=$| · )/g) ?? []))].sort();
  assert.deepEqual(letters(sixFlights()), ['A', 'C']);
  assert.ok(texts(sixFlights()).some((text) => text === 'A · HIND 1, B · HIND 2'));
  assert.ok(texts(sixFlights()).every((text) => !/MIG|ESCORT/.test(text)));
});
