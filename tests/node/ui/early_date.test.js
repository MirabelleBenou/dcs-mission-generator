/** A day that no aircraft of ours is as old as stays the day of the order, and its cards are still cast: nothing waits for an aircraft. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draw } from '../../../src/engine/draw.js';
import { CAST_FROM, dateFor, engineOrder, freshOrder, settingOf } from '../../../src/ui/panels/asked.js';
import { withAircraft } from '../../../src/ui/panels/cast.js';
import { blank, tables } from '../engine/mission_kit.js';
import { terrain } from '../engine/theatre.js';

const EARLY = ['0019-06-01', '0194-06-01', '1900-06-01', '1942-06-01', `${CAST_FROM - 1}-12-31`, `${CAST_FROM}-01-01`];

test('an order keeps the day given, however early, and there is an aircraft for everybody', () => {
  for (const date of EARLY) assert.equal(dateFor(undefined, 'coldWar', date), date);
  for (const side of ['blue', 'red']) for (const genre of ['strike', 'support', 'interdiction', 'airDefence']) {
    for (const date of EARLY) {
      const setting = settingOf(undefined, { genre, side, period: 'coldWar', seed: 'a', date });
      const [flight] = withAircraft([{ type: null, count: 2, airfieldId: null }], setting, tables);
      assert.ok(flight.type, `${side} ${genre} ${date}`);
    }
  }
});

test('drawn all the same, an order of such a day ends: with a mission of that day, or with a reason', () => {
  for (const side of ['blue', 'red']) for (const genre of ['strike', 'support', 'interdiction', 'airDefence']) {
    for (const date of ['0019-06-01', '1900-06-01', '1942-06-01']) {
      const order = engineOrder({ ...freshOrder(), genre, side, period: 'coldWar', sessionMin: 120, date, seed: 'early' }, blank());
      // the blank mission of the tests has its own day: the one of the order is put in its place
      const { summary, refused } = draw({ ...order, date }, { terrain, state: blank(), tables, tries: {} });
      assert.ok(summary || refused.length, `${side} ${genre} ${date}`);
    }
  }
});
